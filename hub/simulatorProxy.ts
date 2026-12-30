import { randomBytes } from "node:crypto"
import { request as httpRequest, type IncomingMessage, type ServerResponse } from "node:http"
import { connect as netConnect } from "node:net"
import type { Duplex } from "node:stream"

export type ProxyScope = "read" | "operate"

/**
 * Strict allowlist for proxying to loopback expo-device-hub (`serve-sim` / `serve-emu`).
 * Explicitly refuses `/exec`, `/exec-ws`, app-install endpoints, and any path traversal.
 */
const READ_PATH_PATTERNS = [
  /^\/api\/devices\/?$/,
  /^\/api\/devices\/[A-Za-z0-9._:-]+\/(?:stream|mjpeg|screenshot|screen|frame|info|status)$/,
  /^\/devices\/[A-Za-z0-9._:-]+\/(?:stream|mjpeg|screenshot|screen|frame|info|status)$/,
  /^\/stream(?:\/[A-Za-z0-9._:-]+)?$/,
  /^\/screenshot(?:\/[A-Za-z0-9._:-]+)?$/,
]

const OPERATE_PATH_PATTERNS = [
  /^\/api\/devices\/[A-Za-z0-9._:-]+\/(?:boot|shutdown|tap|click|swipe|drag|gesture|type|key|button|rotate|orientation|input)$/,
  /^\/devices\/[A-Za-z0-9._:-]+\/(?:boot|shutdown|tap|click|swipe|drag|gesture|type|key|button|rotate|orientation|input)$/,
  /^\/input(?:\/[A-Za-z0-9._:-]+)?$/,
]

const WS_PATH_PATTERNS = [
  /^\/api\/devices\/[A-Za-z0-9._:-]+\/(?:ws|stream|video|input)$/,
  /^\/devices\/[A-Za-z0-9._:-]+\/(?:ws|stream|video|input)$/,
  /^\/ws(?:\/[A-Za-z0-9._:-]+)?$/,
]

const FORBIDDEN_SEGMENTS = /(?:^|\/)(?:exec|exec-ws|shell|install|ipa|apk|upload|files)(?:\/|$)/i

/** Validates and normalizes a path before forwarding to the loopback device hub. */
export function validateDeviceHubPath(rawPath: string, scope: ProxyScope | "ws"): string | undefined {
  if (!rawPath || !rawPath.startsWith("/") || rawPath.includes("\0") || rawPath.includes("\\")) return undefined
  let decoded: string
  try {
    decoded = decodeURIComponent(rawPath)
  } catch {
    return undefined
  }
  const pathname = decoded.split("?", 1)[0]
  if (pathname.includes("..") || pathname.includes("//") || FORBIDDEN_SEGMENTS.test(pathname)) return undefined
  const patterns = scope === "ws" ? WS_PATH_PATTERNS
    : scope === "read" ? READ_PATH_PATTERNS
    : [...READ_PATH_PATTERNS, ...OPERATE_PATH_PATTERNS]
  return patterns.some(pattern => pattern.test(pathname)) ? pathname : undefined
}

export type StreamTicket = {
  id: string
  computerId: string
  deviceId: string
  platform: "ios" | "android"
  threadId?: string
  createdAt: number
  expiresAt: number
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
      this.tickets.delete(id)
      return undefined
    }
    return ticket
  }

  revokeForDevice(computerId: string, deviceId: string, threadId?: string) {
    for (const [id, ticket] of this.tickets) {
      if (ticket.computerId === computerId && ticket.deviceId === deviceId && (!threadId || ticket.threadId === threadId)) {
        this.tickets.delete(id)
      }
    }
  }

  clear() {
    this.tickets.clear()
  }

  private prune() {
    const now = Date.now()
    for (const [id, ticket] of this.tickets) {
      if (ticket.expiresAt <= now) this.tickets.delete(id)
    }
  }
}

export type DeviceHubEndpoint = {
  port: number
  token?: string
}

/** Proxies an allowlisted HTTP request (including MJPEG streams) to the loopback expo-device-hub helper. */
export function proxyDeviceHubHttp(
  endpoint: DeviceHubEndpoint,
  targetPath: string,
  scope: ProxyScope,
  clientReq: IncomingMessage,
  clientRes: ServerResponse,
) {
  const safePath = validateDeviceHubPath(targetPath, scope)
  if (!safePath) {
    clientRes.writeHead(403, { "Content-Type": "application/json" })
    clientRes.end(JSON.stringify({ error: "Blocked simulator helper path" }))
    return
  }
  const query = endpoint.token ? `?token=${encodeURIComponent(endpoint.token)}` : ""
  const upstream = httpRequest(
    {
      host: "127.0.0.1",
      port: endpoint.port,
      path: `${safePath}${query}`,
      method: scope === "read" ? "GET" : clientReq.method ?? "POST",
      headers: {
        ...(clientReq.headers["content-type"] ? { "content-type": clientReq.headers["content-type"] } : {}),
        ...(endpoint.token ? { authorization: `Bearer ${endpoint.token}` } : {}),
      },
    },
    upstreamRes => {
      const headers: Record<string, string | string[]> = { "Cache-Control": "no-store" }
      for (const name of ["content-type", "content-length"]) {
        const value = upstreamRes.headers[name]
        if (value) headers[name] = value
      }
      clientRes.writeHead(upstreamRes.statusCode ?? 502, headers)
      upstreamRes.pipe(clientRes)
    },
  )
  upstream.on("error", () => {
    if (!clientRes.headersSent) {
      clientRes.writeHead(502, { "Content-Type": "application/json" })
      clientRes.end(JSON.stringify({ error: "Simulator stream helper is not responding" }))
    } else {
      clientRes.destroy()
    }
  })
  clientReq.on("close", () => upstream.destroy())
  if (scope === "operate") clientReq.pipe(upstream)
  else upstream.end()
}

/** Proxies an allowlisted WebSocket upgrade to the loopback expo-device-hub helper. */
export function proxyDeviceHubWebSocket(
  endpoint: DeviceHubEndpoint,
  targetPath: string,
  request: IncomingMessage,
  socket: Duplex,
  head: Buffer,
) {
  const safePath = validateDeviceHubPath(targetPath, "ws")
  if (!safePath) {
    socket.end("HTTP/1.1 403 Forbidden\r\n\r\n")
    return
  }
  const query = endpoint.token ? `?token=${encodeURIComponent(endpoint.token)}` : ""
  const upstream = netConnect(endpoint.port, "127.0.0.1", () => {
    const lines = [
      `GET ${safePath}${query} HTTP/1.1`,
      `Host: 127.0.0.1:${endpoint.port}`,
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Key: ${String(request.headers["sec-websocket-key"] ?? "")}`,
      `Sec-WebSocket-Version: ${String(request.headers["sec-websocket-version"] ?? "13")}`,
      ...(endpoint.token ? [`Authorization: Bearer ${endpoint.token}`] : []),
      "",
      "",
    ]
    upstream.write(lines.join("\r\n"))
    if (head.length) upstream.write(head)
    upstream.pipe(socket)
    socket.pipe(upstream)
  })
  const closeBoth = () => {
    upstream.destroy()
    socket.destroy()
  }
  upstream.on("error", closeBoth)
  socket.on("error", closeBoth)
}
