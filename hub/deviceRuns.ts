import type { Devices } from './devices.ts'
import type { Runtime } from './runtime.ts'
import type { DevicePoll } from '../src/shared/devices.ts'
import { RunStream } from '../src/shared/runDelta.ts'
import type { HubRunView, RunView } from '../src/shared/runtime.ts'

type Cursor = { deviceId: string; stream: string; after: number }

function deviceRun(run: RunView): HubRunView {
  const { turn } = run
  if (!turn) throw new Error('Incomplete device run')
  // A failed local steer can mark its receipt uncertain. Keep the socket's base intact.
  return { ...run, turn: turn.steers ? { ...turn, steers: turn.steers.map(steer => ({ ...steer })) } : turn }
}

// Keep the accepted cursor across idle periods, but only for the same device service process.
export class DeviceRuns {
  private devices: Devices
  private runtime: Runtime
  private cursors = new Map<string, Cursor>()
  private links = new Map<string, { socket?: WebSocket; timer?: ReturnType<typeof setTimeout>; delay: number; closed: boolean }>()
  private opening = new Set<string>()
  private replies = new Map<string, { id: string; result?: unknown; error?: string }>()
  private pending = new Map<string, Promise<void>>()
  handle: (hostId: string, runId: string, path: 'read' | 'team', input: unknown) => Promise<unknown> = async () => { throw new Error('Shared context unavailable') }
  constructor(devices: Devices, runtime: Runtime) {
    this.devices = devices; this.runtime = runtime
  }

  reconcile() {
    const hosts = this.runtime.deviceHosts()
    for (const [id, link] of this.links) if (!hosts.has(id)) {
      link.closed = true; clearTimeout(link.timer); link.socket?.close(); this.links.delete(id)
    }
    for (const id of hosts) if (!this.links.has(id)) {
      const link = { delay: 500, closed: false }
      this.links.set(id, link)
      void this.connect(id, link)
    }
  }

  private async connect(hostId: string, link: { socket?: WebSocket; timer?: ReturnType<typeof setTimeout>; delay: number; closed: boolean }) {
    try {
      const { socket, token, deviceId } = await this.devices.socket(hostId)
      if (link.closed) { socket.close(); return }
      link.socket = socket
      let watchdog: ReturnType<typeof setTimeout>
      let authenticated = false
      let cursor: Cursor | undefined
      const stream = new RunStream()
      const resetWatchdog = () => { clearTimeout(watchdog); watchdog = setTimeout(() => socket.close(), 65_000) }
      resetWatchdog()
      socket.onopen = () => socket.send(JSON.stringify({ type: 'auth', token }))
      socket.onmessage = event => {
        if (link.closed || socket.readyState !== WebSocket.OPEN) return
        resetWatchdog()
        try {
          const message = JSON.parse(String(event.data))
          if (message.type === 'hello') {
            if (authenticated || message.id !== deviceId) { socket.close(); return }
            this.devices.socketConnected(hostId)
            authenticated = true; link.delay = 500
            const previous = this.cursors.get(hostId)
            if (typeof message.deviceStream === 'string') {
              cursor = previous?.deviceId === deviceId && previous.stream === message.deviceStream
                ? previous : { deviceId, stream: message.deviceStream, after: 0 }
              this.cursors.set(hostId, cursor)
            } else this.cursors.delete(hostId)
            socket.send(JSON.stringify({ type: 'subscribe', channel: 'device', after: cursor ? this.runtime.deviceCursor(hostId, cursor.after) : 0, deltas: cursor ? true : undefined }))
          } else if (message.type === 'poll' && authenticated) {
            const received = Date.now()
            const pending = (this.pending.get(hostId) ?? Promise.resolve()).then(async () => {
              if (link.closed || socket.readyState !== WebSocket.OPEN) return
              const poll: DevicePoll = message.poll
              if (cursor && message.frame === undefined) throw new Error('Missing device frame')
              const runs = stream.read(poll.runtime.runs, message.frame).map(deviceRun)
              poll.runtime.runs = runs
              await this.accept(hostId, poll, received)
              if (cursor) cursor.after = Math.max(cursor.after, ...runs.map(run => run.sequence))
            }).catch(() => socket.close())
            this.pending.set(hostId, pending)
          }
        } catch { socket.close() }
      }
      socket.onerror = () => socket.close()
      socket.onclose = () => { clearTimeout(watchdog); if (!link.closed) this.retry(hostId, link) }
    } catch { if (!link.closed) this.retry(hostId, link) }
  }

  private retry(hostId: string, link: { timer?: ReturnType<typeof setTimeout>; delay: number; closed: boolean }) {
    this.runtime.deviceUnavailable(hostId, new Error('Device connection interrupted'))
    link.timer = setTimeout(() => void this.connect(hostId, link), link.delay + Math.random() * 500)
    link.timer.unref()
    link.delay = Math.min(30_000, link.delay * 2)
  }

  private async accept(hostId: string, result: DevicePoll, received: number) {
    this.runtime.acceptDevice(hostId, result.runtime)
    for (const request of result.requests) {
      if (!Number.isFinite(request.remainingMs) || Date.now() - received >= request.remainingMs) continue
      const key = `${hostId}:${request.id}`
      // A cold simulator boot must not hold the ordered stream of run updates.
      if (request.path === "team" && (request.input as { tool?: string })?.tool === "helios_device_open") {
        if (this.opening.has(key)) continue
        this.opening.add(key)
        void this.respond(hostId, key, request).catch(() => this.links.get(hostId)?.socket?.close())
          .finally(() => this.opening.delete(key))
        continue
      }
      await this.respond(hostId, key, request)
    }
    const pending = new Set(result.requests.map(r => `${hostId}:${r.id}`))
    for (const id of this.replies.keys()) if (id.startsWith(`${hostId}:`) && !pending.has(id)) this.replies.delete(id)
  }

  private async respond(hostId: string, key: string, request: DevicePoll["requests"][number]) {
    let reply = this.replies.get(key)
    if (!reply) {
      try { reply = { id: request.id, result: await this.handle(hostId, request.runId, request.path, request.input) } }
      catch (error) { reply = { id: request.id, error: error instanceof Error ? error.message : String(error) } }
      this.replies.set(key, reply)
    }
    await this.devices.call(hostId, '/device/reply', reply)
  }
  close() { for (const link of this.links.values()) { link.closed = true; clearTimeout(link.timer); link.socket?.close() } this.links.clear() }
}
