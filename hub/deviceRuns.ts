import type { Devices } from './devices.ts'
import type { Runtime } from './runtime.ts'
import type { DevicePoll } from '../src/shared/devices.ts'
import type { DeviceSocket } from './lanTransport.ts'

// One connection per active device; reconnect reads the current snapshot without replaying writes.
export class DeviceRuns {
  private devices: Devices
  private runtime: Runtime
  private links = new Map<string, { socket?: DeviceSocket; timer?: ReturnType<typeof setTimeout>; delay: number; closed: boolean }>()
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

  private async connect(hostId: string, link: { socket?: DeviceSocket; timer?: ReturnType<typeof setTimeout>; delay: number; closed: boolean }) {
    try {
      const { socket, token, deviceId } = await this.devices.socket(hostId)
      if (link.closed) { socket.close(); return }
      link.socket = socket
      let watchdog: ReturnType<typeof setTimeout>
      let authenticated = false
      const resetWatchdog = () => { clearTimeout(watchdog); watchdog = setTimeout(() => socket.close(), 65_000) }
      resetWatchdog()
      socket.onopen = () => socket.send(JSON.stringify({ type: 'auth', token }))
      socket.onmessage = event => {
        resetWatchdog()
        try {
          const message = JSON.parse(String(event.data))
          if (message.type === 'hello') {
            if (message.id !== deviceId) { socket.close(); return }
            this.devices.socketConnected(hostId)
            authenticated = true; link.delay = 500
            socket.send(JSON.stringify({ type: 'subscribe', channel: 'device', after: 0 }))
          } else if (message.type === 'poll' && authenticated) {
            const received = Date.now()
            const pending = (this.pending.get(hostId) ?? Promise.resolve()).then(() => this.accept(hostId, message.poll, received)).catch(() => socket.close())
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
      let reply = this.replies.get(key)
      if (!reply) {
        try { reply = { id: request.id, result: await this.handle(hostId, request.runId, request.path, request.input) } }
        catch (error) { reply = { id: request.id, error: error instanceof Error ? error.message : String(error) } }
        this.replies.set(key, reply)
      }
      await this.devices.call(hostId, '/device/reply', reply)
    }
    const pending = new Set(result.requests.map(r => `${hostId}:${r.id}`))
    for (const id of this.replies.keys()) if (id.startsWith(`${hostId}:`) && !pending.has(id)) this.replies.delete(id)
  }
  close() { for (const link of this.links.values()) { link.closed = true; clearTimeout(link.timer); link.socket?.close() } this.links.clear() }
}
