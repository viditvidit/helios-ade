import type { PhoneClientMessage, PhoneServerMessage } from "@helios/shared/phone"
import { addNetworkStateListener } from "expo-network"
import { AppState } from "react-native"
import { HubError, request } from "./api"
import { Session } from "./session"
import { credentials, type SavedHub } from "./storage"
import type { Connection } from "./types"

const firstRetryMs = 250
const maxRetryMs = 60_000
/** A connection must last this long before the next loss starts from the shortest delay again. */
const steadyMs = 30_000
const longAwayMs = 10_000
const probeMs = 15_000

type ConnectionEvents = {
  changed(): void
  /** A new session is ready and follows nothing yet. */
  opened(): void
  message(message: PhoneServerMessage): void
  /** Unsent work keeps retries going while the app is in the background. */
  busy(): boolean
}

/**
 * The only owner of reconnects. A new session connects beside the old one and replaces it once ready, so a slow
 * but working connection is never dropped for one that might fail.
 */
export class HubConnection {
  hub = credentials.load()
  view: Connection = this.hub ? { state: "connecting", hubName: this.hub.hubName } : { state: "unpaired" }
  private live?: Session
  private next?: Session
  private failures = 0
  private liveSince = 0
  private retry?: ReturnType<typeof setTimeout>
  private hasNetwork = true
  private awaySince?: number
  private probing = false
  private events: ConnectionEvents

  constructor(events: ConnectionEvents) {
    this.events = events
  }

  start() {
    AppState.addEventListener("change", state => {
      // iOS also reports "inactive" for Control Center and the app switcher, which do not suspend the app.
      if (state === "background") {
        this.awaySince ??= Date.now()
        if (!this.events.busy()) clearTimeout(this.retry)
      } else if (state === "active" && this.awaySince !== undefined) {
        const long = Date.now() - this.awaySince >= longAwayMs
        this.awaySince = undefined
        void this.check(long ? 1_500 : 3_000)
      }
    })
    addNetworkStateListener(({ isConnected }) => {
      this.hasNetwork = isConnected !== false
      // The system's offline report can be wrong, so ask the hub instead of closing the socket.
      void this.check(3_000)
    })
    this.connect()
  }

  get isLive() { return this.live !== undefined }

  send(message: PhoneClientMessage) { this.live?.send(message) }

  pair(hub: SavedHub) {
    credentials.save(hub)
    this.reset(hub)
    this.show({ state: "connecting", hubName: hub.hubName })
    this.connect()
  }

  async unpair() {
    this.reset(undefined)
    this.show({ state: "unpaired" })
    await credentials.clear()
  }

  /** Checks a live connection within `patienceMs` before opening another beside it, or connects now when there is none. */
  async check(patienceMs = 3_000) {
    if (!this.hub || this.view.state === "blocked") return
    const session = this.live
    if (!session) return this.connectNow()
    if (this.probing) return
    this.probing = true
    try {
      if (await session.answers(patienceMs) || this.live !== session) return
      this.connect()
      if (await session.answers(probeMs - patienceMs)) {
        if (this.live !== session) return
        this.next?.end()
        this.next = undefined
      } else if (this.live === session) {
        session.end()
        this.lost()
      }
    } finally {
      this.probing = false
    }
  }

  retryNow() {
    if (!this.hub) return
    if (this.view.state === "blocked") this.show({ state: "connecting", hubName: this.hub.hubName })
    if (this.live) void this.check()
    else this.connectNow()
  }

  /** The hub no longer accepts this phone. */
  refused() { this.block("removed") }

  private connectNow() {
    this.failures = 0
    if (this.view.state === "offline" && this.hub) this.show({ state: "connecting", hubName: this.hub.hubName })
    this.connect()
  }

  private connect() {
    const { hub } = this
    clearTimeout(this.retry)
    if (!hub || this.next) return
    this.next = new Session(hub, {
      ready: session => {
        this.live?.end()
        this.live = session
        this.next = undefined
        this.liveSince = Date.now()
        this.show({ state: "live", hubName: hub.hubName })
        this.events.opened()
      },
      message: message => this.events.message(message),
      closed: (session, cause) => {
        if (session === this.live) return this.lost()
        if (session !== this.next) return
        this.next = undefined
        if (cause === "version") return this.block("version")
        if (cause === "refused") void this.confirmAccess(hub)
        // The old session may still work while this one was tried beside it.
        if (!this.live) this.waitToRetry()
      },
    })
  }

  private lost() {
    this.live = undefined
    if (Date.now() - this.liveSince >= steadyMs) this.failures = 0
    if (this.next) {
      if (this.hub) this.show({ state: "connecting", hubName: this.hub.hubName })
    } else this.waitToRetry()
  }

  private waitToRetry() {
    if (!this.hub || this.view.state === "blocked") return
    const ceiling = Math.min(maxRetryMs, 1_000 * 2 ** this.failures)
    const delay = this.failures ? Math.round(ceiling / 2 + Math.random() * ceiling / 2) : firstRetryMs
    this.failures++
    clearTimeout(this.retry)
    if (this.awaySince === undefined || this.events.busy()) this.retry = setTimeout(() => this.connect(), delay)
    const { hubName } = this.hub
    // The first retry is almost immediate, so it still counts as connecting.
    this.show(this.failures === 1 ? { state: "connecting", hubName }
      : { state: "offline", hubName, reason: this.hasNetwork ? "unreachable" : "network", retryAt: Date.now() + delay })
  }

  /** A socket closes without a reason, so an ordinary request tells a removed phone from a hub that is stopping. */
  private async confirmAccess(hub: SavedHub) {
    try { await request(hub, "/inbox") } catch (error) {
      if (error instanceof HubError && error.status === 401 && this.hub === hub) this.block("removed")
    }
  }

  private block(reason: "removed" | "version") {
    if (!this.hub) return
    const { hub } = this
    this.reset(hub)
    this.show({ state: "blocked", hubName: hub.hubName, reason })
  }

  private reset(hub: SavedHub | undefined) {
    clearTimeout(this.retry)
    this.live?.end()
    this.next?.end()
    this.live = this.next = undefined
    this.failures = 0
    this.hub = hub
  }

  private show(view: Connection) {
    this.view = view
    this.events.changed()
  }
}
