import { PHONE_HEARTBEAT_MS, PHONE_PROTOCOL, type PhoneClientMessage, type PhoneCursor, type PhoneServerMessage } from "../src/shared/phone.ts"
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
    if (!initial && after?.sequence === this.inbox.read().cursor.sequence) return
    const message = this.inbox.since(after)
    peer.cursor = message.type === "inbox" ? message.inbox.cursor : message.cursor
    send(peer, message)
  }

  private updateChat(peer: Peer, follow: Follow) {
    const { runtime } = this.context
    const { id, deltas } = follow
    const family = this.inbox.family(id)
    const view = runtime.view(follow.after, id)
    const runs = family.has(id) ? view.runs.filter(run => !run.assignmentId) : []
    const approvals = view.approvals.filter(item => family.has(item.threadId))
    const queued = view.queued?.filter(item => family.has(item.threadId)) ?? []
    const rest = JSON.stringify([approvals, queued])
    if (!runs.length && follow.rest === rest) return
    follow.rest = rest
    for (const run of runs) follow.after = Math.max(follow.after, run.sequence)
    const live = wireRuntime({ runs: deltas.frame ? runs : runs.slice(-1), approvals }, () => [], "live")
    send(peer, { type: "chat", chatId: id, frame: ++deltas.frame, runs: live.runs.map(run => deltas.encode(run)), approvals, queued })
  }
}
