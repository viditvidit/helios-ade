import { createHash, randomUUID } from 'node:crypto'
import { opendir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Store } from './store.ts'
import type { SteerRequest } from '../src/shared/runtime.ts'
import type { Runtime } from './runtime.ts'
import type { DeviceRun, DevicePoll } from '../src/shared/devices.ts'
import { git, prepareWorkspace, WorktreePreparationRejected } from './gitWorktree.ts'
import { importChatAttachments } from './chatAttachments.ts'
import { validateScratchpadImages } from '../src/shared/scratchpads.ts'
import { rasterMimeType } from '../src/shared/chatImages.ts'
import { devicePlatform, isAbsoluteDevicePath, isHomeRelativeDevicePath, sameDevicePath } from '../src/shared/devicePaths.ts'
const DEVICE_PLATFORM = devicePlatform(process.platform)

export class DeviceService {
  private store: Store
  private runtime: Runtime
  private directory: string
  private locks = new Set<string>()
  private answers = new Map<string, (response: { result?: unknown; error?: string }) => void>()
  constructor(store: Store, runtime: Runtime, directory: string) {
    this.store = store; this.runtime = runtime; this.directory = directory
    store.db.exec(`CREATE TABLE IF NOT EXISTS device_rejected(id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS device_admissions(id TEXT PRIMARY KEY,digest TEXT NOT NULL,input TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS device_context(id TEXT PRIMARY KEY,run_id TEXT NOT NULL,path TEXT NOT NULL,input TEXT NOT NULL,expires INTEGER NOT NULL,response TEXT);
      CREATE TABLE IF NOT EXISTS device_operations(id TEXT PRIMARY KEY,directory TEXT NOT NULL,digest TEXT NOT NULL,result TEXT);`)
    const lockState = runtime.workspaceLockState
    runtime.workspaceLockState = directory => {
      const inherited = lockState(directory)
      if (inherited === "uncertain") return inherited
      if (this.locks.has(directory)) return "busy"
      if (store.db.prepare('SELECT 1 FROM device_operations WHERE directory=? AND result IS NULL').get(directory)) return "uncertain"
      return inherited
    }
  }
  busy() { return this.locks.size > 0 || Boolean(this.store.db.prepare("SELECT 1 FROM device_operations WHERE result IS NULL").get()) }
  owns(runId: string) { return Boolean(this.store.db.prepare('SELECT 1 FROM device_admissions WHERE id=?').get(runId)) }
  async admit(input: DeviceRun) {
    if (!input || typeof input.context !== 'string' || input.context.length > 2_000_000 || typeof input.coordinatorId !== 'string' || !/^[\w-]{1,120}$/.test(input.request?.id) || !/^[\w-]{1,120}$/.test(input.request?.participantId ?? '') || typeof input.participantName !== 'string' || !input.participantName.trim() || input.participantName.length > 80) throw new Error('Invalid device run')
    if (input.parentRunId !== undefined && !/^[\w-]{1,120}$/.test(input.parentRunId)) throw new Error('Invalid parent run')
    if (input.projectHostId !== undefined && (typeof input.projectHostId !== "string" || !/^[\w-]{1,120}$/.test(input.projectHostId))) throw new Error("Invalid project computer")
    if (input.sharedProjectId !== undefined && (typeof input.sharedProjectId !== "string" || !/^[\w-]{1,120}$/.test(input.sharedProjectId))) throw new Error("Invalid shared project")
    if (typeof input.request.threadId !== 'string' || !/^[\w-]{1,120}$/.test(input.request.threadId)) throw new Error('Invalid chat identity')
    if (input.parentThreadId !== undefined && (input.sideChat !== true || typeof input.parentThreadId !== 'string' || !/^[\w-]{1,120}$/.test(input.parentThreadId) || input.parentThreadId === input.request.threadId)) throw new Error('Invalid side chat parent')
    if (this.store.db.prepare("SELECT 1 FROM device_rejected WHERE id=?").get(input.request.id)) throw new Error("This run was cancelled or reconciled before admission; no agent was started")
    const digest = createHash('sha256').update(JSON.stringify(input)).digest('hex')
    const old = this.store.db.prepare('SELECT digest FROM device_admissions WHERE id=?').get(input.request.id)
    if (old) {
      if (old.digest !== digest) throw new Error('Device command identity reused')
      if (!this.runtime.view().runs.some(r => r.id === input.request.id)) throw new Error('Admission interrupted before dispatch. No prompt was replayed; reconcile this receipt.')
      return this.runtime.view()
    }
    const directory = await realpath(input.request.directory)
    if (!sameDevicePath(directory, input.request.directory, DEVICE_PLATFORM)) throw new Error('Device workspace moved; choose its canonical location')
    if (this.store.db.prepare("SELECT 1 FROM device_rejected WHERE id=?").get(input.request.id)) throw new Error("This run was cancelled or reconciled before admission; no agent was started")
    const threadId = createHash('sha256').update(input.coordinatorId + ':' + input.request.participantId).digest('hex')
    const existing = this.store.db.prepare('SELECT p.directory FROM threads t JOIN projects p ON p.id=t.project_id WHERE t.id=?').get(threadId)
    const roots = input.workspaceRoots ?? [directory]
    if (!Array.isArray(roots) || roots.length > 66 || !roots.includes(directory) ||
      roots.some(root => !isAbsoluteDevicePath(root, DEVICE_PLATFORM))) throw new Error("Invalid device workspace roots")
    for (const root of roots) {
      if (!sameDevicePath(await realpath(root), root, DEVICE_PLATFORM) || !(await stat(root)).isDirectory()) throw new Error("Device project folder moved or is unavailable")
    }
    if (existing && existing.directory !== directory && !input.workspaceRoots) throw new Error("Reconnect this device to switch working folders")
    const member = this.runtime.participants.list(threadId)[0]
    if (input.nativeId && member?.nativeId !== input.nativeId) {
      if (member || !input.sourceHome || !this.runtime.accounts().some(account => account.id === input.request.modelId.split('/')[0] && account.home === input.sourceHome)) throw new Error('Original native session is unavailable on this device; no replacement was started')
    }
    if (input.sourceHome && input.nativeId) {
      const model = await this.runtime.sourceModel(input.sourceHome, input.nativeId, directory, input.request.modelId)
      if (model !== input.request.modelId) throw new Error('The original Codex account changed')
    }
    importChatAttachments(this.store, input.request.attachments, input.attachmentData)
    let scratchpadImages: ReturnType<typeof validateScratchpadImages> | undefined
    if (input.scratchpadAttachments !== undefined || input.scratchpadAttachmentData !== undefined) {
      scratchpadImages = validateScratchpadImages(input.scratchpadAttachments)
      if (!Array.isArray(input.scratchpadAttachmentData) || scratchpadImages.length !== input.scratchpadAttachmentData.length) {
        throw new Error('Scratchpad image data is missing.')
      }
      const contents = scratchpadImages.map((file, index) => {
        const data = input.scratchpadAttachmentData![index]
        if (typeof data !== 'string' || data.length !== 4 * Math.ceil(file.size / 3) || !/^[a-z0-9+/]*={0,2}$/i.test(data)) {
          throw new Error('Invalid scratchpad image data.')
        }
        const bytes = Buffer.from(data, 'base64')
        if (bytes.length !== file.size || createHash('sha256').update(bytes).digest('hex') !== file.hash || rasterMimeType(bytes) !== file.mimeType) {
          throw new Error('Scratchpad image data does not match its receipt.')
        }
        return bytes
      })
      for (const bytes of contents) this.store.putArtifact(bytes)
    }
    this.store.db.exec('BEGIN IMMEDIATE')
    try {
      if (this.store.db.prepare("SELECT 1 FROM device_rejected WHERE id=?").get(input.request.id)) throw new Error("This run was cancelled or reconciled before admission; no agent was started")
      if (!existing) {
        const project = this.store.db.prepare("SELECT id FROM projects WHERE host_id='local' AND directory=?").get(directory)
        const projectId = project ? String(project.id) : randomUUID()
        if (!project) this.store.db.prepare('INSERT INTO projects(id,workspace_id,host_id,directory) VALUES (?,?,?,?)').run(projectId, randomUUID(), 'local', directory)
        this.store.writeThread({ id: threadId, title: input.participantName, mode: input.request.mode, turns: [], files: [] }, projectId)
      }
      if (!member) {
        this.runtime.participants.add({ id: input.request.participantId!, threadId, name: input.participantName, modelId: input.request.modelId })
        if (input.nativeId) this.runtime.participants.bind(input.request.participantId!, input.nativeId)
      }
      this.store.db.prepare('INSERT INTO device_admissions VALUES (?,?,?)').run(input.request.id, digest, JSON.stringify({ ...input, attachmentData: undefined }))
      this.store.db.exec('COMMIT')
    } catch (error) { this.store.db.exec('ROLLBACK'); throw error }
    // The admission is durable before Runtime can launch anything. An interrupted admission is never retried automatically.
    // Device threads are per participant. Side chat relationships follow the coordinator's chats.
    const rootId = JSON.stringify([input.coordinatorId, input.parentThreadId ?? input.request.threadId])
    return this.runtime.start({ ...input.request, directory: String(existing?.directory ?? directory), threadId }, {
      injectedContext: input.context, deviceChat: { rootId, directory, workspaceRoots: roots, sideChat: input.sideChat === true, projectHostId: input.projectHostId,
        projectScope: input.sharedProjectId === undefined ? undefined : [input.coordinatorId, input.sharedProjectId] },
      parentRunId: input.parentRunId, continuationOf: input.continuationOf, scratchpadImages,
    })
  }
  poll(after: number): DevicePoll {
    if (!Number.isSafeInteger(after) || after < 0) throw new Error('Invalid device cursor')
    return { runtime: this.runtime.view(after), requests: this.store.db.prepare('SELECT id,run_id AS runId,path,input,expires FROM device_context WHERE response IS NULL AND expires>? LIMIT 32').all(Date.now()).map(r => ({ id: String(r.id), runId: String(r.runId), remainingMs: Math.max(0, Number(r.expires) - Date.now()), path: r.path as 'read' | 'team', input: JSON.parse(String(r.input)) })) }
  }
  async context(runId: string, path: 'read' | 'team', input: unknown) {
    const id = randomUUID(), expires = Date.now() + 25_000
    this.store.db.prepare('INSERT INTO device_context VALUES (?,?,?,?,?,NULL)').run(id, runId, path, JSON.stringify(input), expires)
    // The coordinating hub is told at once and answers through reply(), which settles this wait.
    const answered = new Promise<{ result?: unknown; error?: string } | undefined>(resolve => {
      const timer = setTimeout(() => { this.answers.delete(id); resolve(undefined) }, Math.max(0, expires - Date.now()))
      this.answers.set(id, response => { clearTimeout(timer); this.answers.delete(id); resolve(response) })
    })
    this.runtime.touch()
    try {
      const response = await answered
      if (!response) {
        // Expired commands are not picked up later.
        throw new Error('Shared hub unavailable. This device can continue its current task; shared context and delegation need reconnection.')
      }
      if (response.error) throw new Error(response.error)
      return response.result
    } finally {
      this.store.db.prepare('DELETE FROM device_context WHERE id=?').run(id)
      this.runtime.touch()
    }
  }
  reply(input: { id: string; result?: unknown; error?: string }) {
    const stored = this.store.db.prepare('UPDATE device_context SET response=? WHERE id=? AND response IS NULL').run(JSON.stringify(input), input.id)
    if (stored.changes) this.answers.get(input.id)?.({ result: input.result, error: input.error })
    return {}
  }
  async control(input: { id: string; action: string; steer?: SteerRequest; steerContext?: string; steerData?: string[]; approval?: { id: string; decision?: string; answers?: Record<string, { answers: string[] }> } }) {
    if (!/^[\w-]{1,120}$/.test(input.id) || !['stop', 'reconcile', 'answer', 'steer'].includes(input.action)) throw new Error('Invalid device action')
    if (!this.owns(input.id)) {
      if (input.action === 'answer' || input.action === 'steer') throw new Error('Unknown delegated run')
      this.store.db.prepare('INSERT OR IGNORE INTO device_rejected VALUES (?)').run(input.id)
      return { missing: true, runtime: this.runtime.view() }
    }
    const run = this.runtime.view().runs.find(r => r.id === input.id)
    if (!run) return { missing: true, runtime: this.runtime.view() }
    if (input.action === 'stop') return this.runtime.stop(run.threadId, run.id)
    if (input.action === 'reconcile') return run.state === 'uncertain' ? this.runtime.reconcile(run.id) : this.runtime.view()
    if (input.action === 'steer' && input.steer?.runId === run.id) {
      importChatAttachments(this.store, input.steer.attachments, input.steerData)
      return this.runtime.steer(input.steer, undefined, input.steerContext)
    }
    if (input.action === 'answer' && input.approval && this.runtime.view().approvals.some(a => a.id === input.approval!.id && a.runId === run.id)) return this.runtime.answer(input.approval)
    throw new Error('Invalid device action')
  }
  async workspace(input: { id?: string; command: string; directory: string; workerId?: string; worktreeBranch?: boolean; allowDirty?: boolean; worktree?: string; parentRunId?: string }) {
    const readFolder = input.command === 'verify' || input.command === 'listFolders'
    const path = readFolder && isHomeRelativeDevicePath(input.directory) ? join(homedir(), input.directory.slice(2)) : input.directory
    if (!isAbsoluteDevicePath(path, DEVICE_PLATFORM)) throw new Error('Use an absolute device workspace path')
    // Reconciliation uses the registered, canonical checkout recorded with the request.
    const directory = input.command === 'reconcile' ? path : await realpath(path).catch(error => {
      if (input.command === 'prepare' && input.id && !this.locks.has(path) &&
        !this.store.db.prepare('SELECT 1 FROM device_operations WHERE id=?').get(input.id)) {
        throw new WorktreePreparationRejected(error instanceof Error ? error.message : String(error))
      }
      throw error
    })
    if (input.command === 'verify') {
      if (!(await stat(directory)).isDirectory()) throw new Error('Choose an existing directory')
      return { directory }
    }
    if (input.command === 'listFolders') {
      const folders: string[] = []
      let truncated = false
      for await (const entry of await opendir(directory)) {
        if (!entry.isDirectory()) continue
        if (folders.length === 200) { truncated = true; break }
        folders.push(entry.name)
      }
      return { directory, folders: folders.sort((a, b) => a.localeCompare(b)), truncated }
    }
    if (this.locks.has(directory)) throw new Error('Device workspace operation in progress')
    this.locks.add(directory)
    try { return await this.operate(input, directory) } finally { this.locks.delete(directory) }
  }
  private async operate(input: { id?: string; command: string; directory: string; workerId?: string; worktreeBranch?: boolean; allowDirty?: boolean; worktree?: string; parentRunId?: string }, directory: string): Promise<unknown> {
    if (input.command === 'reconcile' && typeof input.id === 'string' && /^[\w-]{1,120}$/.test(input.id)) {
      const prior = this.store.db.prepare('SELECT directory FROM device_operations WHERE id=?').get(input.id)
      if (prior && prior.directory !== directory) throw new Error('The recorded checkout differs from the requested checkout')
      if (this.runtime.workspaceActive(directory, false, 'local')) throw new Error('Resolve active device work first')
      // Keep a receipt even when the original prepare request never arrived.
      this.store.db.prepare(`INSERT INTO device_operations VALUES (?,?,'',?) ON CONFLICT(id)
        DO UPDATE SET result=excluded.result WHERE device_operations.result IS NULL`).run(input.id, directory, JSON.stringify({ inspected: true }))
      return { inspected: true }
    }
    if (input.command === 'context') return { directory, head: (await git(directory, ['rev-parse', 'HEAD'])).trim(), status: await git(directory, ['status', '--short']) }
    if (input.command === 'removeWorktree') {
      // Plain `git worktree remove` refuses a checkout with uncommitted or untracked files and keeps its branch.
      const worktree = await realpath(String(input.worktree ?? ''))
      if (!worktree.startsWith(await realpath(join(this.directory, 'contributors')) + '/')) throw new Error('Only Helios worktrees can be removed')
      if (this.runtime.workspaceActive(worktree, false, 'local')) throw new Error('Stop work in this worktree first')
      await git(directory, ['worktree', 'remove', worktree])
      return { removed: true }
    }
    if (input.command !== 'prepare' || !/^[\w-]{1,120}$/.test(input.id ?? '')) throw new Error('Invalid device workspace command')
    if (input.parentRunId !== undefined && (typeof input.parentRunId !== 'string' || !/^[\w-]{1,120}$/.test(input.parentRunId))) throw new WorktreePreparationRejected('Invalid parent run')
    const digest = createHash('sha256').update(JSON.stringify(input)).digest('hex')
    const old = this.store.db.prepare('SELECT digest,result FROM device_operations WHERE id=?').get(input.id!)
    if (old) {
      const saved = old.result ? JSON.parse(String(old.result)) : undefined
      if (saved?.inspected === true) throw new WorktreePreparationRejected('This worktree operation was reconciled. It will not be repeated.')
      if (old.digest !== digest) throw new Error('Workspace command identity reused')
      if (!old.result) throw new Error('Workspace outcome uncertain. Inspect the retained workspace; the operation was not repeated.')
      return saved
    }
    if (this.runtime.workspaceActive(directory, false, 'local', undefined, input.parentRunId) || this.store.db.prepare('SELECT 1 FROM device_operations WHERE directory=? AND result IS NULL').get(directory)) throw new WorktreePreparationRejected('Resolve active or uncertain device workspace work before continuing')
    if (!/^[\w-]{1,120}$/.test(input.workerId ?? '')) throw new WorktreePreparationRejected('Invalid worker')
    const result = await prepareWorkspace(directory, join(this.directory, 'contributors'), input.workerId!, input.worktreeBranch === true, () => {
      this.store.db.prepare('INSERT INTO device_operations VALUES (?,?,?,NULL)').run(input.id!, directory, digest)
    }, input.allowDirty === true)
    this.store.db.prepare('UPDATE device_operations SET result=? WHERE id=?').run(JSON.stringify(result), input.id!)
    return result
  }
}
