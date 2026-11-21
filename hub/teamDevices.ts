import type { Devices } from './devices.ts'
import type { Assignment } from '../src/shared/team.ts'
import { captureWorkspace, clean, git, integrateWorkspace, prepareWorkspace } from './teamWorkspace.ts'

// Keep the existing Git semantics on both hosts; only the transport changes.
export class TeamWorkspaces {
  private root: string
  private devices?: Devices
  constructor(root: string, devices?: Devices) { this.root = root; this.devices = devices }
  async prepare(a: Assignment, old?: Assignment) {
    const host = a.executionHostId ?? a.runtimeHostId
    if (host) return this.devices!.call<{ workspace: string; base: string }>(host, '/device/workspace', { command: 'prepare', id: a.id, directory: a.deviceDirectory, workerId: a.workerId, workspace: old?.workspace })
    if (!old) return prepareWorkspace(a.directory, this.root, a.workerId)
    await clean(old.workspace!); await clean(a.directory)
    const base = (await git(a.directory, ['rev-parse', 'HEAD'])).trim()
    await git(old.workspace!, ['merge', '--ff-only', base])
    return { workspace: old.workspace!, base }
  }
  capture(a: Assignment) {
    const host = a.executionHostId ?? a.runtimeHostId
    return host ? this.devices!.call<{ tree: string; patch: string; summary: string }>(host, '/device/workspace', { command: 'capture', directory: a.workspace, base: a.base }) : captureWorkspace(a.workspace!, a.base!)
  }
  async checkIntegration(a: Assignment) {
    if (a.integrationHostId) {
      const snapshot = await this.devices!.call<{ head: string; status: string }>(a.integrationHostId, '/device/workspace', { command: 'context', directory: a.integrationDirectory })
      if (snapshot.head !== a.base || snapshot.status.trim()) throw new Error('Integration workspace changed or has uncommitted work. Review the retained result manually.')
    } else {
      await clean(a.directory)
      if ((await git(a.directory, ['rev-parse', 'HEAD'])).trim() !== a.base) throw new Error('Project revision changed. Review the retained result manually; nothing was applied.')
    }
  }
  integrate(a: Assignment, patch: string) {
    return a.integrationHostId ? this.devices!.call(a.integrationHostId, '/device/workspace', { command: 'integrate', id: `integrate-${a.id}`, directory: a.integrationDirectory, base: a.base, patch }) : integrateWorkspace(a.directory, patch)
  }
  async reconcile(a: Assignment) {
    const host = a.executionHostId ?? a.runtimeHostId
    if (host) await this.devices!.call(host, '/device/workspace', { command: 'reconcile', id: a.id, directory: a.deviceDirectory })
    if (a.integrationHostId) await this.devices!.call(a.integrationHostId, '/device/workspace', { command: 'reconcile', id: `integrate-${a.id}`, directory: a.integrationDirectory })
  }
  async integrated(a: Assignment) {
    if (a.integrationHostId) return false // Uncertain remote integration requires inspection; never guess from a disconnected index.
    return a.tree === (await git(a.directory, ['write-tree'])).trim() && !(await git(a.directory, ['diff', '--name-only'])).trim()
  }
}
