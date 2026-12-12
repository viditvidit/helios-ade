// Installs a verified, user-owned CLI without overwriting the device's existing installation.
import { mkdtemp, mkdir, rename, rm, symlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
const execute = promisify(execFile)
const input = JSON.parse(Buffer.from(process.argv[1], 'base64').toString('utf8'))
let directory
try {
  if (!/^\d+\.\d+\.\d+$/.test(input.version)) throw Error('Invalid Codex version')
  const root = join(homedir(), '.helios', 'tools')
  await mkdir(root, { recursive: true, mode: 0o700 })
  directory = await mkdtemp(join(root, 'codex-'))
  await execute('npm', ['install', '--prefix', directory, '--no-audit', '--no-fund', '--ignore-scripts', '--registry=https://registry.npmjs.org', `@openai/codex@${input.version}`], { timeout: 150000, maxBuffer: 1024 * 1024 })
  const codex = join(directory, 'node_modules', '.bin', 'codex')
  const { stdout } = await execute(codex, ['--version'], { timeout: 15000 })
  if (stdout.trim() !== `codex-cli ${input.version}`) throw Error('The installed Codex version could not be verified')
  if (input.local) {
    const link = join(directory, 'current')
    await symlink(directory, link)
    await rename(link, join(root, 'codex-current'))
  }
  console.log(JSON.stringify({ result: { codex, version: stdout.trim() } }))
} catch (error) {
  if (directory) await rm(directory, { recursive: true, force: true })
  console.log(JSON.stringify({ error: error.code === 'ENOENT' ? 'npm was not found alongside Node. Install npm on this device, then retry.' : 'Codex update failed. Check registry access and write permission to ~/.helios/tools. ' + (error.stderr || error.message).slice(-500) }))
  process.exitCode = 1
}
