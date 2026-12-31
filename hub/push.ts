import { createHash, randomUUID, timingSafeEqual } from "node:crypto"
import { activeRun } from "../src/shared/runtime.ts"
import type { Delegations } from "./delegations.ts"
import type { DeviceService } from "./deviceService.ts"
import type { Runtime } from "./runtime.ts"
import { RunDeltas, wireRuntime } from "./runtimeWire.ts"
import type { WebSocketPeer } from "./webSocket.ts"

// Pushes runtime changes over WebSocket, so clients never poll. The desktop subscribes to `runtime`; a coordinating hub subscribes to `device`
// on a device service. Both start from a cursor, so a reconnect receives only what it missed.
const AUTH_WINDOW_MS = 5_000
const HEARTBEAT_MS = 20_000
// A burst of changes (a streaming reply) sends at most one update per window, and the first change after quiet goes out at once.
const COOLDOWN_MS = 150

type Subscription = { channel: "runtime" | "device"; after: number; delegations?: string; deltas?: RunDeltas; rest?: string }
type Peer = { socket: WebSocketPeer; authed: boolean; subscription?: Subscription }

const digest = (value: string) => createHash("sha256").update(value).digest()

export class Push {
  private readonly deviceStream = randomUUID()
  private peers = new Set<Peer>()
  private heartbeat?: ReturnType<typeof setInterval>
  private cooldown?: ReturnType<typeof setTimeout>
  private closed = false
  private scheduled = false
  private cooling = false
  private dirty = false
  private options: { token: string; hubId: string; runtime: Runtime; delegations: Delegations; device?: DeviceService; flushed: () => void }
  /** `flushed` runs after each batch of changes, for work that follows runtime state such as opening device links. */
  constructor(options: Push["options"]) { this.options = options }

  attach(socket: WebSocketPeer) {
    const peer: Peer = { socket, authed: false }
    const deadline = setTimeout(() => socket.close(), AUTH_WINDOW_MS)
    socket.onMessage = text => {
      const message = JSON.parse(text) as { type?: unknown; token?: unknown; channel?: unknown; after?: unknown; delegations?: unknown; deltas?: unknown }
      if (!peer.authed) {
        if (message.type !== "auth" || typeof message.token !== "string" || !timingSafeEqual(digest(message.token), digest(this.options.token))) { socket.close(); return }
        peer.authed = true
        clearTimeout(deadline)
        socket.send(JSON.stringify({ type: "hello", id: this.options.hubId, deviceStream: this.options.device ? this.deviceStream : undefined }))
        return
      }
      if (message.type !== "subscribe" || !Number.isSafeInteger(message.after) || (message.after as number) < 0 ||
          (message.channel !== "runtime" && !(message.channel === "device" && this.options.device))) { socket.close(); return }
      peer.subscription = {
        channel: message.channel, after: message.after as number,
        deltas: message.deltas === true ? new RunDeltas() : undefined,
        delegations: typeof message.delegations === "string" ? message.delegations : undefined,
      }
      this.send(peer)
      if (message.channel === "runtime" && !this.options.device && this.peers.has(peer)) {
        this.onDesktopPresence?.(true)
        socket.send('{"type":"desktop"}')
      }
    }
    socket.onClose = () => {
      clearTimeout(deadline)
      this.peers.delete(peer)
      if (peer.subscription?.channel === "runtime" && !this.options.device &&
          !Array.from(this.peers).some(other => other.subscription?.channel === "runtime")) {
        this.onDesktopPresence?.(false)
      }
      if (!this.peers.size) { clearInterval(this.heartbeat); this.heartbeat = undefined }
    }
    this.peers.add(peer)
    // Clients treat silence as a dead connection, so a quiet one still hears from the hub.
    this.heartbeat ??= setInterval(() => { for (const item of this.peers) if (item.authed) item.socket.send('{"type":"heartbeat"}') }, HEARTBEAT_MS)
    this.heartbeat.unref()
  }

  close() {
    this.closed = true
    clearInterval(this.heartbeat)
    this.heartbeat = undefined
    clearTimeout(this.cooldown)
    this.cooldown = undefined
    for (const peer of this.peers) peer.socket.close()
  }

  onDesktopPresence?: (open: boolean) => void

  desktopChanged(field: "preferences" | "chats", revision?: number) {
    const message = JSON.stringify({ type: "desktop", field, revision })
    for (const peer of this.peers) if (peer.subscription?.channel === "runtime") peer.socket.send(message)
  }

  /** Called whenever anything a subscriber can see may have changed. */
  notify() {
    if (this.closed) return
    if (this.cooling) { this.dirty = true; return }
    if (this.scheduled) return
    this.scheduled = true
    // Changes are announced from inside transactions, so send once the current work has committed.
    setImmediate(() => {
      this.scheduled = false
      if (this.closed) return
      this.options.flushed()
      for (const peer of this.peers) this.send(peer)
      this.cooling = true
      this.cooldown = setTimeout(() => {
        this.cooldown = undefined
        this.cooling = false
        if (!this.closed && this.dirty) { this.dirty = false; this.notify() }
      }, COOLDOWN_MS)
      this.cooldown.unref()
    })
  }

  private send({ socket, subscription }: Peer) {
    if (!subscription) return
    const { runtime, delegations, device } = this.options
    const { deltas } = subscription
    if (subscription.channel === "runtime") {
      // An initially empty workspace still needs a whole turn if its first run settles between pushes.
      const view = wireRuntime(runtime.view(subscription.after), () => delegations.list(), subscription.rest === undefined ? subscription.after : "live")
      const version = delegations.version()
      const rest = JSON.stringify([view.approvals, view.queued, view.worktrees, view.moves, view.setups])
      const listChanged = version !== subscription.delegations
      if (!view.runs.length && rest === subscription.rest && !listChanged) return
      subscription.after = Math.max(subscription.after, ...view.runs.map(run => run.sequence))
      subscription.rest = rest
      subscription.delegations = version
      // The delegation list is large and rarely changes, so it travels only when its version moves.
      const runs = deltas ? view.runs.map(run => deltas.encode(run)) : view.runs
      socket.send(JSON.stringify({ type: "runtime", frame: deltas && ++deltas.frame,
        view: { ...view, runs, ...(listChanged ? { delegations: delegations.list() } : {}), delegationsVersion: version } }))
      return
    }
    // Disconnect marks active runs uncertain on the coordinator. Restore even those
    // whose device sequence hasn't advanced, without replaying settled history.
    const resume = deltas && subscription.rest === undefined && subscription.after > 0
    const poll = device!.poll(resume ? 0 : subscription.after)
    if (resume) poll.runtime.runs = poll.runtime.runs.filter(run => run.sequence > subscription.after || activeRun(run.state))
    const rest = JSON.stringify([poll.runtime.approvals, poll.runtime.queued, poll.runtime.worktrees, poll.requests.map(request => request.id)])
    if (!poll.runtime.runs.length && rest === subscription.rest) return
    subscription.after = Math.max(subscription.after, ...poll.runtime.runs.map(run => run.sequence))
    subscription.rest = rest
    const runs = deltas ? poll.runtime.runs.map(run => deltas.encode(run)) : poll.runtime.runs
    socket.send(JSON.stringify({ type: "poll", frame: deltas && ++deltas.frame, poll: { ...poll, runtime: { ...poll.runtime, runs } } }))
  }
}
