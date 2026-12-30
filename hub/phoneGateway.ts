import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import { networkInterfaces } from "node:os"
import type { Socket } from "node:net"
import { phoneNetwork, PHONE_PATH, PHONE_PROTOCOL, type PhoneCredential, type PhonePairRequest } from "../src/shared/phone.ts"
import type { PhoneAction, PhoneSettings, PhoneWorkspace } from "../src/shared/phoneSettings.ts"
import { PhoneCommands } from "./phoneCommands.ts"
import { hubName } from "./phoneInbox.ts"
import { PhoneStream } from "./phoneStream.ts"
import { AdmissionBusyError } from "./queuedRuns.ts"
import { Conflict, type Store } from "./store.ts"
import { acceptWebSocket } from "./webSocket.ts"

const hash = (token: string) => createHash("sha256").update(token).digest("hex")
function addresses() {
  return Object.values(networkInterfaces()).flatMap(entries => (entries ?? []).flatMap(({ address, internal, family }) => {
    if (internal || family !== "IPv4") return []
    const network = phoneNetwork(address)
    return network ? [{ address, tailscale: network === "tailscale" }] : []
  })).sort((a, b) => Number(b.tailscale) - Number(a.tailscale))
}

function reply(response: ServerResponse, status: number, value: unknown) {
  const json = JSON.stringify(value)
  response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", Connection: "close" })
  response.end(json)
}

async function body(request: IncomingMessage, limit: number) {
  const chunks: Buffer[] = []
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    limit -= chunk.length
    if (limit < 0) throw new Error("Request too large")
    chunks.push(chunk)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()) }
  catch { throw new Error("Invalid JSON") }
}

export class PhoneGateway {
  readonly stream: PhoneStream
  private commands: PhoneCommands
  private store: Store
  private server?: Server
  private sockets = new Set<Socket>()
  private address?: string
  private port: number
  private error?: string
  private pairing?: { code: string; manualCode: string; expiresAt: number; attempts: number }
  private configuring = false

  constructor(context: ConstructorParameters<typeof PhoneCommands>[0], port: number) {
    this.store = context.store
    this.stream = new PhoneStream(context)
    this.commands = new PhoneCommands(context, this.stream.inbox)
    this.port = Number(process.env.HELIOS_PHONE_PORT ?? (port === 1422 ? 1424 : 1423))
    const db = this.store.db
    db.exec("CREATE TABLE IF NOT EXISTS phones(id TEXT PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT UNIQUE NOT NULL, paired_at INTEGER NOT NULL)")
    const saved = db.prepare("SELECT value FROM metadata WHERE key='phone_address'").get()
    if (saved) this.address = String(saved.value)
  }

  // Only advance a desktop across phone edits. Leave unrelated stale writes to the usual conflict handling.
  workspace(after: number): PhoneWorkspace {
    if (!Number.isSafeInteger(after) || after < 0) throw new Error("Invalid revision")
    const events = this.store.db.prepare("SELECT kind FROM events WHERE sequence>? ORDER BY sequence").all(after)
    const added: PhoneWorkspace["added"] = []
    const removed: string[] = []
    const prefix = "phone.chat."
    if (!events.length || events.some(row => !String(row.kind).startsWith(prefix))) return { revision: after, added, removed }
    const snapshot = this.store.snapshot(false)
    const ids = new Set(events.map(row => String(row.kind).slice(prefix.length)))
    for (const project of snapshot.projects) for (const chat of project.sessions) {
      if (ids.delete(chat.id)) added.push({ projectId: project.id, chat })
    }
    return { revision: snapshot.revision, added, removed: [...ids] }
  }

  settings(): PhoneSettings {
    const { address, port, error, pairing } = this
    const phones = this.store.db.prepare("SELECT id,name,paired_at AS pairedAt FROM phones ORDER BY paired_at").all() as PhoneSettings["phones"]
    const params = new URLSearchParams({ url: `http://${address}:${port}`, code: pairing?.code ?? "", hub: this.store.hubId, name: hubName })
    return { addresses: addresses(), address, port, error, phones, listening: !!this.server?.listening,
      pairing: pairing && pairing.expiresAt > Date.now() && pairing.attempts > 0 ? { link: "helios://pair?" + params, manualCode: pairing.manualCode, expiresAt: pairing.expiresAt } : undefined }
  }

  async manage(input: PhoneAction) {
    if (this.configuring) throw new Error("Wait for phone access to finish changing.")
    if (input.action === "configure") {
      const address = input.address
      if (address !== null && address !== "127.0.0.1" && !addresses().some(item => item.address === address)) throw new Error("Choose an available network address.")
      if (address) this.store.db.prepare("INSERT OR REPLACE INTO metadata VALUES ('phone_address',?)").run(address)
      else this.store.db.exec("DELETE FROM metadata WHERE key='phone_address'")
      this.close()
      this.error = undefined
      this.address = address ?? undefined
      await this.start()
    } else if (input.action === "pair") {
      if (!this.server?.listening) throw new Error("Turn on phone access first.")
      this.pairing = {
        code: randomBytes(18).toString("base64url"),
        manualCode: String(randomInt(100_000_000)).padStart(8, "0"),
        expiresAt: Date.now() + 120_000, attempts: 8,
      }
    } else if (input.action === "remove" && typeof input.id === "string") {
      this.store.db.prepare("DELETE FROM phones WHERE id=?").run(input.id)
      this.stream.remove(input.id)
    } else throw new Error("Invalid phone settings")
    return this.settings()
  }

  close() {
    this.pairing = undefined
    this.server?.close()
    this.server = undefined
    this.stream.close()
    for (const socket of this.sockets) socket.destroy()
  }

  async start() {
    const { address, port } = this
    if (!address) return
    this.configuring = true
    try {
      if (address !== "127.0.0.1" && !addresses().some(item => item.address === address)) throw new Error("Address unavailable. Reconnect to the network or choose another address.")
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid phone port.")
      const server = this.server = createServer({ headersTimeout: 10_000, requestTimeout: 20_000 }, (request, response) => {
        void this.handle(request, response).catch(error => {
          if (response.destroyed) return
          const status = error instanceof AdmissionBusyError ? 503 : error instanceof Conflict ? 409 : 400
          reply(response, status, { error: error instanceof Error ? error.message : "Request failed" })
        })
      })
      server.maxConnections = 64
      server.maxRequestsPerSocket = 1
      server.setTimeout(65_000)
      server.on("connection", socket => {
        socket.setKeepAlive(true, 30_000)
        this.sockets.add(socket)
        socket.on("close", () => this.sockets.delete(socket))
      })
      server.on("upgrade", (request, socket, head) => {
        if (request.method !== "GET" || request.url !== PHONE_PATH + "/ws") return socket.destroy()
        const peer = acceptWebSocket(request, socket)
        if (!peer) return socket.destroy()
        // An upgraded socket is no longer covered by HTTP shutdown or timeouts.
        socket.on("end", () => socket.destroy())
        const close = peer.close
        peer.close = () => { close(); socket.destroy() }
        this.stream.attach(peer, token => this.authenticate(token))
        if (head.length) socket.unshift(head)
      })
      await new Promise<void>(resolve => {
        server.on("error", error => {
          if (this.server === server) { this.error = error.message; this.close() }
          resolve()
        })
        server.listen(port, address, resolve)
      })
    } catch (error) { this.error = String(error); this.close() }
    finally { this.configuring = false }
  }

  private authenticate(token: string) {
    if (!token) return
    const row = this.store.db.prepare("SELECT id FROM phones WHERE token_hash=?").get(hash(token))
    if (row) return String(row.id)
  }

  private pair(input: PhonePairRequest, response: ServerResponse) {
    const offer = this.pairing
    if (!offer || offer.expiresAt <= Date.now()) return reply(response, 400, { error: "Show a new code on your computer." })
    if (offer.attempts <= 0) return reply(response, 429, { error: "Too many attempts. Show a new code on your computer." })
    offer.attempts--
    if (input?.protocol !== PHONE_PROTOCOL || (input.code !== offer.code && input.code !== offer.manualCode) || typeof input.name !== "string" || !input.name.trim() || input.name.length > 100) {
      return reply(response, 400, { error: "Check the pairing code or show a new one on your computer." })
    }
    const credential: PhoneCredential = { hubId: this.store.hubId, hubName, phoneId: randomUUID(), token: randomBytes(32).toString("base64url") }
    this.store.db.prepare("INSERT INTO phones VALUES (?,?,?,?)").run(credential.phoneId, input.name.trim(), hash(credential.token), Date.now())
    this.pairing = undefined
    reply(response, 200, credential)
  }

  private async handle(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? "/", "http://localhost")
    const path = url.pathname
    const missing = () => reply(response, 404, { error: "Not found" })
    if (!path.startsWith(PHONE_PATH + "/")) return missing()
    if (request.method === "POST" && path === PHONE_PATH + "/pair") return this.pair(await body(request, 2048), response)
    const token = request.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1] ?? ""
    const phone = this.authenticate(token)
    const unauthorized = () => reply(response, 401, { error: "Pair this phone in Helios." })
    if (!phone) return unauthorized()
    if (request.method === "POST" && path === PHONE_PATH + "/commands") {
      const command = await body(request, 1_048_576)
      if (this.authenticate(token) !== phone) return unauthorized()
      return reply(response, 200, await this.commands.run(phone, command))
    }
    if (request.method !== "GET") return missing()
    if (path === PHONE_PATH + "/inbox") {
      this.stream.inbox.dirty = true
      return reply(response, 200, this.stream.inbox.read())
    }
    const id = /^\/mobile\/v1\/chats\/([\w-]+)\/turns$/.exec(path)?.[1]
    if (!id || !this.stream.inbox.family(id).has(id)) return missing()
    const page = this.store.threadTurns(id, url.searchParams.get("before") || null, Number(url.searchParams.get("limit") ?? 50), true, true)
    return reply(response, 200, page)
  }
}
