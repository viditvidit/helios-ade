import { execFile } from 'node:child_process'
import { copyProject } from './projectCopy.ts'
import { lstat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import type { Hosts } from './hosts.ts'
import type { Store } from './store.ts'

const exec = promisify(execFile)

export async function setupProject(store: Store, hosts: Hosts, projectId: string, hostId: string, destination?: string) {
  const project = store.db.prepare('SELECT directory,host_id FROM projects WHERE id=?').get(projectId)
  if (!project) throw new Error('Choose a saved project.')
  if (project.host_id !== 'local') throw new Error('Choose an existing folder on the destination computer')
  hosts.host(hostId)
  const mapping = store.db.prepare('SELECT directory FROM device_workspaces WHERE project_id=? AND host_id=?')
  const existing = mapping.get(projectId, hostId)
  if (existing) {
    if (destination && destination !== existing.directory) throw new Error('This project already has a different checkout on this device.')
    return { directory: String(existing.directory) }
  }
  const local = String(project.directory)
  const gitDirectory = await lstat(join(local, '.git')).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  const origin = gitDirectory ? (await exec('git', ['-C', local, 'config', '--local', '--get', 'remote.origin.url'])
    .catch(error => {
      if (error.code === 1) return { stdout: '' }
      throw error
    })).stdout.trim() : ''
  // Only send network repository addresses. Credentials are resolved on the receiving computer.
  if (origin && !/^(?:https:\/\/[\w.-]+(?::\d+)?\/|ssh:\/\/(?:[\w.-]+@)?[\w.-]+(?::\d+)?\/|[\w.-]+@[\w.-]+:)[\w./~-]+$/.test(origin)) {
    throw new Error('Use an SSH or HTTPS origin without embedded credentials.')
  }
  if (destination && (typeof destination !== 'string' || !destination.startsWith('/') || /[\r\n\0]/.test(destination))) throw new Error('Enter an absolute destination folder.')
  const folder = basename(local)
  if (!folder || folder === '.' || folder === '..') throw new Error('Choose a named project folder.')
  const input = { command: 'setupProject', folder, destination }
  const checkout = origin
    ? await hosts.call<{ directory: string }>(hostId, { ...input, origin })
    : await copyProject(hosts, hostId, local, { ...input, copyId: store.hubId + '/' + projectId })
  hosts.host(hostId)
  store.db.prepare('INSERT OR IGNORE INTO device_workspaces VALUES (?,?,?)').run(projectId, hostId, checkout.directory)
  if (mapping.get(projectId,hostId)?.directory !== checkout.directory) throw new Error('Another checkout was linked during setup. Review the device folder.')
  return checkout
}
