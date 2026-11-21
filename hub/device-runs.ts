import type { Devices } from './devices.ts'
import type { Runtime } from './runtime.ts'
import type { DevicePoll } from '../src/shared/devices.ts'
import { activeRun } from '../src/shared/runtime.ts'

// One reconnect loop per coordinator, with bounded backoff. Only reads are retried.
export class DeviceRuns {
  private devices: Devices
  private runtime: Runtime
  private timer: ReturnType<typeof setInterval>
  private busy = false
  private cursors = new Map<string, number>()
  private retry = new Map<string, { at: number; delay: number }>()
  private replies = new Map<string, { id: string; result?: unknown; error?: string }>()
  handle: (hostId: string, runId: string, path: 'read' | 'team', input: unknown) => Promise<unknown> = async () => { throw new Error('Shared context unavailable') }
  constructor(devices: Devices, runtime: Runtime) {
    this.devices = devices; this.runtime = runtime
    this.timer = setInterval(() => void this.tick(), 1000); this.timer.unref()
  }
  async sync(hostId: string) {
    const result = await this.devices.call<DevicePoll>(hostId, `/device/poll?after=${this.cursors.get(hostId) ?? 0}`)
    this.runtime.acceptDevice(hostId, result.runtime)
    this.cursors.set(hostId, Math.max(this.cursors.get(hostId) ?? 0, ...result.runtime.runs.map(r => r.sequence)))
    for (const request of result.requests) {
      let reply = this.replies.get(`${hostId}:${request.id}`)
      if (!reply) {
        try { reply = { id: request.id, result: await this.handle(hostId, request.runId, request.path, request.input) } }
        catch (error) { reply = { id: request.id, error: error instanceof Error ? error.message : String(error) } }
        this.replies.set(`${hostId}:${request.id}`, reply)
      }
      await this.devices.call(hostId, '/device/reply', reply)
    }
    const pending = new Set(result.requests.map(r => `${hostId}:${r.id}`))
    for (const id of this.replies.keys()) if (id.startsWith(`${hostId}:`) && !pending.has(id)) this.replies.delete(id)
    this.retry.delete(hostId)
  }
  private async tick() {
    if (this.busy) return
    this.busy = true
    try {
      const hosts = new Set(this.runtime.view().runs.filter(r => r.runtimeHostId && activeRun(r.state)).map(r => r.runtimeHostId!))
      await Promise.allSettled([...hosts].map(async hostId => {
        if ((this.retry.get(hostId)?.at ?? 0) > Date.now()) return
        try { await this.sync(hostId) }
        catch (error) {
          this.cursors.delete(hostId)
          this.runtime.deviceUnavailable(hostId, error)
          const delay = Math.min(30_000, (this.retry.get(hostId)?.delay ?? 500) * 2)
          this.retry.set(hostId, { delay, at: Date.now() + delay + Math.random() * 500 })
        }
      }))
    } finally { this.busy = false }
  }
  close() { clearInterval(this.timer) }
}
