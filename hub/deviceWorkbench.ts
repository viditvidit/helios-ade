import type { Store } from './store.ts'
import type { Runtime } from './runtime.ts'
import type { Devices } from './devices.ts'
import type { Hosts } from './hosts.ts'
import { activeRun } from '../src/shared/runtime.ts'
import { accountDevice } from '../src/shared/devices.ts'

type Scope = { threadId: string; participantId?: string; modelId?: string; hostId?: string }
export class DeviceWorkbench {
  private store: Store
  private runtime: Runtime
  private devices: Devices
  private hosts: Hosts
  constructor(store: Store, runtime: Runtime, devices: Devices, hosts: Hosts) {
    this.store = store; this.runtime = runtime; this.devices = devices; this.hosts = hosts
    store.db.exec('CREATE TABLE IF NOT EXISTS device_terminals(id TEXT PRIMARY KEY,host_id TEXT NOT NULL,directory TEXT NOT NULL)')
  }
  private target(input: Scope) {
    const child = this.runtime.delegatedWorkspace(input.threadId)
    if (child && child.computerId !== "local") {
      if (input.hostId && input.hostId !== child.computerId) throw new Error("This delegated chat is bound to its recorded computer")
      return { hostId: child.computerId, directory: child.directory }
    }

    if (input.hostId) return this.devices.location(input.threadId, input.hostId)
    const members = this.runtime.participants.list(input.threadId)
    const member = input.participantId ? members.find(m => m.id === input.participantId) : members[0]
    if (input.participantId && !member) throw new Error('Selected participant unavailable')
    const device = accountDevice(member?.accountId ?? input.modelId?.split('/')[0] ?? '')
    const runs = this.runtime.view().runs.filter(r => r.threadId === input.threadId && r.participantId === member?.id)
    const run = runs.findLast(r => activeRun(r.state)) ?? runs.at(-1)
    const hostId = device?.hostId ?? run?.hostId
    if (!hostId) throw new Error('The participant has no remote workspace')
    const location = this.devices.location(input.threadId, hostId)
    return { hostId, directory: run?.hostId === hostId ? run.executionDirectory ?? location.directory : location.directory }
  }
  async operation(input: Scope & { id?: string; directory: string; command: string; [key: string]: unknown }) {
    const location = this.target(input)
    if (input.command === 'project_git_action' && (this.runtime.workspaceActive(input.directory) || this.runtime.workspaceLocked(input.directory) || this.runtime.view().runs.some(run => activeRun(run.state) && run.hostId === location.hostId && run.executionDirectory === location.directory))) throw new Error('Stop or reconcile active workspace work before changing Git state')
    return this.hosts.at(location, input)
  }
  preview(input: Scope & { url: string }) { return this.hosts.preview(this.target(input).hostId, input.url) }
  async attach(input: Scope & { sessionId: string; owner: number; size: { cols: number; rows: number } }) {
    const location = this.target(input)
    const old = this.store.db.prepare('SELECT host_id,directory FROM device_terminals WHERE id=?').get(input.sessionId)
    if (old && (old.host_id !== location.hostId || old.directory !== location.directory)) throw new Error('Terminal is pinned to another workspace. Open a new terminal for this participant.')
    this.store.db.prepare('INSERT OR IGNORE INTO device_terminals VALUES (?,?,?)').run(input.sessionId, location.hostId, location.directory)
    return this.devices.call(location.hostId, '/device/terminal/attach', { ...input, directory: location.directory })
  }
  async terminal(path: string, input: { sessionId: string; [key: string]: unknown }) {
    const row = this.store.db.prepare('SELECT host_id FROM device_terminals WHERE id=?').get(input.sessionId)
    if (!row) throw new Error('Device terminal unavailable; attach its original workspace first')
    const result = await this.devices.call(String(row.host_id), `/device/terminal/${path}`, input)
    if (path === 'control' && (input.action as {kind?: string})?.kind === 'close') this.store.db.prepare('DELETE FROM device_terminals WHERE id=? AND host_id=?').run(input.sessionId, row.host_id)
    return result
  }
}
