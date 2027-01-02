import { basename } from "node:path"
import { delegatedPermissionLabel, delegationWait } from "../src/shared/delegation.ts"
import { PHONE_HEARTBEAT_MS, PHONE_PROTOCOL, type PhoneClientMessage, type PhoneCursor, type PhoneDelegation, type PhoneServerMessage } from "../src/shared/phone.ts"
import { activeRun } from "../src/shared/runtime.ts"
import { hubName, PhoneProjection, type PhoneContext } from "./phoneInbox.ts"
import { RunDeltas, wireRuntime } from "./runtimeWire.ts"
import type { WebSocketPeer } from "./webSocket.ts"

type Follow = { id: string; after: number; rest?: string; deltas: RunDeltas }
type Peer = { socket: WebSocketPeer; cursor?: PhoneCursor; follow?: Follow }

function send(peer: Peer, message: PhoneServerMessage) { peer.socket.send(JSON.stringify(message)) }

export class PhoneStream {
  readonly inbox: PhoneProjection
  private context: PhoneContext
  private peers = new Map<string, Peer>()
  private heartbeat?: NodeJS.Timeout
  private batch?: NodeJS.Timeout
  private desktopGone?: NodeJS.Timeout
  private warmingCatalog?: Promise<unknown>

  constructor(context: PhoneContext) {
    this.context = context
    this.inbox = new PhoneProjection(context)
  }

  attach(socket: WebSocketPeer, authenticate: (token: string) => string | undefined) {
    const peer: Peer = { socket }
    const deadline = setTimeout(() => socket.close(), 5000)
    let phone: string | undefined
    socket.onClose = () => {
      clearTimeout(deadline)
      if (phone && this.peers.get(phone) === peer) this.peers.delete(phone)
      if (!this.peers.size) { clearInterval(this.heartbeat); this.heartbeat = undefined }
    }
    socket.onMessage = text => {
      const message: PhoneClientMessage = JSON.parse(text)
      if (!phone) {
        if (message.type === "auth" && typeof message.token === "string") phone = authenticate(message.token)
        if (!phone) return socket.close()
        clearTimeout(deadline)
        this.remove(phone)
        this.peers.set(phone, peer)
        this.heartbeat ??= setInterval(() => {
          for (const peer of this.peers.values()) send(peer, { type: "heartbeat" })
          this.notify()
        }, PHONE_HEARTBEAT_MS)
        send(peer, { type: "hello", hubId: this.context.store.hubId, hubName, protocol: PHONE_PROTOCOL })
      } else if (message.type === "ping" && Number.isFinite(message.id)) send(peer, { type: "pong", id: message.id })
      else if (message.type === "inbox") this.updateInbox(peer, message.after, true)
      else if (message.type === "chat" && (message.chatId === null || typeof message.chatId === "string")) {
        peer.follow = message.chatId ? { id: message.chatId, after: 0, deltas: new RunDeltas() } : undefined
        if (peer.follow) this.updateChat(peer, peer.follow)
      } else socket.close()
    }
  }

  setDesktopOpen(open: boolean) {
    clearTimeout(this.desktopGone)
    if (this.inbox.computerActive === open) return
    // Keep phone alerts muted through brief desktop reconnects.
    if (!open) {
      this.desktopGone = setTimeout(() => {
        this.inbox.computerActive = false
        this.notify()
      }, 1000).unref()
      return
    }
    this.inbox.computerActive = true
    this.notify()
  }

  remove(phone: string) { this.peers.get(phone)?.socket.close() }
  close() {
    for (const peer of this.peers.values()) peer.socket.close()
    clearTimeout(this.batch)
    this.batch = undefined
    this.inbox.dirty = true
  }

  notify(streaming = false) {
    if (!streaming) this.inbox.dirty = true
    if (!this.peers.size || this.batch) return
    this.batch = setTimeout(() => {
      this.batch = undefined
      for (const peer of this.peers.values()) {
        try {
          if (peer.cursor) this.updateInbox(peer, peer.cursor)
          if (peer.follow) this.updateChat(peer, peer.follow)
        } catch { peer.socket.close() }
      }
    }, 150)
  }

  private updateInbox(peer: Peer, after?: PhoneCursor, initial = false) {
    if (!this.context.runtime.catalogModels.length && !this.warmingCatalog) {
      this.warmingCatalog = this.context.runtime.catalog()
        .catch(() => {})
        .finally(() => { this.warmingCatalog = undefined })
    }
    if (!initial && after?.sequence === this.inbox.read().cursor.sequence) return
    const message = this.inbox.since(after)
    peer.cursor = message.type === "inbox" ? message.inbox.cursor : message.cursor
    send(peer, message)
  }

  private updateChat(peer: Peer, follow: Follow) {
    const { runtime, delegations: delegationStore } = this.context
    const { id, deltas } = follow
    const family = this.inbox.family(id)
    const view = runtime.view(follow.after, id)
    const runs = family.has(id) ? view.runs.filter(run => !run.assignmentId) : []
    const approvals = view.approvals.filter(item => family.has(item.threadId))
    const own = this.inbox.delegated(id)
    const queued = [...own?.queued ?? [], ...view.queued?.filter(item => family.has(item.threadId)) ?? []]
    const asking = new Set(approvals.map(item => item.threadId))
    const modelById = new Map(runtime.catalogModels.map(item => [item.id, item]))
    const delegations: PhoneDelegation[] = family.has(id)
      ? delegationStore.list(id).filter(task => !task.compare).map(task => {
          const run = runtime.recordedRun(task.id)
          const parentRun = runtime.recordedRun(task.parentRunId)
          const modelId = run?.request.modelId ?? task.child.modelId
          const catalog = modelId ? modelById.get(modelId) : undefined
          const files = run?.turn.fileChanges ?? []
          return {
            id: task.id,
            parentRunId: task.parentRunId,
            childChatId: task.child.id,
            title: (task.prompt ?? task.child.title).slice(0, 400).replace(/\s+/g, " ").trim().slice(0, 200),
            computerId: task.computerId,
            ...(!parentRun || (parentRun.hostId ?? "local") !== task.computerId ? { elsewhere: true } : {}),
            folder: basename(task.projectFolder ?? task.directory),
            branch: run?.branch,
            providerKind: run?.turn.providerKind ?? catalog?.providerKind,
            agentId: catalog?.agentId ?? catalog?.provider,
            modelId,
            reasoningEffort: run?.request.reasoningEffort ?? task.child.reasoningEffort,
            permission: delegatedPermissionLabel(task.child),
            state: task.state,
            ...(asking.has(task.child.id) && delegationWait(task) === "waiting" ? { asking: true } : {}),
            continuation: task.continuation,
            error: task.error,
            ...(files.length ? {
              additions: files.reduce((sum, file) => sum + (file.additions ?? 0), 0),
              deletions: files.reduce((sum, file) => sum + (file.deletions ?? 0), 0),
            } : {}),
            startedAt: task.child.updatedAt,
            finishedAt: task.finishedAt,
          }
        })
      : []
    const last = runtime.recordedRuns(id).findLast(run => !run.assignmentId && run.participantId)
    const { store } = this.context
    const canReplace = family.has(id) && !!last && !activeRun(last.state) && !approvals.length && !queued.length &&
      !store.threadBusy(id) && !store.db.prepare("SELECT 1 FROM imports WHERE thread_id=?").get(id)
    const rest = JSON.stringify([approvals, queued, delegations, own?.chat, canReplace])
    if (!runs.length && follow.rest === rest) return
    follow.rest = rest
    for (const run of runs) follow.after = Math.max(follow.after, run.sequence)
    const live = wireRuntime({ runs: deltas.frame ? runs : runs.slice(-1), approvals }, () => [], "live")
    send(peer, { type: "chat", chatId: id, frame: ++deltas.frame, runs: live.runs.map(run => deltas.encode(run)), approvals, queued, delegations, canReplace, chat: own?.chat })
  }
}
