import type { DatabaseSync } from "./database.ts"
import { openOrchestrationDatabase } from "./orchestrationDatabase.ts"
import { OrchestrationStore } from "./orchestrationStore.ts"
import { restoreSteerPositions } from "./steerHistory.ts"
import type { SavedThread } from "../src/shared/hub.ts"
import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync } from "node:fs"
import { open, rename, rm } from "node:fs/promises"
import { join } from "node:path"
import { createHash, randomUUID } from "node:crypto"
import { activeRun } from "../src/shared/runtime.ts"
import type { HubRunView } from "../src/shared/runtime.ts"
import { projectFolderSetKey, projectVisible, validateProjects } from "../src/shared/hub.ts"
import { summarizeThread, type ChatSummary } from "../src/shared/chatSummary.ts"
import { isHeliosContextTitle, promptTitle } from "../src/shared/previewText.ts"
import type { DelegationPolicy, HubCommand, HubSnapshot, ProjectFolder, SavedProject } from "../src/shared/hub.ts"

export class Conflict extends Error {}
export class ChatDeletionBusy extends Conflict {}
export class DuplicateProjectFolders extends Conflict {
  constructor() { super("A project already has these folders") }
}

export class Store {
  runtimeTurns: (threadId?: string) => HubRunView[] = () => []
  /** Called after a workspace save, which can add or remove the chats that delegations belong to. */
  onSaved: (phoneRevision?: number) => void = () => {}
  /** Signature of each chat's saved transcript as last written, so an unchanged chat costs no database reads on save. */
  private savedChats = new Map<string, string>()
  retainChild: (id: string) => boolean = () => false
  threadBusy: (id: string) => boolean = () => false
  private owner: DatabaseSync
  readonly db: DatabaseSync
  readonly orchestration: OrchestrationStore
  readonly artifacts: string
  readonly hubId: string
  constructor(directory: string) {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    this.artifacts = join(directory, "artifacts")
    mkdirSync(this.artifacts, { recursive: true, mode: 0o700 })
    const { owner, db } = openOrchestrationDatabase(directory, bytes => this.putArtifact(bytes))
    this.owner = owner
    this.db = db
    this.orchestration = new OrchestrationStore(db, bytes => this.putArtifact(bytes))
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, workspace_id TEXT UNIQUE NOT NULL, host_id TEXT NOT NULL, directory TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS device_workspaces (project_id TEXT NOT NULL,host_id TEXT NOT NULL,directory TEXT NOT NULL,PRIMARY KEY(project_id,host_id));
      CREATE TABLE IF NOT EXISTS threads (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS chat_summaries (
        thread_id TEXT PRIMARY KEY REFERENCES threads(id) ON DELETE CASCADE,
        event_id TEXT NOT NULL, version INTEGER NOT NULL, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS events (sequence INTEGER PRIMARY KEY AUTOINCREMENT, command_id TEXT UNIQUE NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS receipts (id TEXT PRIMARY KEY, digest TEXT NOT NULL, response TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS imports(thread_id TEXT PRIMARY KEY,provider TEXT NOT NULL,host TEXT NOT NULL,home TEXT NOT NULL,native_id TEXT NOT NULL,archive TEXT NOT NULL,gaps TEXT NOT NULL, UNIQUE(provider,host,home,native_id));
      CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      PRAGMA user_version=1;`)
    OrchestrationStore.threadColumns(db)
    restoreSteerPositions(db, hash => this.artifact(hash))
    this.repairContextTitles()
    if (!this.db.prepare("PRAGMA table_info(imports)").all().some(row => row.name === "parent_native_id")) this.db.exec("ALTER TABLE imports ADD COLUMN parent_native_id TEXT")
    if (!this.db.prepare("PRAGMA table_info(imports)").all().some(row => row.name === "source_directory")) this.db.exec("ALTER TABLE imports ADD COLUMN source_directory TEXT")
    if (!this.db.prepare("PRAGMA table_info(imports)").all().some(row => row.name === "shown")) this.db.exec("ALTER TABLE imports ADD COLUMN shown INTEGER")
    let fields = this.db.prepare("PRAGMA table_info(projects)").all()
    if (!fields.some(row => row.name === "registration")) this.db.exec("ALTER TABLE projects ADD COLUMN registration TEXT")
    if (!fields.some(row => row.name === "agent_defaults")) this.db.exec("ALTER TABLE projects ADD COLUMN agent_defaults TEXT")
    if (!fields.some(row => row.name === "name")) this.db.exec("ALTER TABLE projects ADD COLUMN name TEXT")
    if (!fields.some(row => row.name === "folders")) this.db.exec("ALTER TABLE projects ADD COLUMN folders TEXT")
    if (db.prepare("PRAGMA index_list(projects)").all().some(index => index.unique && index.origin === "u" &&
      db.prepare("SELECT group_concat(name, ',') AS columns FROM pragma_index_info(?)").get(index.name)?.columns === "host_id,directory")) {
      db.exec("PRAGMA foreign_keys=OFF")
      try {
        db.exec(`BEGIN IMMEDIATE;
          CREATE TABLE projects_new (id TEXT PRIMARY KEY, workspace_id TEXT UNIQUE NOT NULL, host_id TEXT NOT NULL,
            directory TEXT NOT NULL, registration TEXT, agent_defaults TEXT, name TEXT, folders TEXT);
          INSERT INTO projects_new(rowid,id,workspace_id,host_id,directory,registration,agent_defaults,name,folders)
            SELECT rowid,id,workspace_id,host_id,directory,registration,agent_defaults,name,folders FROM projects;
          DROP TABLE projects;
          ALTER TABLE projects_new RENAME TO projects;`)
        if (db.prepare("PRAGMA foreign_key_check").get()) throw new Error("Could not preserve project references")
        db.exec("COMMIT")
        fields = this.db.prepare("PRAGMA table_info(projects)").all()
      } catch (error) {
        if (db.isTransaction) db.exec("ROLLBACK")
        throw error
      } finally { db.exec("PRAGMA foreign_keys=ON") }
    }
    if (!fields.some(row => row.name === "default_mode")) db.exec("ALTER TABLE projects ADD COLUMN default_mode TEXT")
    if (!fields.some(row => row.name === "default_worktree")) db.exec("ALTER TABLE projects ADD COLUMN default_worktree INTEGER")
    if (!fields.some(row => row.name === "delegation")) db.exec("ALTER TABLE projects ADD COLUMN delegation TEXT")
    if (!fields.some(row => row.name === "pr_writing_model")) db.exec("ALTER TABLE projects ADD COLUMN pr_writing_model TEXT")
    if (!fields.some(row => row.name === "run_scripts")) db.exec("ALTER TABLE projects ADD COLUMN run_scripts TEXT")
    db.exec("CREATE INDEX IF NOT EXISTS projects_opening_folder ON projects(host_id,directory)")
    this.db.prepare("INSERT OR IGNORE INTO metadata VALUES ('hub_id',?)").run(randomUUID())
    this.hubId = String(this.db.prepare("SELECT value FROM metadata WHERE key='hub_id'").get()!.value)
  }
  close() { try { this.db.close() } finally { this.owner.close() } }

  /** Clears native titles captured from Helios's injected prompt preamble and restores each affected chat's prompt title. */
  private repairContextTitles() {
    for (const row of this.db.prepare("SELECT turn_id,data FROM orchestration_turns WHERE json_extract(data,'$.nativeTitle') IS NOT NULL").all()) {
      const data = JSON.parse(String(row.data)) as { nativeTitle?: string }
      if (!data.nativeTitle || !isHeliosContextTitle(data.nativeTitle)) continue
      delete data.nativeTitle
      this.db.prepare("UPDATE orchestration_turns SET data=? WHERE turn_id=?").run(JSON.stringify(data), row.turn_id)
    }
    for (const row of this.db.prepare("SELECT id,data FROM threads WHERE json_extract(data,'$.titleRenamed') IS NULL").all()) {
      const thread = JSON.parse(String(row.data)) as SavedThread
      if (!isHeliosContextTitle(thread.title)) continue
      const turns = this.db.prepare(`SELECT t.turn_id AS id, t.data, m.body AS prompt FROM orchestration_turns t
        LEFT JOIN orchestration_messages m ON m.turn_id=t.turn_id AND m.position=-1
        WHERE t.thread_id=? ORDER BY COALESCE(json_extract(t.data,'$.startedAt'),0), t.ordinal, t.turn_id`).all(row.id)
        .map(item => ({ id: String(item.id), ...JSON.parse(String(item.data)) as { nativeTitle?: string; replacesTurnId?: string; attachments?: { name: string }[] }, prompt: String(item.prompt ?? "") }))
      const validNative = [...turns].reverse().find(turn => turn.nativeTitle && !isHeliosContextTitle(turn.nativeTitle))?.nativeTitle
      const first = turns.find(turn => !turns.some(later => later.replacesTurnId === turn.id)) ?? turns[0]
      const fallback = thread.parentThreadId ? "Side chat" : "New session"
      const title = validNative ?? (first ? promptTitle(first.prompt, first.attachments?.[0]?.name, fallback) : fallback)
      if (!title || title === thread.title) continue
      this.db.prepare("UPDATE threads SET data=?,title=? WHERE id=?").run(JSON.stringify({ ...thread, title }), title, row.id)
    }
  }

  transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE")
    try {
      const result = fn()
      this.db.exec("COMMIT")
      return result
    } catch (error) {
      try {
        if (this.db.isTransaction !== false) this.db.exec("ROLLBACK")
      } catch { /* SQLite already rolled back or closed the transaction. */ }
      this.orchestration.invalidateProjections()
      throw error
    }
  }

  writeThread(thread: SavedThread, projectId: string) { this.savedChats.delete(thread.id); this.orchestration.writeThread(thread, projectId) }

  /** Event payload: the migration only needs project identities, so the saved workspace is not copied into every event. */
  projectIdsPayload() { return JSON.stringify(this.db.prepare("SELECT id FROM projects ORDER BY rowid").all().map(row => ({ id: String(row.id) }))) }

  threadTurns(id: string, before: string | null, limit: number, previews: boolean, settledOnly = false) {
    if (!/^[a-zA-Z0-9_-]{1,120}$/.test(id) || !this.db.prepare("SELECT 1 FROM threads WHERE id=?").get(id)) throw new Error("Chat not found")
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) throw new Error("Invalid page size")
    const imported = Boolean(this.db.prepare("SELECT 1 FROM imports WHERE thread_id=?").get(id))
    return this.orchestration.historyPage(id, imported, before, limit, previews, settledOnly)
  }

  toolOutput(threadId: string, turnId: string, position: number) {
    if (!/^[a-zA-Z0-9_-]{1,120}$/.test(threadId) || !Number.isSafeInteger(position) || position < 0) throw new Error("Tool output not found")
    return { output: this.orchestration.toolOutput(threadId, turnId, position) }
  }

  /** Returns the event sequence committed by a prior workspace command, or null if not committed. */
  receiptRevision(commandId: string): number | null {
    if (!/^[a-zA-Z0-9_-]{1,120}$/.test(commandId)) return null
    const row = this.db.prepare("SELECT sequence FROM events WHERE command_id=?").get(commandId)
    return row ? Number(row.sequence) : null
  }

  /** The committed event sequence, for callers that only compare workspace revisions. */
  revision(): number {
    return Number(this.db.prepare("SELECT COALESCE(MAX(sequence),0) AS revision FROM events").get()!.revision)
  }

  /** Without history, sessions carry no turns; saves use this to avoid rebuilding every transcript. */
  snapshot(history = true, summaries = true): HubSnapshot {
    if (history || summaries) this.orchestration.flushStreams()
    this.classifyProjects()
    const revision = this.revision()
    const imports = new Map(this.db.prepare(`SELECT thread_id,native_id,parent_native_id,host,home,archive,provider,source_directory,shown
      FROM imports WHERE thread_id IN (SELECT id FROM threads)`).all().map(row => [row.thread_id, row]))
    // Only reuse summaries from the same transcript projection and summary format.
    const summaryVersion = 3
    const cached = new Map(history || summaries ? this.db.prepare(`
      SELECT t.id, s.data, s.event_id, COALESCE((SELECT event_id FROM orchestration_events
        WHERE thread_id=t.id ORDER BY sequence DESC LIMIT 1),'') AS latest,
        EXISTS(SELECT 1 FROM orchestration_turns WHERE thread_id=t.id) AS has_turns
      FROM threads t LEFT JOIN chat_summaries s ON s.thread_id=t.id AND s.version=?`)
      .all(summaryVersion).map(row => [row.id, row] as const) : [])
    const changed: { id: string; event: string; summary: ChatSummary }[] = []
    const projects = this.db.prepare("SELECT * FROM projects ORDER BY rowid").all().map(row => ({
      id: String(row.id), workspaceId: String(row.workspace_id), hostId: String(row.host_id), directory: String(row.directory),
      registration: row.registration === "removed" ? "removed" as const : row.registration === "suggested" ? "suggested" as const : "added" as const,
      name: row.name ? String(row.name) : undefined,
      folders: row.folders ? JSON.parse(String(row.folders)) : undefined,
      defaultMode: row.default_mode === "plan" ? "plan" as const : row.default_mode === "build" ? "build" as const : undefined,
      defaultWorktree: row.default_worktree === 1 ? true : undefined,
      delegation: row.delegation ? JSON.parse(String(row.delegation)) : undefined,
      runScripts: row.run_scripts ? JSON.parse(String(row.run_scripts)) : undefined,
      prWritingModelId: typeof row.pr_writing_model === "string" ? row.pr_writing_model : undefined,
      agentDefaults: row.agent_defaults ? JSON.parse(String(row.agent_defaults)) : undefined,
      sessions: this.db.prepare("SELECT data FROM threads WHERE project_id=? ORDER BY rowid").all(row.id).map(t => JSON.parse(String(t.data))),
    }))
    for (const p of projects) for (const thread of p.sessions) {
      const imported = imports.get(thread.id)
      if (imported) {
        thread.importInfo = { providerKind: String(imported.provider), sourceHost: String(imported.host), sourceHome: String(imported.home), ...(imported.source_directory ? { sourceDirectory: String(imported.source_directory) } : {}), nativeId: String(imported.native_id), ...(imported.parent_native_id ? { parentNativeId: String(imported.parent_native_id) } : {}), continuation: imported.archive ? "resumed" : "history-only", ...(imported.shown !== null ? { added: true as const } : {}), ...(imported.shown ? { shown: true as const } : {}) }
        if (imported.host !== "local") { const host = this.db.prepare("SELECT data FROM hosts WHERE id=?").get(imported.host); thread.importInfo.sourceName = host ? JSON.parse(String(host.data)).name : "Unavailable source" }
        thread.turns = []
      }
      // Workspace save checks and acknowledgements only need thread shells. Avoid re-reading
      // an active transcript for every save while its run is streaming.
      if (!history && !summaries) { thread.turns = []; continue }
      const row = cached.get(thread.id)!
      if (!row.has_turns) {
        thread.turns = []
        thread.summary = summarizeThread(thread)
        continue
      }
      thread.summary = row.event_id === row.latest ? JSON.parse(String(row.data)) : undefined
      if (!thread.summary || history) {
        // Start order keeps turns saved without a run, such as rejected admissions, where they happened (matching history pages).
        const turns = [...(imported ? [] : this.orchestration.history(thread.id)), ...this.orchestration.history(thread.id, true)]
          .sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0))
        if (!thread.summary) {
          const rows = this.db.prepare(`SELECT id, json_extract(data,'$.hostId') AS hostId,
            json_extract(data,'$.executionDirectory') AS executionDirectory,
            json_extract(data,'$.request.directory') AS projectDirectory, json_extract(data,'$.context.branch') AS branch
            FROM runs WHERE id=? AND thread_id=?`).all(turns.at(-1)?.id ?? "", thread.id)
          const runs = rows.map(row => ({ id: String(row.id), hostId: typeof row.hostId === "string" ? row.hostId : undefined,
            executionDirectory: typeof row.executionDirectory === "string" ? row.executionDirectory : undefined,
            projectDirectory: typeof row.projectDirectory === "string" ? row.projectDirectory : undefined,
            branch: typeof row.branch === "string" ? row.branch : undefined }))
          thread.summary = summarizeThread({ turns }, runs)
          changed.push({ id: thread.id, event: String(row.latest), summary: thread.summary })
        }
        thread.turns = history ? turns : []
      } else thread.turns = []
    }
    // One SQLite write even when an existing workspace first populates the cache.
    if (changed.length) this.db.prepare(`INSERT OR REPLACE INTO chat_summaries(thread_id,event_id,version,data)
      SELECT json_extract(value,'$.id'),json_extract(value,'$.event'),?,json_extract(value,'$.summary') FROM json_each(?)`)
      .run(summaryVersion, JSON.stringify(changed))
    return { hubId: this.hubId, revision, projects }
  }
  private classifyProjects() {
    const tables = new Set(this.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => row.name))
    if (!tables.has("device_workspaces") || !tables.has("runs")) return
    this.db.exec(`UPDATE projects AS p SET registration = CASE WHEN
      (SELECT e.kind FROM events e, json_each(e.payload) item
        WHERE e.kind IN ('workspace.saved','codex.linked') AND json_extract(item.value,'$.id')=p.id ORDER BY e.sequence LIMIT 1)='codex.linked'
      AND NOT EXISTS(SELECT 1 FROM threads t LEFT JOIN imports i ON i.thread_id=t.id
        WHERE t.project_id=p.id AND (i.thread_id IS NULL OR i.archive<>'' OR EXISTS(SELECT 1 FROM runs r WHERE r.thread_id=t.id)))
      AND NOT EXISTS(SELECT 1 FROM device_workspaces w WHERE w.project_id=p.id)
      THEN 'suggested' ELSE 'added' END WHERE registration IS NULL`)
  }
  registeredProjectId(projectId: unknown, localDirectory?: unknown): string | undefined {
    const row = typeof projectId === "string"
      ? this.db.prepare("SELECT id FROM projects WHERE id=? AND COALESCE(registration,'added')='added'").get(projectId)
      : typeof localDirectory === "string"
        ? this.db.prepare("SELECT id FROM projects WHERE host_id='local' AND directory=? AND COALESCE(registration,'added')='added'").get(localDirectory)
        : undefined
    return row ? String(row.id) : undefined
  }

  projectRoots(projectId: string): ProjectFolder[] {
    const project = this.db.prepare("SELECT host_id,directory,folders FROM projects WHERE id=?").get(projectId)
    if (!project) return []
    const folders = [{ hostId: String(project.host_id), directory: String(project.directory) }, ...this.mappedProjectFolders(projectId),
      ...JSON.parse(String(project.folders ?? "[]")) as ProjectFolder[]]
    return [...new Map(folders.map(folder => [JSON.stringify([folder.hostId, folder.directory]), folder])).values()]
  }

  private mappedProjectFolders(projectId: string): ProjectFolder[] {
    return this.db.prepare("SELECT host_id AS hostId,directory FROM device_workspaces WHERE project_id=? AND host_id<>'local'").all(projectId) as ProjectFolder[]
  }

  checkMappedProjectFolder(projectId: string, folder: ProjectFolder) {
    const project = this.db.prepare("SELECT host_id AS hostId,directory,folders FROM projects WHERE id=? AND COALESCE(registration,'added')='added'").get(projectId) as
      (ProjectFolder & { folders: string | null }) | undefined
    if (!project) return
    const next = projectFolderSetKey([project, ...JSON.parse(project.folders ?? "[]") as ProjectFolder[],
      ...this.mappedProjectFolders(projectId).filter(mapped => mapped.hostId !== folder.hostId), folder])
    if (next === projectFolderSetKey(this.projectRoots(projectId))) return
    const others = this.db.prepare("SELECT id FROM projects WHERE id<>? AND COALESCE(registration,'added')='added'").all(projectId)
    if (others.some(other => next === projectFolderSetKey(this.projectRoots(String(other.id))))) throw new DuplicateProjectFolders()
  }

  /** The project's delegation policy; absent means delegation only happens on an explicit request. */
  delegationPolicy(projectId: string): DelegationPolicy | undefined {
    const row = this.db.prepare("SELECT delegation FROM projects WHERE id=?").get(projectId)
    return row?.delegation ? JSON.parse(String(row.delegation)) : undefined
  }
  projectFolders(projectId: string, hostId: string): string[] {
    return this.projectRoots(projectId).filter(folder => folder.hostId === hostId).map(folder => folder.directory)
  }

  projectFolder(projectId: string, hostId: string, selected?: string) {
    const folders = this.projectFolders(projectId, hostId)
    if (selected !== undefined ? !folders.includes(selected) : !folders.length) throw new Error("Choose an available project folder on the selected computer")
    return selected ?? folders[0]
  }

  threadFolder(threadId: string, hostId: string, selected?: string) {
    const row = this.db.prepare("SELECT project_id FROM threads WHERE id=?").get(threadId)
    return this.projectFolder(String(row?.project_id ?? ""), hostId, selected)
  }

  save(command: HubCommand, phoneChatId?: string): HubSnapshot {
    if (!command || typeof command.id !== "string" || !/^[a-zA-Z0-9_-]{1,120}$/.test(command.id) || !Number.isSafeInteger(command.expectedRevision) || command.expectedRevision < 0) throw new Error("Invalid command")
    validateProjects(command.projects, { allowMissingTurns: true })
    const digest = createHash("sha256").update(JSON.stringify(command)).digest("hex")
    this.db.exec("BEGIN IMMEDIATE")
    try {
      const previous = this.db.prepare("SELECT digest,response FROM receipts WHERE id=?").get(command.id)
      if (previous) {
        if (previous.digest !== digest) throw new Conflict("Command identity was reused with different content")
        this.db.exec("COMMIT")
        // A retry gets the current state. Older receipts kept the whole snapshot, which grew the database by tens of megabytes per save.
        return String(previous.response) ? JSON.parse(String(previous.response)) : this.snapshot(false, false)
      }
      const current = this.snapshot(false, false)
      if (current.revision !== command.expectedRevision) throw new Conflict("The hub changed on another client. Reload before saving; your local recovery copy is retained.")
      const key = (project: Pick<SavedProject, "id" | "hostId" | "directory" | "folders">) => projectFolderSetKey([project, ...project.folders ?? [], ...this.mappedProjectFolders(project.id)])
      const previousKeys = new Map(current.projects.filter(projectVisible).map(project => [project.id, key(project)]))
      const visibleProjects = command.projects.filter(projectVisible)
      const nextKeys = visibleProjects.map(key)
      for (const [index, project] of visibleProjects.entries()) {
        const folderSet = nextKeys[index]
        if (previousKeys.get(project.id) !== folderSet && nextKeys.indexOf(folderSet) !== nextKeys.lastIndexOf(folderSet)) {
          throw new DuplicateProjectFolders()
        }
      }
      for (const project of current.projects) {
        const saved = command.projects.find(p => p.id === project.id)
        if (saved && (saved.hostId !== project.hostId || saved.directory !== project.directory)) throw new Conflict("Saved runs depend on the original project registration path")
        for (const thread of project.sessions) {
          if (this.threadBusy(thread.id) && !command.projects.some(p => p.sessions.some(t => t.id === thread.id))) throw new ChatDeletionBusy("Resolve delegated work before deleting this chat")
          if (thread.importInfo?.continuation === "resumed" && command.projects.some(p => p.id !== project.id && p.sessions.some(t => t.id === thread.id))) throw new Conflict("A resumed Codex chat stays in its original project folder")
        }
      }
      // The first project listing a thread owns it, as in a linear find, so build each lookup once per save.
      const projectByThread = <P extends { sessions: { id: string }[] }>(projects: P[]) => {
        const owners = new Map<string, P>()
        for (const project of projects) for (const thread of project.sessions) if (!owners.has(thread.id)) owners.set(thread.id, project)
        return owners
      }
      const nextOwners = projectByThread(command.projects), currentOwners = projectByThread(current.projects)
      for (const run of this.runtimeTurns()) {
        const nextProject = nextOwners.get(run.threadId)
        const currentProject = currentOwners.get(run.threadId)
        if (activeRun(run.state) && !nextProject && !(this.retainChild(run.threadId) && command.projects.some(p => p.id === currentProject?.id))) throw new ChatDeletionBusy("Stop or reconcile active work before deleting its thread")
        if (nextProject && currentProject && nextProject.id !== currentProject.id) throw new Conflict("Native workspace relocation is not supported yet")
      }
      const linked = new Set(this.db.prepare("SELECT thread_id FROM imports").all().map(row => row.thread_id))
      const projects = command.projects.map(project => ({ ...project, sessions: project.sessions.map(thread => linked.has(thread.id) ? { ...thread, turns: [] } : thread) }))
      for (const project of projects) {
        const incoming = new Set(project.sessions.map(thread => thread.id))
        for (const thread of current.projects.find(item => item.id === project.id)?.sessions ?? []) {
          if (this.retainChild(thread.id) && !incoming.has(thread.id)) {
            const { turns: _turns, ...shell } = thread
            project.sessions.push(shell)
          }
        }
      }
      const keep = new Set(projects.flatMap(project => project.sessions.map(thread => thread.id)))
      for (const row of this.db.prepare("SELECT id FROM threads").all()) if (!keep.has(String(row.id))) { this.savedChats.delete(String(row.id)); this.orchestration.removeThread(String(row.id)) }
      const nextProjects = new Set(projects.map(project => project.id))
      for (const row of this.db.prepare("SELECT id FROM projects").all()) if (!nextProjects.has(String(row.id))) this.db.prepare("DELETE FROM projects WHERE id=?").run(row.id)
      const project = this.db.prepare(`INSERT INTO projects(id,workspace_id,host_id,directory,registration,agent_defaults,name,folders,default_mode,default_worktree,delegation,pr_writing_model,run_scripts) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET workspace_id=excluded.workspace_id,host_id=excluded.host_id,directory=excluded.directory,
        registration=excluded.registration,agent_defaults=excluded.agent_defaults,name=excluded.name,folders=excluded.folders,default_mode=COALESCE(excluded.default_mode,projects.default_mode),default_worktree=COALESCE(excluded.default_worktree,projects.default_worktree),delegation=COALESCE(excluded.delegation,projects.delegation),pr_writing_model=excluded.pr_writing_model,run_scripts=COALESCE(excluded.run_scripts,projects.run_scripts)`)
      const runIds = new Set(this.runtimeTurns().map(run => run.id))
      const written = new Map<string, string>()
      for (const p of projects) {
        const previous = current.projects.find(old => old.id === p.id)
        const prWritingModelId = p.prWritingModelId === undefined ? previous?.prWritingModelId : p.prWritingModelId
        project.run(p.id, p.workspaceId, p.hostId, p.directory, p.registration ?? previous?.registration ?? "added", p.agentDefaults ? JSON.stringify(p.agentDefaults) : null, p.name ?? null, p.folders?.length ? JSON.stringify(p.folders) : null, p.defaultMode ?? null, p.defaultWorktree === undefined ? null : Number(p.defaultWorktree), p.delegation ? JSON.stringify(p.delegation) : null, prWritingModelId ?? null, p.runScripts ? JSON.stringify(p.runScripts) : null)
        for (const t of p.sessions) {
          const thread = { ...t, turns: t.turns?.filter(turn => !runIds.has(turn.id)) }
          const signature = createHash("sha1").update(JSON.stringify([p.id, thread])).digest("hex")
          const { turns: _turns, summary: _summary, ...shell } = thread
          const stored = this.db.prepare("SELECT project_id,data FROM threads WHERE id=?").get(thread.id)
          if (!stored && !thread.turns) throw new Error("New chats must include their turns")
          if (this.savedChats.get(thread.id) !== signature || stored?.project_id !== p.id || stored.data !== JSON.stringify(shell)) {
            this.orchestration.writeThread(thread, p.id)
          }
          written.set(thread.id, signature)
        }
      }
      this.db.prepare("INSERT INTO events(command_id,kind,payload,created_at) VALUES (?,?,?,?)").run(command.id, phoneChatId ? "phone.chat." + phoneChatId : "workspace.saved", this.projectIdsPayload(), Date.now())
      const result = this.snapshot(false, false)
      this.db.prepare("INSERT INTO receipts VALUES (?,?,?)").run(command.id, digest, "")
      this.db.exec("COMMIT")
      for (const [id, signature] of written) this.savedChats.set(id, signature)
      this.onSaved(phoneChatId ? result.revision : undefined)
      return result
    } catch (error) { if (this.db.isTransaction) this.db.exec("ROLLBACK"); throw error }
  }
  putArtifact(bytes: Uint8Array) {
    const hash = createHash("sha256").update(bytes).digest("hex")
    const destination = join(this.artifacts, hash)
    if (!existsSync(destination)) {
      const temporary = join(this.artifacts, `${hash}.${randomUUID()}`)
      writeFileSync(temporary, bytes, { mode: 0o600, flag: "wx" })
      renameSync(temporary, destination)
    }
    return hash
  }
  /** Saves a stream of up to `limit` bytes without holding it in memory. */
  async putArtifactStream(source: AsyncIterable<Uint8Array>, limit: number) {
    const temporary = join(this.artifacts, `stream.${randomUUID()}`)
    const digest = createHash("sha256")
    let size = 0
    try {
      const file = await open(temporary, "wx", 0o600)
      try {
        for await (const chunk of source) {
          size += chunk.length
          if (size > limit) throw new Error("The file is larger than expected.")
          digest.update(chunk)
          await file.writeFile(chunk)
        }
      } finally { await file.close() }
      const hash = digest.digest("hex")
      await rename(temporary, join(this.artifacts, hash))
      return { hash, size }
    } catch (error) {
      await rm(temporary, { force: true })
      throw error
    }
  }
  artifactPath(hash: string) {
    if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error("Invalid artifact identity")
    return join(this.artifacts, hash)
  }
  artifact(hash: string) {
    return readFileSync(this.artifactPath(hash))
  }
}
