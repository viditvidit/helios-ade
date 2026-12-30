import { once } from "node:events"
import { randomBytes } from "node:crypto"
import { request as httpRequest, type ServerResponse } from "node:http"
import type { SimulatorInputAction } from "../src/shared/simulator.ts"

export type StreamTicket = {
  id: string
  computerId: string
  deviceId: string
  platform: "ios" | "android"
  threadId?: string
  createdAt: number
  expiresAt: number
  connection?: ServerResponse
}

const TICKET_TTL_MS = 30 * 60_000

export class StreamTicketStore {
  private tickets = new Map<string, StreamTicket>()

  issue(input: { computerId: string; deviceId: string; platform: "ios" | "android"; threadId?: string }): StreamTicket {
    this.prune()
    const now = Date.now()
    const ticket: StreamTicket = {
      id: randomBytes(24).toString("base64url"),
      ...input,
      createdAt: now,
      expiresAt: now + TICKET_TTL_MS,
    }
    this.tickets.set(ticket.id, ticket)
    return ticket
  }

  get(id: string | null | undefined): StreamTicket | undefined {
    if (!id) return undefined
    const ticket = this.tickets.get(id)
    if (!ticket) return undefined
    if (ticket.expiresAt <= Date.now()) {
      this.revoke(id)
      return undefined
    }
    return ticket
  }

  revoke(id: string) {
    this.tickets.get(id)?.connection?.destroy()
    this.tickets.delete(id)
  }

  revokeForDevice(computerId: string, deviceId: string, threadId?: string) {
    for (const [id, ticket] of this.tickets) {
      if (ticket.computerId === computerId && ticket.deviceId === deviceId && (!threadId || ticket.threadId === threadId)) {
        this.revoke(id)
      }
    }
  }

  clear() {
    for (const id of this.tickets.keys()) this.revoke(id)
  }

  private prune() {
    const now = Date.now()
    for (const [id, ticket] of this.tickets) {
      if (ticket.expiresAt <= now) this.revoke(id)
    }
  }
}

export type DeviceHubEndpoint = {
  port: number
  token: string
}

const simPath = "/vendor/serve-sim"

// Derive the only upstream resource from the ticket. No caller-supplied helper paths.
export function proxyVideo(endpoint: DeviceHubEndpoint, ticket: StreamTicket, response: ServerResponse) {
  ticket.connection?.destroy()
  ticket.connection = response
  response.once("close", () => { if (ticket.connection === response) ticket.connection = undefined })
  if (ticket.platform === "android") {
    void androidVideo(endpoint, ticket, response).catch(() => {
      if (!response.headersSent) response.writeHead(502).end()
      else response.destroy()
    })
    return
  }
  const upstream = httpRequest({
    host: "127.0.0.1", port: endpoint.port,
    path: simPath + "/helper/" + encodeURIComponent(ticket.deviceId) + "/stream.mjpeg",
    headers: { authorization: "Bearer " + endpoint.token },
  }, stream => {
    const type = stream.headers["content-type"]
    if (stream.statusCode !== 200 || !type?.startsWith("multipart/x-mixed-replace")) {
      stream.destroy()
      response.writeHead(502).end()
      return
    }
    response.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" })
    stream.on("error", () => response.destroy())
    stream.pipe(response)
  })
  upstream.on("error", () => {
    if (!response.headersSent) response.writeHead(502).end()
    else response.destroy()
  })
  response.on("close", () => upstream.destroy())
  upstream.end()
}

// serve-emu exposes JPEG captures, not serve-sim's multipart endpoint.
async function androidVideo(endpoint: DeviceHubEndpoint, ticket: StreamTicket, response: ServerResponse) {
  const url = new URL(`http://127.0.0.1:${endpoint.port}/vendor/serve-emu/api/screenshot`)
  url.search = new URLSearchParams({ device: ticket.deviceId, format: "jpeg", maxWidth: "1080" }).toString()
  const controller = new AbortController()
  response.once("close", () => controller.abort())
  while (!response.destroyed && Date.now() < ticket.expiresAt) {
    const frame = await fetch(url, {
      method: "POST", headers: { Authorization: "Bearer " + endpoint.token, "Content-Type": "application/json" },
      body: JSON.stringify({ automation: true }),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
    })
    if (!frame.ok || frame.headers.get("content-type") !== "image/jpeg") throw new Error("Android preview unavailable.")
    const jpeg = Buffer.from(await frame.arrayBuffer())
    if (!response.headersSent) response.writeHead(200, { "Content-Type": "multipart/x-mixed-replace; boundary=frame", "Cache-Control": "no-store" })
    response.write(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${jpeg.length}\r\n\r\n`)
    response.write(jpeg)
    if (!response.write("\r\n")) await once(response, "drain", { signal: controller.signal })
    await new Promise(resolve => setTimeout(resolve, 80))
  }
  response.end()
}

export async function startIosPreview(endpoint: DeviceHubEndpoint, udid: string) {
  const response = await fetch(`http://127.0.0.1:${endpoint.port}${simPath}/grid/api/start`, {
    method: "POST", headers: { Authorization: "Bearer " + endpoint.token, "Content-Type": "application/json" },
    body: JSON.stringify({ udid }), signal: AbortSignal.timeout(20_000),
  })
  const status = await response.json() as { ok?: boolean; error?: string }
  if (!response.ok || status.ok === false) throw new Error(status.error || "Could not start iOS preview.")
}

// The pinned serve-sim backend uses one binary opcode followed by a JSON HID event.
export async function iosInput(endpoint: DeviceHubEndpoint, id: string, action: SimulatorInputAction) {
  const socket = new WebSocket(`ws://127.0.0.1:${endpoint.port}${simPath}/helper/ws?device=${encodeURIComponent(id)}`, "serve-sim.token." + endpoint.token)
  socket.binaryType = "arraybuffer"
  const send = (code: number, event: object) => socket.send(Buffer.concat([Buffer.from([code]), Buffer.from(JSON.stringify(event))]))
  const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Simulator input timed out.")), 10_000)
      socket.onmessage = event => {
        if (new Uint8Array(event.data)[0] === 131) { clearTimeout(timer); resolve() }
      }
      socket.onerror = socket.onclose = () => { clearTimeout(timer); reject(new Error("Simulator input unavailable. Reconnect the preview.")) }
    })
    if (action.kind === "tap" || action.kind === "swipe") {
      const { x, y } = action
      const swipe = action.kind === "swipe"
      const endX = swipe ? action.endX : x, endY = swipe ? action.endY : y
      if (![x,y,endX,endY].every(v => Number.isFinite(v) && v >= 0 && v <= 1)) throw new Error("Invalid touch coordinates.")
      send(3, { type: "begin", x, y })
      if (swipe) {
        const duration = Math.min(5000, Math.max(40, action.durationMs ?? 250))
        const steps = Math.ceil(duration / 16)
        for (let step = 1; step <= steps; step++) {
          await pause(duration / steps)
          send(3, { type: "move", x: x + (endX - x) * step / steps, y: y + (endY - y) * step / steps })
        }
      } else await pause(40)
      send(3, { type: "end", x: endX, y: endY })
    } else if (action.kind === "rotate") {
      send(7, { orientation: action.orientation.replace("-", "_") })
    } else if (action.kind === "button") {
      if (action.button !== "home" && action.button !== "lock") throw new Error("Unsupported iOS button.")
      send(4, action.button === "home" ? { button: "home" } : { button: "power", page: 12, usage: 48 })
    } else {
      const events = action.kind === "key" ? [{ usage: { Enter: 40, Escape: 41, Backspace: 42, Tab: 43, ArrowRight: 79, ArrowLeft: 80, ArrowDown: 81, ArrowUp: 82 }[action.key], shift: false }] : Array.from(action.text, characterKey)
      for (const { usage, shift } of events) {
        if (!usage) throw new Error("Unsupported simulator key.")
        if (shift) send(6, { type: "down", usage: 225 })
        send(6, { type: "down", usage })
        await pause(5)
        send(6, { type: "up", usage })
        if (shift) send(6, { type: "up", usage: 225 })
      }
    }
    await pause(40)
    if (socket.readyState !== WebSocket.OPEN) throw new Error("Simulator input disconnected.")
  } finally {
    socket.close()
  }
}

function characterKey(char: string) {
  const plain = "abcdefghijklmnopqrstuvwxyz1234567890\n\0\0\t -=[]\\\0;'`,./"
  const shifted = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ!@#$%^&*()     _+{}| :"~<>?'
  const index = plain.indexOf(char)
  const key = index < 0 ? shifted.indexOf(char) : index
  if (key < 0 || char === "\0") throw new Error("Simulator typing supports US keyboard characters only.")
  return { usage: key + 4, shift: index < 0 }
}
