import type { Store } from './store.ts'
import type { Runtime } from './runtime.ts'
import type { Devices } from './devices.ts'
import type { Hosts } from './hosts.ts'
import { activeRun } from '../src/shared/runtime.ts'
import { accountDevice } from '../src/shared/devices.ts'
import { DeviceTransfers } from './deviceTransfers.ts'
import type { Readable } from 'node:stream'

type Scope = { threadId: string; participantId?: string; modelId?: string; hostId?: string; projectFolder?: string; projectDirectory?: string; projectId?: string }
export class DeviceWorkbench {
  private store: Store
  private runtime: Runtime
  private devices: Devices
  private hosts: Hosts
  readonly transfers: DeviceTransfers
  constructor(store: Store, runtime: Runtime, devices: Devices, hosts: Hosts) {
    this.store = store; this.runtime = runtime; this.devices = devices; this.hosts = hosts
    this.transfers = new DeviceTransfers(hosts)
    store.db.exec('CREATE TABLE IF NOT EXISTS device_terminals(id TEXT PRIMARY KEY,host_id TEXT NOT NULL,directory TEXT NOT NULL)')
  }
  private target(input: Scope, readOnly = false) {
    const child = this.runtime.delegatedWorkspace(input.threadId)
    if (child && child.computerId !== "local") {
      if (input.hostId && input.hostId !== child.computerId) throw new Error("This delegated chat is bound to its recorded computer")
      return { hostId: child.computerId, directory: child.directory }
    }
    const worktree = this.runtime.chatWorktree(input.threadId)
    if (worktree?.state === "ready" && worktree.computerId !== "local" && (!input.hostId || input.hostId === worktree.computerId)) {
      return { hostId: worktree.computerId, directory: worktree.directory }
    }

    if (input.hostId) {
      const thread = this.store.db.prepare('SELECT project_id FROM threads WHERE id=?').get(input.threadId)
      if (thread) return readOnly
        ? { hostId: input.hostId, directory: this.store.threadFolder(input.threadId, input.hostId, input.projectFolder) }
        : this.devices.location(input.threadId, input.hostId, input.projectFolder)
      const projectId = this.store.registeredProjectId(input.projectId, input.projectDirectory)
      if (!projectId) throw new Error('Choose an available project folder on the selected computer')
      return { hostId: input.hostId, directory: this.store.projectFolder(projectId, input.hostId, input.projectFolder) }
    }
    const members = this.runtime.participants.list(input.threadId)
    const member = input.participantId ? members.find(m => m.id === input.participantId) : members[0]
    if (input.participantId && !member) throw new Error('Selected participant unavailable')
    const device = accountDevice(member?.accountId ?? input.modelId?.split('/')[0] ?? '')
    const runs = this.runtime.view().runs.filter(r => r.threadId === input.threadId && r.participantId === member?.id)
    const run = runs.findLast(r => activeRun(r.state)) ?? runs.at(-1)
    const hostId = device?.hostId ?? run?.hostId
    if (!hostId) throw new Error('The participant has no remote workspace')
    if (run?.hostId === hostId && run.executionDirectory) return { hostId, directory: run.executionDirectory }
    return readOnly ? { hostId, directory: this.store.threadFolder(input.threadId, hostId) } : this.devices.location(input.threadId, hostId)
  }
  async operation(input: Scope & { id?: string; directory: string; command: string; [key: string]: unknown }) {
    // Only workspace reads can use SSH while the paired runtime is down.
    const readOnly = input.command !== "project_save_file" && input.command !== "project_git_action"
    const location = this.target(input, readOnly)
    if (this.devices.connection(location.hostId).status !== "connected" &&
        (!readOnly || this.hosts.host(location.hostId).status !== "connected")) {
      throw new Error("The device runtime is unavailable. Reconnect it in Devices.")
    }
    if (input.command === 'project_edit_file' || input.command === 'project_save_file') {
      if (input.directory !== location.directory) throw new Error('Open the file from its original checkout before editing.')
      return this.hosts.editFile(location, input, directory => {
        if (this.runtime.workspaceActive(directory, false, location.hostId)) {
          throw new Error('Wait for work on this checkout to finish before saving.')
        }
      })
    }
    if (input.command !== 'project_git_action') return this.hosts.at(location, input)
    return this.hosts.at(location, input, () => {
      if (this.runtime.workspaceActive(location.directory, false, location.hostId)) throw new Error('Stop or reconcile work on this checkout before changing Git state')
    })
  }
  upload(input: Scope & { id: string; directory: string; path: string; replace?: boolean; check?: boolean }, body: Readable) {
    const location = this.target(input)
    if (input.directory !== location.directory) throw new Error('Open Files on its original checkout before uploading.')
    if (input.check) return this.transfers.check(location, input.path, body)
    return this.transfers.upload(location, { id: input.id, path: input.path, replace: input.replace === true }, body, () => {
      if (this.runtime.workspaceActive(location.directory, false, location.hostId)) throw new Error('Wait for work on this checkout to finish before uploading.')
    })
  }
  download(input: Scope & { id: string; directory: string; path: string }) {
    const location = this.target(input, true)
    if (input.directory !== location.directory) throw new Error('Open Files on its original checkout before downloading.')
    return this.transfers.download(location, input)
  }
  /** The SSH destination and real checkout path for opening a device file in a desktop editor. */
  editor(input: Scope) {
    const location = this.target(input)
    const host = this.hosts.host(location.hostId)
    return { target: host.target, sshPort: host.sshPort, directory: location.directory }
  }
  preview(input: Scope & { url: string }) { return this.hosts.preview(this.target(input).hostId, input.url) }
  async attach(input: Scope & { sessionId: string; owner: number; previousOwner?: number; resumeOnly?: boolean; size: { cols: number; rows: number } }) {
    const location = this.target(input)
    const old = this.store.db.prepare('SELECT host_id,directory FROM device_terminals WHERE id=?').get(input.sessionId)
    if (!old && input.resumeOnly) throw new Error("This terminal was closed. Choose Restart to open a new shell.")
    if (old && (old.host_id !== location.hostId || old.directory !== location.directory)) throw new Error('Terminal is pinned to another workspace. Open a new terminal for this participant.')
    // Earlier device services create a new PTY on a missing attach. Confirm the
    // saved session exists before asking an older service to take ownership.
    if (input.resumeOnly && this.devices.connection(location.hostId).runtimeUpdate !== "current") {
      await this.devices.call(location.hostId, '/device/terminal/read', {
        sessionId: input.sessionId, owner: input.previousOwner, after: Number.MAX_SAFE_INTEGER,
      })
    }
    this.store.db.prepare('INSERT OR IGNORE INTO device_terminals VALUES (?,?,?)').run(input.sessionId, location.hostId, location.directory)
    return this.devices.call(location.hostId, '/device/terminal/attach', { ...input, directory: location.directory })
  }
  /** Ends every device shell opened from this hub. Used when the desktop quits. */
  async closeAll() {
    const hosts = this.store.db.prepare('SELECT DISTINCT host_id FROM device_terminals').all().map(row => String(row.host_id))
    await Promise.allSettled(hosts.map(async hostId => {
      if (this.devices.connection(hostId).status !== 'connected') return
      await this.devices.call(hostId, '/device/terminal/close-all', {}, 8_000)
      this.store.db.prepare('DELETE FROM device_terminals WHERE host_id=?').run(hostId)
    }))
    return {}
  }
  async terminal(path: string, input: { sessionId: string; [key: string]: unknown }) {
    const row = this.store.db.prepare('SELECT host_id FROM device_terminals WHERE id=?').get(input.sessionId)
    if (!row && path === 'control' && (input.action as {kind?: string})?.kind === 'close') return {}
    if (!row) throw new Error('Device terminal unavailable; attach its original workspace first')
    const result = await this.devices.call(String(row.host_id), `/device/terminal/${path}`, input)
    if (path === 'control' && (input.action as {kind?: string})?.kind === 'close') this.store.db.prepare('DELETE FROM device_terminals WHERE id=? AND host_id=?').run(input.sessionId, row.host_id)
    return result
  }
}
