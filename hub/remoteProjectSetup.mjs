import { execFile } from 'node:child_process'
import { pipeline } from 'node:stream/promises'
import { createWriteStream } from 'node:fs'
import { readFile, writeFile, stat, mkdir, realpath, lstat, mkdtemp, rename, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const { origin, folder, destination, copyId, archiveSize } = JSON.parse(Buffer.from(process.argv[1], 'base64').toString())
const target = resolve(destination || join(homedir(), 'Projects', folder))
const parent = dirname(target)
const git = async args => (await exec('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
  timeout: 150000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: 'https:ssh' }
})).stdout.trim()
async function setup() {
  await mkdir(parent, { recursive: true })
  const lock = target + '.helios-setup-lock'
  await mkdir(lock).catch(() => { throw Error('Setup is in progress or the destination is not writable.') })
  try {
    const exists = await lstat(target).catch(e => { if (e.code !== 'ENOENT') throw e })
    if (exists && copyId) {
      const marker = join(target, '.helios', 'copy-source')
      if (!exists.isDirectory() || (await readFile(marker, 'utf8').catch(() => '')) !== copyId) {
        throw Error('The destination already exists. Choose a new folder or link the existing folder in Devices.')
      }
    } else if (exists) {
      const path = await realpath(target)
      const root = await git(['-C', path, 'rev-parse', '--show-toplevel']).catch(() => '')
      const remote = await git(['-C', path, 'config', '--get', 'remote.origin.url']).catch(() => '')
      if (path !== root || remote !== origin) throw Error('The destination already exists and does not match this project’s origin. Choose another folder.')
    } else {
      const temp = await mkdtemp(join(parent, '.helios-clone-'))
      try {
        const checkout = join(temp, 'checkout')
        if (copyId) {
          const archive = join(temp, 'project.tar.gz')
          await pipeline(process.stdin, createWriteStream(archive, { mode: 0o600 }))
          if ((await stat(archive)).size !== archiveSize) throw Error('Project transfer was interrupted. Retry adding the device.')
          await mkdir(checkout)
          await exec('tar', ['--no-same-owner', '-xzf', archive, '-C', checkout])
          await mkdir(join(checkout, '.helios'))
          await writeFile(join(checkout, '.helios', 'copy-source'), copyId)
        } else await git(['clone', '--', origin, checkout]).catch(error => {
          if (origin.startsWith('https://github.com/') && /Authentication failed|could not read Username/i.test(error.stderr ?? '')) {
            throw Error('GitHub authentication failed on this device. Open Settings → Devices, expand the device, and sign in to GitHub.')
          }
          throw Error('Clone failed. Check repository access on this device and retry.')
        })
        // Reserve the destination exclusively before publishing the complete checkout.
        await mkdir(target)
        await rename(checkout, target)
      } finally { await rm(temp, { recursive: true, force: true }) }
    }
    return { directory: await realpath(target) }
  } finally { await rm(lock, { recursive: true }) }
}
try { console.log(JSON.stringify({ result: await setup() })) }
catch (error) { console.log(JSON.stringify({ error: error.message })); process.exitCode = 1 }
