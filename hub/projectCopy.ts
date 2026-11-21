import { execFile } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import type { Hosts } from './hosts.ts'

const exec = promisify(execFile)

export async function copyProject(hosts: Hosts, hostId: string, local: string, input: Record<string, unknown>) {
  const temp = await mkdtemp(join(tmpdir(), 'helios-copy-'))
  try {
    const archive = join(temp, 'project.tar.gz')
    const excluded = ['.git', '.helios', '.env', '.env.*', '.ssh', 'node_modules', '.venv', '__pycache__', '.DS_Store', basename(temp)]
    await exec('tar', ['-czf', archive, ...excluded.map(name => '--exclude=' + name), '-C', local, '.'], {
      env: { ...process.env, COPYFILE_DISABLE: '1' },
    })
    return await hosts.call<{ directory: string }>(hostId, { ...input, archiveSize: (await stat(archive)).size }, createReadStream(archive))
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}
