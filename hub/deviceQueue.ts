import { createHash } from "node:crypto"
import { realpathSync } from "node:fs"
import { importChatAttachments } from "./chatAttachments.ts"
import type { Runtime } from "./runtime.ts"
import type { Store } from "./store.ts"
import type { Queued } from "./queuedRuns.ts"
import type { RunRequest } from "../src/shared/runtime.ts"

export type Receipt = { id: string; token: string }
export type Offer = Receipt & { origin: string; after: string; checkout: string; request: RunRequest; attachmentData?: string[] }
export const resultsNeeded = "Waiting on Mac · delegated results"

function validate({ id, token }: Receipt) {
  if (![id, token].every(value => typeof value === "string" && /^[\w-]{1,120}$/.test(value))) throw new Error("Invalid queue receipt")
}

/** The device commits the message and its receipt together. A returned receipt fences even a delayed first offer. */
export class DeviceQueue {
  private store: Store
  private runtime: Runtime

  constructor(store: Store, runtime: Runtime) {
    this.store = store
    this.runtime = runtime
    store.db.exec(`CREATE TABLE IF NOT EXISTS device_queue_receipts(token TEXT PRIMARY KEY,id TEXT NOT NULL,returned INTEGER NOT NULL,digest TEXT);
      CREATE UNIQUE INDEX IF NOT EXISTS device_queue_owner ON device_queue_receipts(id) WHERE returned=0;
      CREATE TABLE IF NOT EXISTS device_queue_barriers(run_id TEXT PRIMARY KEY)`)
  }

  owns(id: string) {
    return !!this.store.db.prepare("SELECT 1 FROM device_queue_receipts WHERE id=? AND returned=0").get(id)
  }

  receive(input: Offer) {
    validate(input)
    const { token, id, origin, after, checkout, request } = input
    const db = this.store.db
    const digest = createHash("sha256").update(JSON.stringify(input)).digest("hex")
    const old = db.prepare("SELECT id,returned,digest FROM device_queue_receipts WHERE token=?").get(token)
    if (old) {
      if (old.id !== id || old.returned || old.digest !== digest) throw new Error("This queue receipt is no longer available")
      return { token }
    }
    const run = this.runtime.recordedRun(origin)
    if (!run || !run.participantId || run.assignmentId || run.runtimeHostId || request.id !== id ||
      request.participantId !== run.participantId || request.modelId.split("/")[0] !== run.accountId ||
      checkout !== (run.executionDirectory ?? run.request.directory) || request.computerId !== "local" ||
      request.operation || request.resumeOf || request.replacesTurnId || request.freshSession ||
      this.runtime.recordedRun(id) || db.prepare("SELECT 1 FROM device_rejected WHERE id=?").get(id)) {
      throw new Error("The device queue route changed")
    }
    const prior = this.runtime.recordedRun(after)
    const samePredecessor = prior
      ? prior.threadId === run.threadId && prior.accountId === run.accountId && (prior.executionDirectory ?? prior.request.directory) === checkout
      : db.prepare("SELECT 1 FROM orchestration_queue WHERE id=? AND thread_id=? AND state IN ('waiting','held')").get(after, run.threadId)
    if (!samePredecessor) {
      throw new Error("Missing queued predecessor")
    }
    importChatAttachments(this.store, request.attachments, input.attachmentData)
    const local = { ...request, threadId: run.threadId, directory: run.request.directory, projectFolder: undefined }
    this.store.transaction(() => {
      db.prepare("INSERT INTO device_queue_receipts VALUES (?,?,0,?)").run(token, id, digest)
      db.prepare("INSERT INTO orchestration_queue(id,thread_id,after_run_id,request,state) VALUES (?,?,?,?,'waiting')")
        .run(id, run.threadId, after, JSON.stringify({ request: local, checkout, originRunId: origin }))
      this.store.orchestration.append(run.threadId, origin, "queue.received", { id, token })
    })
    this.runtime.touch()
    return { token }
  }

  withdraw(receipts: Receipt[]) {
    if (!Array.isArray(receipts) || !receipts.length || receipts.length > 10) throw new Error("Invalid queue withdrawal")
    const db = this.store.db
    this.store.transaction(() => {
      for (const receipt of receipts) {
        validate(receipt)
        const { token, id } = receipt
        const old = db.prepare("SELECT id,returned FROM device_queue_receipts WHERE token=?").get(token)
        if (old?.returned && old.id === id) continue
        if (this.runtime.recordedRun(id) || (old ? old.id !== id : this.owns(id))) throw new Error("This follow-up already started on the device.")
        if (old) {
          const removed = db.prepare("DELETE FROM orchestration_queue WHERE id=? AND state IN ('waiting','held','ready')").run(id)
          if (!removed.changes) throw new Error("The device no longer has the queued message.")
        }
        db.prepare("INSERT OR REPLACE INTO device_queue_receipts VALUES (?,?,1,NULL)").run(token, id)
      }
    })
    this.runtime.touch()
    return { tokens: receipts.map(item => item.token) }
  }

  // Record this before relaying delegation. A child can be launched after a follow-up was already handed over.
  waitForResults(runId: string) {
    this.store.db.prepare("INSERT OR IGNORE INTO device_queue_barriers VALUES (?)").run(runId)
  }

  start(row: Queued) {
    const origin = this.runtime.recordedRun(row.originRunId!)
    if (!origin || origin.threadId !== row.threadId) throw new Error("Missing device queue origin")
    const roots = origin.workspaceRoots ?? [row.checkout]
    if (roots.some(root => realpathSync(root) !== root)) throw new Error("The device workspace moved")
    this.runtime.start(row.request, {
      deviceChat: { rootId: origin.sideChatRootId ?? origin.threadId, sideChat: !!origin.sideChat, directory: row.checkout,
        workspaceRoots: roots, projectScope: origin.projectScope, projectHostId: origin.projectHostId },
      parentRunId: origin.parentRunId,
    })
  }

  needsResults(row: Queued) {
    return !!this.store.db.prepare("SELECT 1 FROM device_queue_barriers WHERE run_id IN (?,?)").get(row.originRunId!, row.afterRunId)
  }
}
