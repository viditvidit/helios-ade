import { createHash } from "node:crypto"
import type { IncomingMessage } from "node:http"
import type { Duplex } from "node:stream"

// A minimal RFC 6455 server for the hub's push channel. Node has no WebSocket server, and the SSH and macOS releases bundle no packages for it.
// Text messages only: clients send small JSON control messages, and the hub sends JSON updates.
const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
const MAX_MESSAGE = 64 * 1024
const MAX_BACKLOG = 16 * 1024 * 1024

export type WebSocketPeer = {
  send(text: string): void
  close(): void
  onMessage: (text: string) => void
  onClose: () => void
}

function frame(opcode: number, payload: Buffer) {
  const size = payload.length
  const header = size < 126 ? Buffer.from([0x80 | opcode, size])
    : size < 65536 ? Buffer.from([0x80 | opcode, 126, size >> 8, size & 255])
    : Buffer.concat([Buffer.from([0x80 | opcode, 127]), Buffer.alloc(8)])
  if (size >= 65536) header.writeBigUInt64BE(BigInt(size), 2)
  return Buffer.concat([header, payload])
}

/** Completes the upgrade handshake, or answers 400 and returns undefined. */
export function acceptWebSocket(request: IncomingMessage, socket: Duplex): WebSocketPeer | undefined {
  const key = request.headers["sec-websocket-key"]
  if (request.headers.upgrade?.toLowerCase() !== "websocket" || typeof key !== "string" || request.headers["sec-websocket-version"] !== "13") {
    socket.end("HTTP/1.1 400 Bad Request\r\n\r\n")
    return
  }
  socket.write(["HTTP/1.1 101 Switching Protocols", "Upgrade: websocket", "Connection: Upgrade",
    `Sec-WebSocket-Accept: ${createHash("sha1").update(key + GUID).digest("base64")}`, "", ""].join("\r\n"))
  let buffered = Buffer.alloc(0)
  let fragments: Buffer[] = []
  let fragmentBytes = 0
  let closed = false
  const peer: WebSocketPeer = {
    send: text => {
      if (closed) return
      // A client that stops reading is dropped instead of growing the hub's memory.
      if (socket.writableLength > MAX_BACKLOG) return fail()
      socket.write(frame(0x1, Buffer.from(text)))
    },
    close: () => {
      if (closed) return
      closed = true
      socket.end(frame(0x8, Buffer.alloc(0)))
      peer.onClose()
    },
    onMessage: () => {},
    onClose: () => {},
  }
  const fail = () => { if (!closed) { closed = true; socket.destroy(); peer.onClose() } }
  socket.on("data", chunk => {
    buffered = Buffer.concat([buffered, chunk])
    while (!closed && buffered.length >= 2) {
      const fin = (buffered[0] & 0x80) !== 0
      const opcode = buffered[0] & 0x0f
      const masked = (buffered[1] & 0x80) !== 0
      let size = buffered[1] & 0x7f
      let offset = 2
      if (size === 126) { if (buffered.length < 4) return; size = buffered.readUInt16BE(2); offset = 4 }
      else if (size === 127) { if (buffered.length < 10) return; size = Number(buffered.readBigUInt64BE(2)); offset = 10 }
      if (!masked || size > MAX_MESSAGE || (opcode >= 8 && (!fin || size > 125)) || socket.writableLength > MAX_BACKLOG) return fail()
      if (buffered.length < offset + 4 + size) return
      const mask = buffered.subarray(offset, offset + 4)
      const payload = Buffer.from(buffered.subarray(offset + 4, offset + 4 + size))
      for (let index = 0; index < payload.length; index++) payload[index] ^= mask[index & 3]
      buffered = buffered.subarray(offset + 4 + size)
      if (opcode === 0x8) { peer.close(); return }
      if (opcode === 0x9) { socket.write(frame(0xA, payload)); continue }
      if (opcode === 0xA) continue
      if (opcode !== 0x0 && opcode !== 0x1) return fail()
      fragmentBytes += size
      if (fragmentBytes > MAX_MESSAGE || fragments.length >= 1024) return fail()
      fragments.push(payload)
      if (!fin) continue
      const text = Buffer.concat(fragments).toString("utf8")
      fragments = []
      fragmentBytes = 0
      try { peer.onMessage(text) } catch { return fail() }
    }
  })
  socket.on("close", () => { if (!closed) { closed = true; peer.onClose() } })
  socket.on("error", () => {})
  return peer
}
