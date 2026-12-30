import { randomUUID } from "node:crypto"
import { accountDevice } from "../src/shared/devices.ts"
import { modelCommandCalls } from "../src/shared/heliosCommands.ts"
import { qualifiedProjectMentions } from "../src/shared/projectReference.ts"
import { mentionedChatIds } from "../src/shared/chatMentions.ts"
import { mentionedScratchpadIds } from "../src/shared/scratchpadMentions.ts"
import type { HubRunView, HubRuntimeView, QueuedRun } from "../src/shared/runtime.ts"
import { readChatAttachment } from "./chatAttachments.ts"
import { DeviceRequestRejected, type Devices } from "./devices.ts"
import { resultsNeeded, type Offer } from "./deviceQueue.ts"
import type { Queued, QueuedRuns } from "./queuedRuns.ts"
import type { Runtime } from "./runtime.ts"
import type { Store } from "./store.ts"
import type { StoredRun } from "./orchestrationStore.ts"

export type Transfer = { token: string; host: string; phase: "sending" | "owned" | "returning" | "mac" }

function dependency(row: Queued) {
  if (modelCommandCalls(row.prompt)) return resultsNeeded
  if (mentionedChatIds(row.prompt).length || mentionedScratchpadIds(row.prompt).length ||
    /(?:^|\s)(?:@(?:app|model|device):|\$[\w-])/.test(row.prompt) ||
    qualifiedProjectMentions(row.prompt).some(item => item.target.hostId !== row.request.computerId)) {
    return "Waiting on Mac · shared project context"
  }
}

/** A shadow stays in the coordinator's queue until the device run arrives or the device returns the receipt. */
export class QueueTransfers {
  private store: Store
  private devices: Devices
  private runtime: Runtime
  private queue: QueuedRuns
  private offline = new Set<string>()
  private sending = new Set<string>()
  private withdrawing = new Set<string>()
  private retryAt = new Map<string, number>()

  constructor(store: Store, devices: Devices, runtime: Runtime, queue: QueuedRuns) {
    this.store = store
    this.devices = devices
    this.runtime = runtime
    this.queue = queue
    for (const host of this.hosts()) this.offline.add(host)
    const busy = store.threadBusy
    store.threadBusy = id => busy(id) || this.reserved(id)
  }

  reserved(threadId: string) {
    return !!this.store.db.prepare(`SELECT 1 FROM orchestration_queue q JOIN queue_transfers t ON t.id=q.id
      WHERE q.thread_id=? AND q.state IN ('waiting','held','ready') AND t.phase<>'mac' LIMIT 1`).get(threadId)
  }

  private pending() { return this.queue.rows().filter(row => row.transfer && row.transfer.phase !== "mac") }
  private activeHosts?: Set<string>
  queueChanged() { this.activeHosts = undefined }
  private transferHosts() {
    return this.activeHosts ??= new Set(this.store.db.prepare(`SELECT DISTINCT t.host FROM queue_transfers t
      JOIN orchestration_queue q ON q.id=t.id WHERE q.state IN ('waiting','ready','held') AND t.phase<>'mac'`).all().map(row => String(row.host)))
  }
  hosts() { return new Set(this.transferHosts()) }

  unavailable(host: string) {
    if (this.offline.has(host)) return
    this.offline.add(host)
    this.runtime.touch()
  }

  private label(row: Queued) {
    if (row.id.startsWith("pr-watch-")) return "Waiting on Mac · PR watch"
    const origin = row.originRunId && this.runtime.recordedRun(row.originRunId)
    if (origin && origin.runtimeHostId && origin.runtimeHostId !== row.request.computerId) return "Waiting on Mac · another computer"
    if (origin && row.request.computerId !== "local" && (origin.accountId !== row.request.modelId.split("/")[0] ||
        origin.executionDirectory !== row.checkout)) return "Waiting on Mac · account or checkout change"
    if (!row.request.computerId || row.request.computerId === "local") return
    if (this.runtime.delegationBarrier(row.threadId, row.afterRunId)) return resultsNeeded
    return dependency(row)
  }

  describe(row: Queued, connected: Map<string, boolean>): Partial<QueuedRun> {
    const transfer = row.transfer
    if (!transfer || transfer.phase === "mac") {
      const reason = this.label(row)
      return reason ? { reason } : {}
    }
    if (!connected.has(transfer.host)) connected.set(transfer.host, !this.offline.has(transfer.host) && this.devices.findConnection(transfer.host)?.status === "connected")
    if (!connected.get(transfer.host)) return { unavailable: true, reason: "Device unreachable" }
    if (this.runtime.delegationBarrier(row.threadId, row.afterRunId)) return { reason: resultsNeeded }
    if (transfer.phase === "returning") return { reason: "Confirming return from device" }
    if (transfer.phase === "sending") return { reason: "Confirming device handover" }
    return { reason: row.reason ?? "Queued on device" }
  }

  // Called at enqueue and by the existing queue timer. Once recorded, even a failed HTTP call excludes local dispatch.
  route(row: Queued, rows: Queued[]) {
    if (row.transfer?.phase === "mac") return false
    const origin = row.originRunId && this.runtime.recordedRun(row.originRunId)
    if (!row.transfer) {
      if (!origin || !origin.runtimeHostId || !origin.dispatched || !origin.deviceSequence || origin.stopRequested ||
          row.state !== "waiting" || row.request.computerId !== origin.runtimeHostId || origin.accountId !== row.request.modelId.split("/")[0] ||
          row.request.participantId !== origin.participantId || row.checkout !== origin.executionDirectory ||
          this.withdrawing.has(row.threadId) || this.label(row)) return false
      const previous = rows.find(other => other.id === row.afterRunId)
      const prior = this.runtime.recordedRun(row.afterRunId)
      if (previous ? previous.transfer?.phase !== "owned" || previous.transfer.host !== origin.runtimeHostId ||
          previous.checkout !== row.checkout || previous.request.participantId !== row.request.participantId :
          !this.sameRoute(origin, prior) || (prior?.state !== "running" && prior?.state !== "starting")) return false
      const device = this.devices.findConnection(origin.runtimeHostId)
      if (!device?.deviceQueue || device.status !== "connected" || this.offline.has(device.hostId)) return false
      const token = randomUUID()
      this.store.transaction(() => {
        this.store.db.prepare("INSERT INTO queue_transfers VALUES (?,?,?,'sending')").run(row.id, token, device.hostId)
        this.store.orchestration.append(row.threadId, origin.id, "queue.offered", { id: row.id, token, host: device.hostId })
      })
      this.queueChanged()
      row.transfer = { token, host: device.hostId, phase: "sending" }
      this.runtime.touch()
    }
    const { token, host, phase } = row.transfer
    if (this.offline.has(host) || this.withdrawing.has(row.threadId) || Date.now() < (this.retryAt.get(token) ?? 0)) return true
    if (phase === "returning" || row.reason === "Stop was requested." || row.reason === resultsNeeded || this.runtime.delegationBarrier(row.threadId, row.afterRunId)) {
      void this.takeBack(row.id, true).catch(() => this.retryAt.set(token, Date.now() + 5000))
    } else if (phase === "sending" && !this.sending.has(token)) {
      this.sending.add(token)
      void this.send(row, token, host).catch(async error => {
        if (!(error instanceof DeviceRequestRejected)) throw error
        // An authenticated refusal still needs a withdrawal receipt before local dispatch.
        await this.takeBack(row.id, true, { token, reason: error.message })
      }).catch(() => this.retryAt.set(token, Date.now() + 5000))
        .finally(() => this.sending.delete(token))
    }
    return true
  }

  private sameRoute(origin: StoredRun, prior?: StoredRun) {
    return prior && prior.participantId === origin.participantId && prior.runtimeHostId === origin.runtimeHostId &&
      prior.accountId === origin.accountId && prior.executionDirectory === origin.executionDirectory
  }

  private async send(row: Queued, token: string, host: string) {
    const { request } = row
    const account = accountDevice(request.modelId.split("/")[0])!
    const input: Offer = { token, id: row.id, origin: row.originRunId!, checkout: row.checkout, after: row.afterRunId,
      request: { ...request, computerId: "local", projectFolder: undefined, modelId: account.accountId + request.modelId.slice(request.modelId.indexOf("/")) },
      attachmentData: request.attachments?.map(file => readChatAttachment(this.store, file).toString("base64")) }
    const reply = await this.devices.call<{ token: string }>(host, "/device/queue", input)
    if (reply.token !== token) throw new Error("Device did not confirm the queue receipt")
    this.store.db.prepare("UPDATE queue_transfers SET phase='owned' WHERE token=? AND phase='sending'").run(token)
    this.retryAt.delete(token)
    this.runtime.touch()
  }

  async takeBack(id: string, recovering = false, refusal?: { token: string; reason: string }) {
    const rows = this.pending()
    const index = rows.findIndex(row => row.id === id)
    if (index < 0) return
    const { threadId, transfer } = rows[index]
    if (refusal && transfer!.token !== refusal.token) return
    const host = transfer!.host
    if (this.offline.has(host) || this.devices.connection(host).status !== "connected") throw new Error("Reconnect the device to change its queued message.")
    if (this.withdrawing.has(threadId)) throw new Error("Wait for the queued messages to return.")
    // Take the dependent tail back atomically so it cannot pass a withdrawn predecessor.
    const receipts = rows.slice(index).filter(row => row.threadId === threadId).map(row => ({ id: row.id, token: row.transfer!.token }))
    this.withdrawing.add(threadId)
    try {
      this.store.db.prepare("UPDATE queue_transfers SET phase='returning' WHERE token=?").run(transfer!.token)
      const result = await this.devices.call<{ tokens: string[] }>(host, "/device/queue/withdraw", { receipts })
      if (!receipts.every(({ token }) => result.tokens.includes(token))) throw new Error("The device did not confirm withdrawal.")
      this.store.transaction(() => {
        for (const receipt of receipts) {
          if (receipt.id === id || recovering) this.store.db.prepare("UPDATE queue_transfers SET phase='mac' WHERE token=?").run(receipt.token)
          else this.store.db.prepare("DELETE FROM queue_transfers WHERE token=?").run(receipt.token)
          this.store.orchestration.append(threadId, null, "queue.returned", receipt)
        }
        if (recovering && rows[index].reason !== resultsNeeded && !this.runtime.delegationBarrier(threadId, rows[index].afterRunId)) {
          this.store.db.prepare("UPDATE orchestration_queue SET state='held',reason=? WHERE id=?").run(refusal?.reason ?? "Confirm the returned message before sending.", id)
        }
      })
      this.queueChanged()
      this.retryAt.delete(transfer!.token)
      this.runtime.touch()
    } finally { this.withdrawing.delete(threadId) }
  }

  // Only adopt runs corresponding to a saved transfer on this computer. Never call start on the coordinator.
  accept(host: string, update: HubRuntimeView) {
    if (this.offline.delete(host)) this.runtime.touch()
    const incoming = new Map<string, StoredRun>()
    if (!this.transferHosts().has(host)) return incoming
    for (const row of this.queue.rows(host)) {
      const remote = update.queued?.find(item => item.id === row.id)
      if (remote && remote.prompt === row.prompt && (remote.state !== row.state || remote.reason !== row.reason) && row.state !== "held") {
        this.store.db.prepare("UPDATE orchestration_queue SET state=?,reason=? WHERE id=?").run(remote.state, remote.reason ?? null, row.id)
        this.runtime.touch()
      }
      const run = update.runs.find(run => run.id === row.id)
      if (run) {
        this.retryAt.delete(row.transfer!.token)
        incoming.set(row.id, this.adopt(row, host, run))
      }
    }
    return incoming
  }

  private adopt(row: Queued, host: string, run: HubRunView): StoredRun {
    const origin = this.runtime.recordedRun(row.originRunId!)!
    if (run.turn.id !== row.id || run.participantId !== origin.participantId || run.accountId !== accountDevice(origin.accountId)?.accountId ||
      (run.executionDirectory ?? run.projectDirectory) !== row.checkout || run.turn.prompt !== row.prompt) throw new Error("Unexpected device queue result")
    return { id: row.id, threadId: row.threadId, hostId: host, runtimeHostId: host, executionDirectory: row.checkout,
      accountId: origin.accountId, participantId: origin.participantId, participantName: origin.participantName,
      workspaceRoots: origin.workspaceRoots, projectScope: origin.projectScope, parentRunId: origin.parentRunId, sideChat: origin.sideChat, sideChatRootId: origin.sideChatRootId,
      request: row.request, turn: { ...run.turn, modelId: row.request.modelId, attachments: row.request.attachments },
      dispatched: true, items: [], sequence: 0, state: run.state }
  }
}
