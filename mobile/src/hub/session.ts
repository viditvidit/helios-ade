import { PHONE_HEARTBEAT_MS, PHONE_PATH, PHONE_PROTOCOL, type PhoneClientMessage, type PhoneServerMessage } from "@helios/shared/phone"
import type { SavedHub } from "./storage"

const establishMs = 15_000
const silenceMs = PHONE_HEARTBEAT_MS * 2 + 5_000

type SessionEvents = {
  ready(session: Session): void
  message(message: PhoneServerMessage): void
  /** Called once, unless `end` closed the session first. */
  closed(session: Session, cause: "lost" | "refused" | "version"): void
}

/** One authenticated socket. It never reconnects itself. */
export class Session {
  ready = false
  private socket: WebSocket
  private ended = false
  private opened = false
  private heardAt = Date.now()
  private waiting = new Set<() => void>()
  private establishing: ReturnType<typeof setTimeout>
  private silence?: ReturnType<typeof setInterval>
  private pings = 0
  private events: SessionEvents

  constructor(hub: SavedHub, events: SessionEvents) {
    this.events = events
    this.establishing = setTimeout(() => this.close("lost"), establishMs)
    this.socket = new WebSocket(hub.url.replace(/^http/, "ws") + PHONE_PATH + "/ws")
    this.socket.onopen = () => {
      this.opened = true
      this.send({ type: "auth", token: hub.token })
    }
    this.socket.onerror = () => this.close("lost")
    // The hub closes a socket whose token it does not accept.
    this.socket.onclose = () => this.close(this.opened && !this.ready ? "refused" : "lost")
    this.socket.onmessage = event => {
      if (this.ended) return
      this.heardAt = Date.now()
      for (const resolve of this.waiting) resolve()
      const message = JSON.parse(String(event.data)) as PhoneServerMessage
      if (message.type !== "hello") {
        if (this.ready) events.message(message)
        return
      }
      if (message.protocol !== PHONE_PROTOCOL) return this.close("version")
      // Another computer can take over an address. Treat it as the paired one being away.
      if (message.hubId !== hub.hubId) return this.close("lost")
      clearTimeout(this.establishing)
      this.ready = true
      this.silence = setInterval(() => { if (Date.now() - this.heardAt > silenceMs) this.close("lost") }, 10_000)
      events.ready(this)
    }
  }

  send(message: PhoneClientMessage) {
    if (!this.ended && this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message))
  }

  /** True once anything arrives, which proves the socket still delivers. */
  answers(withinMs: number): Promise<boolean> {
    this.send({ type: "ping", id: ++this.pings })
    return new Promise(resolve => {
      const done = (alive: boolean) => {
        clearTimeout(timer)
        this.waiting.delete(heard)
        resolve(alive)
      }
      const heard = () => done(true)
      const timer = setTimeout(() => done(false), withinMs)
      this.waiting.add(heard)
    })
  }

  end() {
    if (this.ended) return
    this.ended = true
    clearTimeout(this.establishing)
    clearInterval(this.silence)
    this.socket.close()
  }

  private close(cause: "lost" | "refused" | "version") {
    if (this.ended) return
    this.end()
    this.events.closed(this, cause)
  }
}
