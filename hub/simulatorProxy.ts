import { once } from "node:events"
import { randomBytes } from "node:crypto"
import { request as httpRequest, type ServerResponse } from "node:http"
import type { WebSocketPeer } from "./webSocket.ts"
import { openAndroidSocket } from "./simulatorInput.ts"

export type StreamTicket = {
  id: string
  computerId: string
  deviceId: string
  platform: "ios" | "android"
  threadId?: string
  createdAt: number
  expiresAt: number
  connection?: ServerResponse
  inputAllowed?: boolean
  input?: WebSocketPeer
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

  hasPreview(threadId: string, computerId: string, deviceId: string) {
    for (const ticket of this.tickets.values()) {
      if (ticket.threadId === threadId && ticket.computerId === computerId &&
          ticket.deviceId === deviceId && ticket.expiresAt > Date.now()) return true
    }
    return false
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
    const ticket = this.tickets.get(id)
    ticket?.connection?.destroy()
    ticket?.input?.close()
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
export function proxyVideo(endpoint: DeviceHubEndpoint, ticket: StreamTicket, response: ServerResponse, h264: boolean) {
  ticket.connection?.destroy()
  ticket.connection = response
  response.once("close", () => { if (ticket.connection === response) ticket.connection = undefined })
  if (ticket.platform === "android") {
    if (h264) return androidH264(endpoint, ticket, response)
    void androidVideo(endpoint, ticket, response).catch(() => {
      if (!response.headersSent) response.writeHead(502).end()
      else response.destroy()
    })
    return
  }
  const upstream = httpRequest({
    host: "127.0.0.1", port: endpoint.port,
    path: simPath + "/helper/" + encodeURIComponent(ticket.deviceId) + (h264 ? "/stream.avcc" : "/stream.mjpeg"),
    headers: { authorization: "Bearer " + endpoint.token },
  }, stream => {
    const type = stream.headers["content-type"]
    if (stream.statusCode !== 200 || !type?.startsWith(h264 ? "application/octet-stream" : "multipart/x-mixed-replace")) {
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

function androidH264(endpoint: DeviceHubEndpoint, ticket: StreamTicket, response: ServerResponse) {
  const socket = openAndroidSocket(endpoint, ticket.deviceId, true)
  response.once("close", () => socket.close())
  socket.onclose = socket.onerror = () => response.destroy()
  socket.onmessage = event => {
    // The emulator announces a changed display size in text before its next keyframe.
    if (typeof event.data === "string") return
    if (!(event.data instanceof ArrayBuffer) || response.writableLength > 2 * 1024 * 1024) return response.destroy()
    const bytes = Buffer.from(event.data)
    const header = bytes[4] === 1 ? 16 : bytes[4] === 2 ? 24 : 0
    if (!header || bytes.length <= header || bytes.readUInt32BE() !== 0x53454d55) return response.destroy()
    // Replace SEMU metadata with the iOS length and frame tag, keeping the Annex B payload in place.
    const packet = bytes.subarray(header - 5)
    packet.writeUInt32BE(packet.length - 4)
    packet[4] = bytes[5] & 1 ? 2 : 3
    if (!response.headersSent) response.writeHead(200, { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" })
    response.write(packet)
  }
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
