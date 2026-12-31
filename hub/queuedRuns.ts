import { realpathSync } from "node:fs"
import type { QueuedRun, QueuedRunAction, QueuedTurnSettings, RunRequest } from "../src/shared/runtime.ts"
import { activeRun, sameAgentSettings } from "../src/shared/runtime.ts"
import { modelCommandCalls } from "../src/shared/heliosCommands.ts"
import type { StoredRun } from "./orchestrationStore.ts"
import type { Store } from "./store.ts"
import type { ChatAttachment } from "../src/shared/chatAttachments.ts"

type QueueTarget = { request: RunRequest; checkout: string; originRunId?: string; originalPrompt?: string }
export type Queued = QueuedRun & QueueTarget & { afterRunId: string; transfer?: import("./queueTransfers.ts").Transfer }

function readQueueTarget(value: unknown): QueueTarget {
  const target = JSON.parse(String(value)) as QueueTarget
  // Older queue entries copied the source turn's continuation marker.
  delete target.request.resumeOf
  return target
}

function canSteerInto(row: Queued, run?: StoredRun) {
  return run?.state === "running" && !run.stopRequested && !run.assignmentId &&
    row.state !== "held" && !row.prompt.trimStart().startsWith("/") && !modelCommandCalls(row.prompt) && row.threadId === run.threadId &&
    row.request.participantId === run.participantId &&
    sameAgentSettings(row.request, { ...run.request, agentMode: !row.request.agentMode && !run.request.agentMode && !run.turn.implementationPlanId
      ? undefined : run.agentMode ?? run.request.agentMode }) &&
    row.request.computerId === (run.hostId ?? "local") &&
    (row.originRunId === run.id || row.checkout === (run.executionDirectory ?? run.request.directory))
}

export class AdmissionBusyError extends Error {}
/** Other work on the checkout has an unverified outcome. User turns report it; queued follow-ups and delegations wait for its reconciliation. */
export class UncertainWorkError extends Error {}

const unconfirmedReason = "Waiting to confirm how the previous turn ended."

/** An uncertain run may still prove successful, so its follow-ups wait for the confirmed outcome. */
function needsHold(run: StoredRun | undefined) {
  return !run || run.stopRequested || (!activeRun(run.state) && run.state !== "completed")
}

export class QueuedRuns {
  /** Called after the queue changes, so clients see it without asking. */
  onChange: () => void = () => {}
  private store: Store
  route?: (row: Queued, rows: Queued[]) => boolean
  describe?: (row: Queued, connected: Map<string, boolean>) => Partial<QueuedRun>
  private responseRoots: (threadId: string) => Map<string, string>
  constructor(store: Store, responseRoots: (threadId: string) => Map<string, string>) {
    this.store = store
    store.db.exec("CREATE TABLE IF NOT EXISTS queue_transfers(id TEXT PRIMARY KEY,token TEXT UNIQUE NOT NULL,host TEXT NOT NULL,phase TEXT NOT NULL)")
    this.responseRoots = responseRoots
  }

  private responseRunIds(threadId: string, runId: string) {
    const roots = this.responseRoots(threadId)
    const origin = roots.get(runId) ?? runId
    return [...roots].filter(([, root]) => root === origin).map(([id]) => id)
  }

  rows(transferHost?: string): Queued[] {
    const filter = transferHost === undefined ? "" : "AND t.host=? AND t.phase<>'mac'"
    return this.store.db.prepare(`SELECT q.*,t.token,t.host,t.phase FROM orchestration_queue q LEFT JOIN queue_transfers t ON t.id=q.id
      WHERE state IN ('waiting','ready','held') ${filter} ORDER BY sequence`).all(...(transferHost === undefined ? [] : [transferHost])).map(row => {
      const target = readQueueTarget(row.request)
      const transfer = row.token ? { token: String(row.token), host: String(row.host), phase: row.phase } as Queued["transfer"] : undefined
      return { ...target, transfer, id: String(row.id), threadId: String(row.thread_id), afterRunId: String(row.after_run_id), prompt: target.request.prompt,
        state: row.state as Queued["state"], reason: row.reason ? String(row.reason) : undefined }
    })
  }

  /** Whether the thread has a waiting, ready or held follow-up, without parsing every queued request. */
  hasThread(threadId: string): boolean {
    return !!this.store.db.prepare("SELECT 1 FROM orchestration_queue WHERE thread_id=? AND state IN ('waiting','ready','held') LIMIT 1").get(threadId)
  }

  /** Whether the scheduler has a follow-up to move along. A held one waits for the user, unless its device still has it. */
  pending(): boolean {
    return !!this.store.db.prepare(`SELECT 1 FROM orchestration_queue q LEFT JOIN queue_transfers t ON t.id=q.id
      WHERE q.state IN ('waiting','ready') OR (q.state='held' AND t.phase<>'mac') LIMIT 1`).get()
  }

  view(runs?: Iterable<StoredRun>): QueuedRun[] {
    const rows = this.rows()
    const active = new Map<string, StoredRun>()
    if (rows.length && runs) for (const run of runs) {
      if (run.state === "running" && !run.assignmentId) active.set(run.threadId, run)
    }
    const connected = new Map<string, boolean>()
    return rows.map(row => {
      const { id, threadId, prompt, state, reason } = row
      const run = active.get(threadId)
      return { id, threadId, prompt, attachments: row.request.attachments, state, reason, ...this.describe?.(row, connected), steerRunId: canSteerInto(row, run) ? run?.id : undefined }
    })
  }

  add(id: string, prompt: string, previous: StoredRun, selection?: { settings: QueuedTurnSettings; checkout: string }, attachments?: ChatAttachment[]) {
    const { id: _id, prompt: _prompt, operation: _operation, delegated: _delegated, freshSession: _freshSession, resumeOf: _resumeOf, mentionedChatIds: _mentions, ...target } = previous.request
    const request: RunRequest = { ...target, replacesTurnId: undefined, attachments: attachments?.length ? attachments : undefined, id, prompt, participantId: previous.participantId, computerId: previous.hostId ?? "local" }
    const previousCheckout = previous.executionDirectory ?? realpathSync(previous.request.directory)
    const checkout = selection?.checkout ?? previousCheckout
    if (selection) {
      Object.assign(request, selection.settings)
      if (request.modelId.split("/")[0] !== previous.accountId || request.computerId !== (previous.hostId ?? "local") ||
          checkout !== previousCheckout) request.participantId = undefined
    }
    const encode = () => JSON.stringify({ request, checkout, originRunId: previous.id })
    const db = this.store.db
    this.store.transaction(() => {
      const existing = db.prepare("SELECT request FROM orchestration_queue WHERE id=?").get(id)
      if (existing) {
        const { originalPrompt, ...saved } = readQueueTarget(existing.request)
        if (originalPrompt !== undefined) saved.request.prompt = originalPrompt
        if (!selection && previous.turn.implementationPlanId) request.agentMode = saved.request.agentMode
        if (JSON.stringify(saved) !== encode()) throw new Error("Queued follow-up identity reused")
      } else {
        if (db.prepare("SELECT 1 FROM runs WHERE id=?").get(id)) throw new Error("Run identity already exists")
        const count = db.prepare("SELECT count(*) AS count FROM orchestration_queue WHERE thread_id=? AND state IN ('waiting','ready','held')").get(previous.threadId)
        if (Number(count?.count) >= 10) throw new Error("This chat already has ten queued follow-ups")
        const last = db.prepare("SELECT id,state FROM orchestration_queue WHERE thread_id=? AND state IN ('waiting','ready','held') ORDER BY sequence DESC LIMIT 1").get(previous.threadId)
        // A delegated continuation may already have started since the composer last refreshed.
        const after = String(last?.id ?? this.responseRunIds(previous.threadId, previous.id).at(-1) ?? previous.id)
        const held = needsHold(previous) || last?.state === "held"
        if (!selection && previous.turn.implementationPlanId) request.agentMode = previous.agentMode
        db.prepare("INSERT INTO orchestration_queue(id,thread_id,after_run_id,request,state,reason) VALUES (?,?,?,?,?,?)")
          .run(id, previous.threadId, after, encode(), held ? "held" : "waiting", held ? "Previous work is on hold." : null)
        this.store.orchestration.append(previous.threadId, previous.id, "queue.added", { request, checkout, after })
      }
    })
    this.onChange()
  }

  private set(row: Queued, state: string, reason?: string) {
    const db = this.store.db
    db.prepare("UPDATE orchestration_queue SET state=?,reason=? WHERE id=?").run(state, reason ?? null, row.id)
    this.store.orchestration.append(row.threadId, row.afterRunId, "queue." + state, { id: row.id, reason })
    this.onChange()
  }

  /** Keeps an unsent follow-up in line, saving only a changed state or reason. */
  private wait(row: Queued, state: "waiting" | "ready", reason?: string) {
    if (row.state !== state || row.reason !== reason) this.transaction(() => this.set(row, state, reason))
  }

  private remove(row: Queued, state: "discarded" | "steered") {
    this.set(row, state)
    this.store.db.prepare("UPDATE orchestration_queue SET after_run_id=? WHERE after_run_id=? AND thread_id=? AND state IN ('waiting','ready','held')")
      .run(row.afterRunId, row.id, row.threadId)
  }

  prepareSteer(id: string, run?: StoredRun) {
    const row = this.rows().find(row => row.id === id)
    if (!row && run?.turn.steers?.some(steer => steer.id === id)) return
    if (!row || (row.transfer && row.transfer.phase !== "mac") || !canSteerInto(row, run)) throw new Error("This queued message can no longer steer that turn.")
    return { prompt: row.prompt, attachments: row.request.attachments, consume: () => this.remove(row, "steered") }
  }

  change(input: Exclude<QueuedRunAction, { action: "steer" }>) {
    const { id, action } = input
    this.transaction(() => {
      const row = this.rows().find(row => row.id === id)
      if (!row) throw new Error("This follow-up is no longer queued")
      if (row.transfer && row.transfer.phase !== "mac") throw new Error("Wait for this message to return from its device.")
      if (action === "resume") {
        if (row.state !== "held") throw new Error("Only a held follow-up can be resumed")
        this.set(row, "ready")
      } else if (action === "edit") {
        const target: QueueTarget = { request: { ...row.request, prompt: input.prompt.trim() },
          checkout: row.checkout, originRunId: row.originRunId, originalPrompt: row.originalPrompt ?? row.prompt }
        this.store.db.prepare("UPDATE orchestration_queue SET request=? WHERE id=?").run(JSON.stringify(target), id)
        this.store.orchestration.append(row.threadId, row.afterRunId, "queue.edited", { id })
        this.onChange()
      } else this.remove(row, "discarded")
    })
  }

  hold(threadId: string, reason: string) {
    const pending = this.rows().filter(row => row.threadId === threadId && row.state !== "held")
    if (pending.length) this.transaction(() => { for (const row of pending) this.set(row, "held", reason) })
  }

  dispatched(run: StoredRun) {
    // Called inside the run-admission transaction, before native work can start.
    if (run.turn.continuationOf && !run.request.resumeOf) {
      // The continuation completes the pending request. Keep queued successors behind its actual outcome.
      this.store.db.prepare(`UPDATE orchestration_queue SET after_run_id=?,state='waiting'
        WHERE thread_id=? AND state IN ('waiting','ready') AND after_run_id IN (SELECT value FROM json_each(?))`)
        .run(run.id, run.threadId, JSON.stringify(this.responseRunIds(run.threadId, run.turn.continuationOf)))
      this.onChange()
    }
    const row = this.rows().find(row => row.id === run.id)
    if (!row) return
    if (row.transfer && row.transfer.phase !== "mac" && (!run.dispatched || run.runtimeHostId !== row.transfer.host)) throw new Error("This message belongs to its device")
    if (JSON.stringify(row.request) !== JSON.stringify(run.request)) throw new Error("Run identity belongs to a queued follow-up")
    this.set(row, "dispatched")
  }

  tick(runs: Map<string, StoredRun>, start: (queued: Queued) => void) {
    const rows = this.rows()
    for (const row of rows) {
      if (this.route?.(row, rows) || row.state === "held") continue
      const previous = runs.get(row.afterRunId)
      if (row.state === "waiting" && !previous && rows.some(item => item.id === row.afterRunId)) {
        this.wait(row, row.state)
        continue
      }
      const origin = row.originRunId ? runs.get(row.originRunId) : previous
      const uncertain = previous?.state === "uncertain" || origin?.state === "uncertain"
      if ((row.state === "waiting" || uncertain) && (needsHold(previous) || needsHold(origin))) {
        this.transaction(() => this.set(row, "held", "The previous turn did not complete."))
        continue
      }
      if (uncertain) {
        // Even a resumed follow-up goes back to waiting, so it is held if the run turns out to have failed.
        this.wait(row, "waiting", unconfirmedReason)
        continue
      }
      const active = [...runs.values()].filter(run => run.threadId === row.threadId && activeRun(run.state))
      if (active.length) {
        this.wait(row, row.state, active.some(run => run.state === "uncertain") ? unconfirmedReason : undefined)
        continue
      }
      try { start(row) }
      catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        if (error instanceof AdmissionBusyError || error instanceof UncertainWorkError) this.wait(row, row.state, reason)
        else this.transaction(() => this.set(row, "held", reason))
      }
    }
  }

  private transaction(action: () => void) {
    this.store.transaction(action)
  }
}
