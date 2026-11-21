import { execFile } from 'node:child_process'
import { basename } from 'node:path'
import { promisify } from 'node:util'
import type { Hosts } from './hosts.ts'
import type { Store } from './store.ts'

const exec = promisify(execFile)

export async function setupProject(store: Store, hosts: Hosts, projectId: string, hostId: string, destination?: string) {
  const project = store.db.prepare('SELECT directory FROM projects WHERE id=?').get(projectId)
  if (!project) throw new Error('Choose a saved project.')
  hosts.host(hostId)
  const mapping = store.db.prepare('SELECT directory FROM device_workspaces WHERE project_id=? AND host_id=?')
  const existing = mapping.get(projectId, hostId)
  if (existing) {
    if (destination && destination !== existing.directory) throw new Error('This project already has a different checkout on this device.')
    return { directory: String(existing.directory) }
  }
  const local = String(project.directory)
  const { stdout } = await exec('git', ['-C', local, 'config', '--get', 'remote.origin.url']).catch(() => {
    throw new Error('Set an SSH or HTTPS origin on the project before adding a device.')
  })
  const origin = stdout.trim()
  // Only send network repository addresses. Credentials are resolved on the receiving computer.
  if (!/^(?:https:\/\/[\w.-]+(?::\d+)?\/|ssh:\/\/(?:[\w.-]+@)?[\w.-]+(?::\d+)?\/|[\w.-]+@[\w.-]+:)[\w./~-]+$/.test(origin)) {
    throw new Error('Use an SSH or HTTPS origin without embedded credentials.')
  }
  if (destination && (typeof destination !== 'string' || !destination.startsWith('/') || /[\r\n\0]/.test(destination))) throw new Error('Enter an absolute destination folder.')
  const folder = basename(local)
  if (!folder || folder === '.' || folder === '..') throw new Error('Choose a named project folder.')
  const checkout = await hosts.call<{directory: string}>(hostId, { command: 'setupProject', origin, folder, destination })
  hosts.host(hostId)
  store.db.prepare('INSERT OR IGNORE INTO device_workspaces VALUES (?,?,?)').run(projectId, hostId, checkout.directory)
  if (mapping.get(projectId,hostId)?.directory !== checkout.directory) throw new Error('Another checkout was linked during setup. Review the device folder.')
  return checkout
}
