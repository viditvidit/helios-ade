import { randomUUID } from "node:crypto"
import type { DatabaseSync } from "./database.ts"
import type { SavedThread, SavedTurn } from "../src/shared/hub.ts"
import type { ContextPacket } from "../src/shared/participants.ts"
import type { ToolPart, TranscriptPart } from "../src/shared/runner.ts"
import type { Approval, NativeItem, RunRequest, HubRunView } from "../src/shared/runtime.ts"
import { activeRun, isAcpKind, projectionFields, sameFields } from "../src/shared/runtime.ts"
import type { ScratchpadImage } from "../src/shared/scratchpads.ts"
import type { FileChangeTurn } from "../src/shared/turnFileChanges.ts"

export type StoredRun = HubRunView & {
  chatReferences?: string[]
  steerChatReferences?: Record<string, string[]>
  scratchpadReferences?: string[]
  steerScratchpadReferences?: Record<string, string[]>
  scratchpadImages?: ScratchpadImage[]
  /** Saved revision of each mentioned scratchpad when the run's context was prepared. */
  scratchpadRevisions?: Record<string, number>
  workspaceRoots?: string[]
  request: RunRequest; items: NativeItem[]; injectedContext?: string; deviceSequence?: number
  resumeInput?: Pick<RunRequest, "prompt" | "attachments">
  acpOutcome?: "completed" | "interrupted" | "failed"
  /** Native session occupancy reported by the provider, kept for sizing the next handoff. */
  context?: ContextPacket; runtimePid?: number; dispatched?: boolean; goalStatus?: string; goalTurnActive?: boolean
  parentRunId?: string; sideChatRootId?: string; stopRequested?: boolean; projectHostId?: string
  projectScope?: readonly [coordinatorId: string, projectId: string]
}

export function isProviderChild(item: NativeItem) {
  return item.type === "collabAgentToolCall" || item.backgroundWork === true || (item.type === "mcpToolCall" && (item.childAgent === true || item.tool === "Antigravity subagent"))
}

const json = <T>(value: unknown): T => JSON.parse(String(value)) as T

type EncodedPart = { fields: unknown[]; json: string; type: string; text?: string; phase?: string }
type PersistedRun = { eventId: string; parts: EncodedPart[]; items: unknown[][]; state: StoredRun["state"] }
function encodePart(part: TranscriptPart, previous?: EncodedPart): EncodedPart {
  const fields = projectionFields(part)
  if (previous && sameFields(previous.fields, fields)) return previous
  return { fields, json: JSON.stringify(part), type: part.type, ...(part.type === "text" && { text: part.text, phase: part.phase }) }
}
const PERSISTED_RUN_LIMIT = 64
const startedAt = "COALESCE(json_extract(t.data,'$.startedAt'),0)"

const savedFileActivity = new WeakMap<SavedTurn, () => TranscriptPart[]>()

export function turnForFileSummary(turn: SavedTurn): FileChangeTurn {
  const read = savedFileActivity.get(turn)
  if (!read) return turn
  const { id, providerKind, fileChanges } = turn
  return { id, providerKind, fileChanges, get parts() { return read() } }
}

const OUTPUT_PREVIEW_LIMIT = 8192
const OUTPUT_PREVIEW_EDGE = 2048

/** Delegation cards match task IDs in these outputs, and file summaries parse edit records unless the turn saved every patch. */
function keepsFullOutput(turn: SavedTurn, part: ToolPart) {
  if (part.name.endsWith("helios_delegate_task")) return true
  // Loaded chat summaries also derive branch names and PR links from command output.
  if (/^(?:On branch |Switched to (?:a new )?branch |## )/m.test(part.output) || /github\.com\//i.test(part.output)) return true
  if (turn.fileChanges?.every(file => file.patch)) return false
  return part.name === "fileChange" || (turn.id.startsWith("import-") && part.name === "Edited files") ||
    (isAcpKind(turn.providerKind) && (Array.isArray(part.editedPaths) || part.output.startsWith("[")))
}

/** Transcript pages send the start and end of a long tool output; Work details reads the rest when expanded. */
function previewTurn(turn: SavedTurn): SavedTurn {
  if (!turn.parts.some(part => part.type === "tool" && part.output.length > OUTPUT_PREVIEW_LIMIT)) return turn
  return { ...turn, parts: turn.parts.map((part, position) => {
    if (part.type !== "tool" || part.output.length <= OUTPUT_PREVIEW_LIMIT || keepsFullOutput(turn, part)) return part
    return { ...part, output: part.output.slice(0, OUTPUT_PREVIEW_EDGE) + "\n…\n" + part.output.slice(-OUTPUT_PREVIEW_EDGE),
      outputOmitted: { turnId: turn.id, position, length: part.output.length } }
  }) }
}

export class OrchestrationStore {
  private db: DatabaseSync
  private artifact: (bytes: Buffer) => string
  private fileActivity: ReturnType<DatabaseSync["prepare"]>
  private transcriptRows: ReturnType<DatabaseSync["prepare"]>
  private persisted = new Map<string, PersistedRun>()
  private released = new Set<string>()
  private commandSets = new Map<string, NonNullable<SavedTurn["commands"]>>()
  private statements = new Map<string, ReturnType<DatabaseSync["prepare"]>>()

  private statement(sql: string) {
    let statement = this.statements.get(sql)
    if (!statement) {
      statement = this.db.prepare(sql)
      this.statements.set(sql, statement)
    }
    return statement
  }

  flushStreams: (threadId?: string) => void = () => {}
  invalidateProjections() { this.persisted.clear() }

  private lastEventId = ""
  constructor(db: DatabaseSync, artifact: (bytes: Buffer) => string) {
    this.db = db
    this.artifact = artifact
    this.fileActivity = db.prepare(`SELECT data FROM orchestration_activity
      WHERE turn_id=? AND status='completed' AND (json_extract(data,'$.name')='fileChange'
        OR (? AND (json_type(data,'$.editedPaths')='array' OR substr(json_extract(data,'$.output'),1,1)='['))
        OR (? AND json_extract(data,'$.name')='Edited files')) ORDER BY position`)
    this.transcriptRows = db.prepare(`SELECT position,body,phase,NULL AS data FROM orchestration_messages WHERE turn_id=? AND position>=?
      UNION ALL SELECT position,NULL,NULL,data FROM orchestration_activity WHERE turn_id=? ORDER BY position`)
  }

  static schema(db: DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS orchestration_events(
        sequence INTEGER PRIMARY KEY AUTOINCREMENT,event_id TEXT NOT NULL UNIQUE,
        thread_id TEXT NOT NULL,run_id TEXT,event_type TEXT NOT NULL,created_at INTEGER NOT NULL,payload TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS orchestration_events_thread ON orchestration_events(thread_id,sequence);
      CREATE INDEX IF NOT EXISTS orchestration_events_run ON orchestration_events(run_id,sequence);
      CREATE TABLE IF NOT EXISTS orchestration_receipts(
        command_id TEXT PRIMARY KEY,digest TEXT NOT NULL,run_id TEXT NOT NULL,result_sequence INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS orchestration_turns(
        turn_id TEXT PRIMARY KEY,thread_id TEXT NOT NULL,run_id TEXT,ordinal INTEGER NOT NULL,data TEXT NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS orchestration_turns_run ON orchestration_turns(run_id) WHERE run_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS orchestration_turns_thread ON orchestration_turns(thread_id,ordinal,turn_id);
      CREATE TABLE IF NOT EXISTS orchestration_messages(
        turn_id TEXT NOT NULL,position INTEGER NOT NULL,role TEXT NOT NULL,body TEXT NOT NULL,phase TEXT,
        PRIMARY KEY(turn_id,position),FOREIGN KEY(turn_id) REFERENCES orchestration_turns(turn_id) ON DELETE CASCADE);
      CREATE TABLE IF NOT EXISTS orchestration_activity(
        turn_id TEXT NOT NULL,position INTEGER NOT NULL,kind TEXT NOT NULL,status TEXT NOT NULL,data TEXT NOT NULL,
        PRIMARY KEY(turn_id,position),FOREIGN KEY(turn_id) REFERENCES orchestration_turns(turn_id) ON DELETE CASCADE);
      CREATE TABLE IF NOT EXISTS orchestration_native_items(
        run_id TEXT NOT NULL,ordinal INTEGER NOT NULL,item_id TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(run_id,ordinal));
      CREATE TABLE IF NOT EXISTS orchestration_provider_threads(
        participant_id TEXT PRIMARY KEY,thread_id TEXT NOT NULL,account_id TEXT NOT NULL,native_id TEXT NOT NULL,
        UNIQUE(account_id,native_id));
      CREATE INDEX IF NOT EXISTS orchestration_provider_threads_by_thread ON orchestration_provider_threads(thread_id);
      CREATE TABLE IF NOT EXISTS orchestration_provider_sessions(
        run_id TEXT PRIMARY KEY,thread_id TEXT NOT NULL,participant_id TEXT,provider TEXT NOT NULL,account_id TEXT NOT NULL,
        computer_id TEXT NOT NULL,directory TEXT NOT NULL,native_id TEXT,process_id INTEGER,status TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS orchestration_provider_sessions_by_thread ON orchestration_provider_sessions(thread_id,participant_id);
      CREATE TABLE IF NOT EXISTS orchestration_requests(
        id TEXT PRIMARY KEY,thread_id TEXT NOT NULL,run_id TEXT NOT NULL,status TEXT NOT NULL,data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS orchestration_requests_run ON orchestration_requests(run_id,status);
      CREATE TABLE IF NOT EXISTS orchestration_queue(
        sequence INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT NOT NULL UNIQUE,thread_id TEXT NOT NULL,after_run_id TEXT NOT NULL,
        request TEXT NOT NULL,state TEXT NOT NULL,reason TEXT);
      CREATE INDEX IF NOT EXISTS orchestration_queue_by_thread ON orchestration_queue(thread_id,state,sequence);
      CREATE INDEX IF NOT EXISTS orchestration_queue_by_state ON orchestration_queue(state,sequence);
      CREATE TABLE IF NOT EXISTS orchestration_children(
        id TEXT PRIMARY KEY,parent_run_id TEXT NOT NULL,thread_id TEXT NOT NULL,kind TEXT NOT NULL,status TEXT NOT NULL,data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS orchestration_children_by_parent ON orchestration_children(parent_run_id);
    `)
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='runs'").get()) OrchestrationStore.runColumns(db)
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='threads'").get()) OrchestrationStore.threadColumns(db)
  }

  static threadColumns(db: DatabaseSync) {
    const columns = new Set(db.prepare("PRAGMA table_info(threads)").all().map(row => row.name))
    for (const column of ["title TEXT", "updated_at INTEGER", "selected_model_id TEXT"]) {
      if (!columns.has(column.split(" ")[0])) db.exec(`ALTER TABLE threads ADD COLUMN ${column}`)
    }
    db.exec("CREATE INDEX IF NOT EXISTS orchestration_threads_project_updated ON threads(project_id,updated_at,id)")
  }

  static runColumns(db: DatabaseSync) {
    const columns = new Set(db.prepare("PRAGMA table_info(runs)").all().map(row => row.name))
    for (const column of ["ordinal INTEGER", "provider TEXT", "status TEXT", "provider_thread_id TEXT", "parent_run_id TEXT"]) {
      if (!columns.has(column.split(" ")[0])) db.exec(`ALTER TABLE runs ADD COLUMN ${column}`)
    }
    db.exec("CREATE UNIQUE INDEX IF NOT EXISTS orchestration_runs_thread_ordinal ON runs(thread_id,ordinal); CREATE INDEX IF NOT EXISTS orchestration_runs_thread_status ON runs(thread_id,status)")
  }

  append(threadId: string, runId: string | null, type: string, payload: unknown) {
    const encoded = JSON.stringify(payload)
    const data = Buffer.byteLength(encoded) > 65536 ? JSON.stringify({ artifact: this.artifact(Buffer.from(encoded)) }) : encoded
    this.lastEventId = randomUUID()
    const row = this.statement("INSERT INTO orchestration_events(event_id,thread_id,run_id,event_type,created_at,payload) VALUES (?,?,?,?,?,?)")
      .run(this.lastEventId, threadId, runId, type, Date.now(), data)
    return Number(row.lastInsertRowid)
  }

  receipt(id: string) {
    const row = this.statement("SELECT digest FROM orchestration_receipts WHERE command_id=?").get(id)
    return row ? String(row.digest) : undefined
  }

  writeReceipt(run: StoredRun, digest: string) {
    this.statement("INSERT INTO orchestration_receipts VALUES (?,?,?,?)").run(run.id, digest, run.id, run.sequence)
  }

  saveRun(run: StoredRun, event: unknown) {
    const ordinal = Number(this.statement("SELECT ordinal FROM runs WHERE id=?").get(run.id)?.ordinal ??
      this.statement("SELECT COALESCE(MAX(ordinal),0)+1 AS ordinal FROM runs WHERE thread_id=?").get(run.threadId)?.ordinal ?? 1)
    const provider = run.turn.providerKind ?? "codex"
    const { turn, items, ...metadata } = run
    const previous = this.persisted.get(turn.id)
    // Verify the exact event, even for callers that roll back outside Store.transaction.
    const saved = previous && this.statement("SELECT 1 FROM orchestration_events WHERE event_id=?").get(previous.eventId) ? previous : undefined
    this.persisted.delete(turn.id)
    const fields = items.map(projectionFields)
    const parts: EncodedPart[] = []
    const changes = this.writeTurn(run.threadId, turn, ordinal, run.id, parts, saved?.parts)
    for (const [index, item] of items.entries()) {
      if (sameFields(saved?.items[index], fields[index])) continue
      this.statement(`INSERT INTO orchestration_native_items VALUES (?,?,?,?)
        ON CONFLICT(run_id,ordinal) DO UPDATE SET item_id=excluded.item_id,data=excluded.data WHERE data<>excluded.data`)
        .run(run.id, index, item.id, JSON.stringify(item))
    }
    const state = { status: run.state, stopRequested: run.stopRequested, dispatched: run.dispatched === true, nativeId: run.nativeThreadId, nativeTurnId: run.nativeTurnId,
      participantId: run.participantId, provider, computerId: run.hostId ?? "local", directory: run.executionDirectory ?? run.request.directory }
    run.sequence = this.append(run.threadId, run.id, "run.projected", { state, changes, cause: this.eventKind(event) })
    if (activeRun(run.state)) {
      this.persisted.set(turn.id, { eventId: this.lastEventId, parts, items: fields, state: run.state })
      if (this.persisted.size > PERSISTED_RUN_LIMIT) this.persisted.delete(this.persisted.keys().next().value!)
    }
    const receipt: Omit<StoredRun, "turn" | "items"> = { ...metadata, sequence: run.sequence }
    // A released run no longer holds the context it was sent, so saving it again keeps the stored copy.
    const stored = this.released.has(run.id) && this.statement("SELECT data FROM runs WHERE id=?").get(run.id)
    if (stored) {
      const prior = json<typeof receipt>(stored.data)
      receipt.injectedContext ??= prior.injectedContext
      if (receipt.context && prior.context) receipt.context = { ...receipt.context, text: receipt.context.text || prior.context.text }
    }
    this.statement(`INSERT INTO runs(id,thread_id,data,ordinal,provider,status,provider_thread_id,parent_run_id) VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET data=excluded.data,ordinal=excluded.ordinal,provider=excluded.provider,status=excluded.status,
      provider_thread_id=excluded.provider_thread_id,parent_run_id=excluded.parent_run_id`)
      .run(run.id, run.threadId, JSON.stringify(receipt), ordinal, provider, run.state,
        run.nativeThreadId ? run.participantId ?? null : null, run.parentRunId ?? null)
    if (run.runtimePid || run.nativeThreadId || run.runtimeHostId) {
      this.statement(`INSERT INTO orchestration_provider_sessions VALUES (?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(run_id) DO UPDATE SET native_id=excluded.native_id,process_id=excluded.process_id,status=excluded.status`)
        .run(run.id, run.threadId, run.participantId ?? null, provider, run.accountId, state.computerId, state.directory,
          run.nativeThreadId ?? null, run.runtimePid ?? null, run.state)
    }
    for (const [index, item] of items.entries()) if (isProviderChild(item)) {
      if (saved?.state === run.state && sameFields(saved.items[index], fields[index])) continue
      const status = item.status ?? "completed"
      const resolved = ["running", "pending", "inProgress", "in_progress"].includes(status) &&
        ["interrupted", "uncertain", "failed"].includes(run.state) ? run.state : status
      this.child(`${run.id}:${item.id}`, run.id, run.threadId, item.backgroundWork ? "background" : "native", resolved, item)
    }
    if (run.parentRunId && saved?.state !== run.state) this.child(run.id, run.parentRunId, run.threadId, "team", run.state, { runId: run.id })
  }

  private eventKind(event: unknown) {
    if (event && typeof event === "object" && "method" in event && typeof event.method === "string") return event.method
    return undefined
  }

  loadRuns(): StoredRun[] {
    this.flushStreams()
    const query = this.statement(`SELECT CASE WHEN COALESCE(r.status,json_extract(r.data,'$.state')) IN ('starting','running','uncertain')
      THEN r.data ELSE json_remove(r.data,'$.context.text','$.injectedContext') END AS receipt,
      t.turn_id,t.data,m.body AS prompt FROM runs r
      LEFT JOIN orchestration_turns t ON t.run_id=r.id
      LEFT JOIN orchestration_messages m ON m.turn_id=t.turn_id AND m.position=-1 ORDER BY r.rowid`)
    const rows = typeof query.iterate === "function" ? query.iterate() : query.all()
    const runs: StoredRun[] = []
    for (const row of rows) {
      if (row.turn_id == null) throw new Error("A saved run is missing its transcript projection")
      const metadata = json<Omit<StoredRun, "turn" | "items">>(row.receipt)
      const live = activeRun(metadata.state)
      const rawPrompt = String(row.prompt ?? "")
      const prompt = rawPrompt === metadata.request.prompt ? metadata.request.prompt : rawPrompt
      const run: StoredRun = { ...metadata, turn: {
        modelId: metadata.request.modelId, reasoningEffort: metadata.request.reasoningEffort,
        ...json<Omit<SavedTurn, "prompt" | "parts">>(row.data), prompt,
        parts: live ? this.parts(String(row.turn_id)) : [],
      }, items: live ? this.nativeItems(metadata.id) : [] }
      if (!live) this.releaseRunBody(run)
      runs.push(run)
    }
    return runs
  }

  nativeItems(runId: string): NativeItem[] {
    this.flushStreams()
    return this.statement("SELECT data FROM orchestration_native_items WHERE run_id=? ORDER BY ordinal")
      .all(runId).map(item => json<NativeItem>(item.data))
  }

  private internCommands(commands: NonNullable<SavedTurn["commands"]>) {
    const key = JSON.stringify(commands)
    const existing = this.commandSets.get(key)
    if (existing) {
      this.commandSets.delete(key)
      this.commandSets.set(key, existing)
      return existing
    }
    this.commandSets.set(key, commands)
    if (this.commandSets.size > 32) this.commandSets.delete(this.commandSets.keys().next().value!)
    return commands
  }

  /** Keep the turn's identity and metadata. The context sent with a settled turn stays in the database. Historical consumers read its parts without keeping them in the runtime. */
  releaseRunBody(run: StoredRun) {
    const turn = run.turn
    const { id } = turn
    this.persisted.delete(id)
    run.items = []
    // In place: a turn that settles at once can still be marking this packet as delivered.
    if (run.context) run.context.text = ""
    delete run.injectedContext
    if (turn.commands) turn.commands = this.internCommands(turn.commands)
    this.released.add(run.id)
    let updated: TranscriptPart[] | undefined
    Object.defineProperty(turn, "parts", {
      configurable: true, enumerable: true,
      get: () => updated ?? this.parts(id),
      set: (parts: TranscriptPart[]) => { updated = parts },
    })
    // File totals only need successful edit receipts. Keep other tool output and prose off the snapshot path.
    savedFileActivity.set(turn, () => updated ?? this.fileActivity
      .all(id, Number(isAcpKind(turn.providerKind)), Number(id.startsWith("import-"))).map(row => json<TranscriptPart>(row.data)))
  }

  writeThread(thread: Omit<SavedThread, "turns"> & { turns?: SavedTurn[] }, projectId: string) {
    const { turns, summary: _summary, ...shell } = thread
    const before = this.statement("SELECT project_id,data FROM threads WHERE id=?").get(thread.id)
    this.statement(`INSERT INTO threads(id,project_id,data,title,updated_at,selected_model_id) VALUES (?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET project_id=excluded.project_id,data=excluded.data,title=excluded.title,
      updated_at=excluded.updated_at,selected_model_id=excluded.selected_model_id`)
      .run(thread.id, projectId, JSON.stringify(shell), thread.title, thread.updatedAt ?? null, thread.modelId ?? null)
    if (!turns) {
      if (before?.project_id !== projectId || before.data !== JSON.stringify(shell)) this.append(thread.id, null, "thread.projected", { projectId, shell, changes: [], removed: [] })
      return
    }
    const ids = new Set(turns.map(turn => turn.id))
    const removed: string[] = []
    for (const row of this.statement("SELECT turn_id FROM orchestration_turns WHERE thread_id=? AND run_id IS NULL").all(thread.id)) {
      if (!ids.has(String(row.turn_id))) {
        this.persisted.delete(String(row.turn_id))
        this.statement("DELETE FROM orchestration_turns WHERE turn_id=?").run(row.turn_id)
        removed.push(String(row.turn_id))
      }
    }
    const changes = turns.flatMap((turn, index) => {
      const change = this.writeTurn(thread.id, turn, index + 1, null)
      return change ? [change] : []
    })
    if (before?.project_id !== projectId || before.data !== JSON.stringify(shell) || changes.length || removed.length) {
      this.append(thread.id, null, "thread.projected", { projectId, shell, changes, removed })
    }
  }

  removeThread(threadId: string) {
    for (const row of this.statement("SELECT turn_id FROM orchestration_turns WHERE thread_id=?").all(threadId)) this.persisted.delete(String(row.turn_id))
    this.statement("DELETE FROM orchestration_turns WHERE thread_id=? AND run_id IS NULL").run(threadId)
    if (this.statement("DELETE FROM threads WHERE id=?").run(threadId).changes) this.append(threadId, null, "thread.removed", {})
  }

  history(threadId: string, managed = false) {
    if (managed) this.flushStreams(threadId)
    return this.statement(`SELECT t.*${managed ? ",json_extract(r.data,'$.request.modelId') AS model,json_extract(r.data,'$.request.reasoningEffort') AS effort" : ""}
      FROM orchestration_turns t ${managed ? "JOIN runs r ON r.id=t.run_id" : ""}
      WHERE t.thread_id=? AND t.run_id IS ${managed ? "NOT " : ""}NULL ORDER BY t.ordinal,t.turn_id`)
      .all(threadId).map(row => this.readTurn(row))
  }

  /** Pages turns in start order, so a turn saved without a run (such as a rejected admission) keeps its place among run turns. */
  historyPage(threadId: string, imported: boolean, before: string | null, limit: number, previews: boolean) {
    this.flushStreams(threadId)
    const anchor = before === null ? undefined : this.statement(`SELECT ${startedAt} AS started,(t.run_id IS NOT NULL) AS managed,t.ordinal
      FROM orchestration_turns t LEFT JOIN runs r ON r.id=t.run_id
      WHERE t.thread_id=? AND t.turn_id=? AND (?=0 OR t.run_id IS NOT NULL) AND (t.run_id IS NULL OR r.id IS NOT NULL)`)
      .get(threadId, before, Number(imported))
    if (before !== null && !anchor) throw new Error("Turn not found")
    const rows = this.statement(`SELECT t.*,r.status AS run_status,json_extract(r.data,'$.request.modelId') AS model,json_extract(r.data,'$.request.reasoningEffort') AS effort
      FROM orchestration_turns t LEFT JOIN runs r ON r.id=t.run_id
      WHERE t.thread_id=? AND (?=0 OR t.run_id IS NOT NULL) AND (t.run_id IS NULL OR r.id IS NOT NULL)
        AND (?=0 OR (${startedAt},t.run_id IS NOT NULL,t.ordinal,t.turn_id)<(?,?,?,?))
      ORDER BY ${startedAt} DESC,(t.run_id IS NOT NULL) DESC,t.ordinal DESC,t.turn_id DESC LIMIT ?`)
      .all(threadId, Number(imported), Number(before !== null), Number(anchor?.started ?? 0), Number(anchor?.managed ?? 0), Number(anchor?.ordinal ?? 0), before ?? "", limit + 1)
    const more = rows.length > limit
    if (more) rows.pop()
    rows.reverse()
    const turns = rows.map(row => {
      const turn = this.readTurn(row)
      // Only settled, hub-owned turns are immutable and excluded from renderer saves.
      return previews && ["completed", "failed", "interrupted"].includes(String(row.run_status)) ? previewTurn(turn) : turn
    })
    return { turns, before: more ? String(rows[0].turn_id) : null }
  }

  /** The full output of one saved tool part, for a transcript page that sent only its preview. */
  toolOutput(threadId: string, turnId: string, position: number): string {
    this.flushStreams(threadId)
    const row = this.statement(`SELECT a.data FROM orchestration_activity a JOIN orchestration_turns t ON t.turn_id=a.turn_id
      JOIN threads h ON h.id=t.thread_id
      WHERE t.thread_id=? AND t.run_id IS NOT NULL AND a.turn_id=? AND a.position=?`).get(threadId, turnId, position)
    if (!row) throw new Error("Tool output not found")
    return json<ToolPart>(row.data).output
  }

  private readTurn(row: Record<string, unknown>): SavedTurn {
    const id = String(row.turn_id)
    // The prompt lives at position -1. Fetch it with the response in one ordered read per turn.
    const rows = this.transcriptRows.all(id, -1, id)
    const prompt = rows[0]?.position === -1 ? String(rows.shift()!.body) : ""
    const parts = this.decodeParts(rows)
    return { ...(typeof row.model === "string" && { modelId: row.model }), ...(typeof row.effort === "string" && { reasoningEffort: row.effort }), ...json<Omit<SavedTurn, "prompt" | "parts">>(row.data), prompt, parts }
  }

  private parts(id: string): TranscriptPart[] {
    return this.decodeParts(this.transcriptRows.all(id, 0, id))
  }

  private decodeParts(rows: Record<string, unknown>[]): TranscriptPart[] {
    return rows.map(row => row.data !== null ? json<TranscriptPart>(row.data) : {
      type: "text", text: String(row.body), ...(row.phase ? { phase: String(row.phase) as "reasoning" | "commentary" } : {}),
    })
  }

  private writeTurn(threadId: string, turn: SavedTurn, ordinal: number, runId: string | null,
    nextParts: EncodedPart[] = [], savedParts?: EncodedPart[]) {
    const { prompt, parts, ...metadata } = turn
    const encoded = JSON.stringify(metadata)
    const old = this.statement("SELECT thread_id,run_id,data,ordinal FROM orchestration_turns WHERE turn_id=?").get(turn.id)
    if (old && (old.thread_id !== threadId || old.run_id !== runId)) throw new Error("Turn identity belongs to another conversation record")
    if (runId && turn.implementationPlanId && old?.data !== encoded && (!old || json<SavedTurn>(old.data).implementationPlanId !== turn.implementationPlanId)) {
      this.statement("UPDATE threads SET data=json_set(data,'$.agentMode','agent','$.mode','build') WHERE id=? AND selected_model_id=? AND coalesce(json_extract(data,'$.agentMode'),'plan')='plan'")
        .run(threadId, turn.modelId ?? null)
    }
    const oldParts = savedParts ?? (old ? this.parts(turn.id).map(part => encodePart(part)) : [])
    const oldPrompt = this.statement("SELECT body FROM orchestration_messages WHERE turn_id=? AND position=-1").get(turn.id)?.body
    if (!old || old.data !== encoded || old.ordinal !== ordinal) this.statement(`INSERT INTO orchestration_turns VALUES (?,?,?,?,?)
      ON CONFLICT(turn_id) DO UPDATE SET ordinal=excluded.ordinal,data=excluded.data`).run(turn.id, threadId, runId, ordinal, encoded)
    if (oldPrompt !== prompt) this.statement(`INSERT INTO orchestration_messages VALUES (?,-1,'user',?,NULL)
      ON CONFLICT(turn_id,position) DO UPDATE SET body=excluded.body`).run(turn.id, prompt)
    const changes = []
    for (let index = 0; index < Math.max(parts.length, oldParts.length); index++) {
      const part = parts[index], previous = oldParts[index]
      const next = part && encodePart(part, previous)
      if (next) nextParts.push(next)
      if (next?.json === previous?.json) continue
      if (previous?.type === "text" && part?.type !== "text") this.statement("DELETE FROM orchestration_messages WHERE turn_id=? AND position=?").run(turn.id, index)
      if (previous?.type === "tool" && part?.type !== "tool") this.statement("DELETE FROM orchestration_activity WHERE turn_id=? AND position=?").run(turn.id, index)
      if (part?.type === "text") this.statement(`INSERT INTO orchestration_messages VALUES (?,?,'assistant',?,?)
        ON CONFLICT(turn_id,position) DO UPDATE SET body=excluded.body,phase=excluded.phase`).run(turn.id, index, part.text, part.phase ?? null)
      if (part?.type === "tool") this.statement(`INSERT INTO orchestration_activity VALUES (?,?,?,?,?)
        ON CONFLICT(turn_id,position) DO UPDATE SET kind=excluded.kind,status=excluded.status,data=excluded.data`)
        .run(turn.id, index, part.activity ?? part.name, part.status, next.json)
      const suffix = part?.type === "text" && previous?.type === "text" && part.phase === previous.phase && part.text.startsWith(previous.text ?? "")
        ? part.text.slice((previous.text ?? "").length) : undefined
      changes.push(suffix !== undefined ? { position: index, append: suffix } : { position: index, part: part ?? null })
    }
    if (!old || changes.length || old.data !== encoded || old.ordinal !== ordinal || oldPrompt !== prompt) return {
      turnId: turn.id, ordinal, metadata: old?.data === encoded ? undefined : metadata, prompt: oldPrompt === prompt ? undefined : prompt, parts: changes,
    }
  }

  syncRequests(run: StoredRun, pending: Approval[]) {
    const previous = this.statement("SELECT id,data FROM orchestration_requests WHERE run_id=? AND status='pending'").all(run.id)
    const ids = new Set(pending.map(approval => approval.id))
    const existing = new Set(previous.map(row => String(row.id)))
    for (const approval of pending) if (!existing.has(approval.id)) this.request(approval)
    for (const row of previous) if (!ids.has(String(row.id))) this.request(json<Approval>(row.data), "closed")
  }

  lastRequest(runId: string, method: string, status: "closed" | "answered") {
    const latest = this.statement(`SELECT status,data FROM orchestration_requests WHERE run_id=? AND json_extract(data,'$.method')=?
      ORDER BY rowid DESC LIMIT 1`).get(runId, method)
    return latest?.status === status ? json<Approval & { decision?: string }>(latest.data) : undefined
  }

  recordDecision(run: StoredRun, id: string, decision: string) {
    const changed = this.statement("UPDATE orchestration_requests SET status='answered',data=json_set(data,'$.decision',?) WHERE id=? AND run_id=? AND status<>'answered'")
      .run(decision, id, run.id)
    if (changed.changes) this.append(run.threadId, run.id, "request.answered", { id, decision })
  }

  request(approval: Approval, status = "pending") {
    const changed = this.statement("INSERT INTO orchestration_requests VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status WHERE orchestration_requests.status<>'answered'")
      .run(approval.id, approval.threadId, approval.runId, status, JSON.stringify(approval))
    if (changed.changes) this.append(approval.threadId, approval.runId, "request." + status, status === "pending" ? approval : { id: approval.id })
  }

  child(id: string, parentRunId: string, threadId: string, kind: string, status: string, data: object) {
    const encoded = JSON.stringify(data)
    const result = this.statement(`INSERT INTO orchestration_children VALUES (?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET status=excluded.status,data=excluded.data WHERE status<>excluded.status OR data<>excluded.data`)
      .run(id, parentRunId, threadId, kind, status, encoded)
    if (result.changes) this.append(threadId, parentRunId, "child.projected", { id, kind, status, data })
  }
}
