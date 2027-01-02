import { spawn, type ChildProcess } from "node:child_process"
import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto"
import { createReadStream } from "node:fs"
import { open, realpath, stat } from "node:fs/promises"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import { networkInterfaces, tmpdir } from "node:os"
import type { Socket } from "node:net"
import { basename, isAbsolute, resolve } from "node:path"
import { pipeline } from "node:stream/promises"
import { attachmentBytes, textAttachmentBytes } from "../src/shared/chatAttachments.ts"
import { rasterMimeType } from "../src/shared/chatImages.ts"
import { containsDirectory } from "../src/shared/projectReference.ts"
import { phoneNetwork, PHONE_PAIR_SERVICE, PHONE_PATH, PHONE_PROTOCOL, type PhoneCredential, type PhoneMatch, type PhoneMatchRequest, type PhonePairRequest } from "../src/shared/phone.ts"
import type { PhoneAction, PhoneSettings, PhoneWorkspace } from "../src/shared/phoneSettings.ts"
import { savePhoneAttachment } from "./phoneAttachments.ts"
import { phoneWorkbench } from "./phoneWorkbench.ts"
import { phoneChatChanges, phoneReplyChanges } from "./phoneChanges.ts"
import { PhoneCommands } from "./phoneCommands.ts"
import { hubName } from "./phoneInbox.ts"
import { searchPhoneMentions, type MentionDeps } from "./phoneMentions.ts"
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

async function readBytes(request: IncomingMessage, limit: number) {
  const chunks: Buffer[] = []
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    limit -= chunk.length
    if (limit < 0) throw new Error("Request too large")
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function body(request: IncomingMessage, limit: number) {
  const bytes = await readBytes(request, limit)
  try { return JSON.parse(bytes.toString()) }
  catch { throw new Error("Invalid JSON") }
}

type Match = { request: string; name: string; number: number; choices: number[]; state: "waiting" | "approved" | "refused"; credential?: PhoneCredential }

const phoneName = (name: unknown) => typeof name === "string" && name.length <= 100 ? name.replace(/[\x00-\x1f]/g, " ").trim() : ""

/** Three different two-digit numbers. The phone shows the returned `number`. */
function matchNumbers() {
  const choices = new Set<number>()
  while (choices.size < 3) choices.add(randomInt(10, 100))
  return { choices: [...choices], number: [...choices][randomInt(3)] }
}

export class PhoneGateway {
  readonly stream: PhoneStream
  private commands: PhoneCommands
  private store: Store
  private mentions: MentionDeps
  private server?: Server
  private sockets = new Set<Socket>()
  private address?: string
  private port: number
  private error?: string
  private pairing?: { code: string; manualCode: string; expiresAt: number; attempts: number; match?: Match }
  private advertisement?: ChildProcess
  private configuring = false
  private warmingCatalog?: Promise<void>

  constructor(context: ConstructorParameters<typeof PhoneCommands>[0] & Partial<Pick<MentionDeps, "hosts" | "devices" | "apps" | "scratchpads" | "skills">>, port: number) {
    this.store = context.store
    this.mentions = context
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
    const params = new URLSearchParams({ url: `http://${address}:${port}`, code: pairing?.code ?? "", hub: this.store.hubId, name: hubName, match: "1" })
    const match = pairing?.match
    return { addresses: addresses(), address, port, error, phones, listening: !!this.server?.listening,
      pairing: pairing && pairing.expiresAt > Date.now() && pairing.attempts > 0 && match?.state !== "refused" ? {
        link: "helios://pair?" + params, manualCode: pairing.manualCode, expiresAt: pairing.expiresAt,
        match: match && { name: match.name, choices: match.choices, state: match.credential ? "paired" : match.state as "waiting" | "approved" },
      } : undefined }
  }

  private stopAdvertising() {
    this.advertisement?.kill()
    this.advertisement = undefined
  }

  // Only advertise an open LAN offer. Never put either pairing secret in Bonjour.
  private advertise() {
    this.stopAdvertising()
    if (process.platform !== "darwin" || !this.address || phoneNetwork(this.address) !== "lan") return
    const child = spawn("/usr/bin/dns-sd", [
      "-R", hubName, `_${PHONE_PAIR_SERVICE}._tcp`, "local.", String(this.port), `address=${this.address}`,
    ], { stdio: "ignore", timeout: 120_000 })
    this.advertisement = child
    // QR and direct entry remain available if local discovery is unavailable.
    child.once("error", () => { if (this.advertisement === child) this.advertisement = undefined })
    child.once("exit", () => { if (this.advertisement === child) this.advertisement = undefined })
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
      this.advertise()
    } else if (input.action === "match") {
      const match = this.pairing && this.pairing.expiresAt > Date.now() ? this.pairing.match : undefined
      if (match?.state !== "waiting") throw new Error("Show a new code and scan it again.")
      match.state = input.number === match.number ? "approved" : "refused"
    } else if (input.action === "cancel") {
      this.stopAdvertising()
      this.pairing = undefined
    } else if (input.action === "remove" && typeof input.id === "string") {
      this.store.db.prepare("DELETE FROM phones WHERE id=?").run(input.id)
      this.stream.remove(input.id)
    } else throw new Error("Invalid phone settings")
    return this.settings()
  }

  close() {
    this.stopAdvertising()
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
      if (this.server?.listening) void this.warmCatalog()
    } catch (error) { this.error = String(error); this.close() }
    finally { this.configuring = false }
  }

  private warmCatalog() {
    if (this.mentions.runtime.catalogModels.length) return Promise.resolve()
    if (!this.warmingCatalog) {
      this.warmingCatalog = this.mentions.runtime.catalog()
        .then(() => { this.stream.notify() }, () => {})
        .finally(() => { this.warmingCatalog = undefined })
    }
    return this.warmingCatalog
  }

  private authenticate(token: string) {
    if (!token) return
    const row = this.store.db.prepare("SELECT id FROM phones WHERE token_hash=?").get(hash(token))
    if (row) return String(row.id)
  }

  private enroll(name: string): PhoneCredential {
    const credential = { hubId: this.store.hubId, hubName, phoneId: randomUUID(), token: randomBytes(32).toString("base64url") }
    this.store.db.prepare("INSERT INTO phones VALUES (?,?,?,?)").run(credential.phoneId, name, hash(credential.token), Date.now())
    return credential
  }

  /** A scanned code connects once the computer has picked the number the phone shows. The phone repeats one request until then. */
  private match(input: PhoneMatchRequest, response: ServerResponse) {
    const offer = this.pairing
    if (!offer || offer.expiresAt <= Date.now()) return reply(response, 400, { error: "Show a new code on your computer." })
    if (offer.attempts <= 0) return reply(response, 429, { error: "Too many attempts. Show a new code on your computer." })
    if (input?.protocol !== PHONE_PROTOCOL) return reply(response, 426, { error: "Update Helios on your phone and computer to matching versions." })
    if (input.code !== offer.code) {
      if (--offer.attempts === 0) this.stopAdvertising()
      return reply(response, 400, { error: "This code is no longer valid. Show a new one on your computer." })
    }
    const name = phoneName(input.name)
    if (!name || typeof input.request !== "string" || !/^[\w-]{32,64}$/.test(input.request)) return reply(response, 400, { error: "Invalid pairing request." })
    if (!offer.match) {
      this.stopAdvertising()
      offer.match = { request: input.request, name, state: "waiting", ...matchNumbers() }
      // A code scanned at the last moment still leaves time to pick the number.
      offer.expiresAt = Date.now() + 120_000
    }
    const { match } = offer
    if (match.request !== input.request) return reply(response, 409, { error: "Another phone already scanned this code. Show a new one on your computer." })
    if (match.state === "refused") return reply(response, 403, { error: "The numbers didn’t match. Show a new code on your computer." })
    if (match.state === "waiting") return reply(response, 200, { state: "waiting", number: match.number } satisfies PhoneMatch)
    // Kept until the code expires, so a lost reply is answered again.
    match.credential ??= this.enroll(match.name)
    reply(response, 200, { state: "paired", credential: match.credential } satisfies PhoneMatch)
  }

  private pair(input: PhonePairRequest, response: ServerResponse) {
    const offer = this.pairing
    if (!offer || offer.expiresAt <= Date.now()) return reply(response, 400, { error: "Show a new code on your computer." })
    if (offer.attempts <= 0) return reply(response, 429, { error: "Too many attempts. Show a new code on your computer." })
    if (offer.match) return reply(response, 409, { error: "A phone already scanned this code. Show a new code on your computer." })
    if (--offer.attempts === 0) this.stopAdvertising()
    if (input?.protocol !== PHONE_PROTOCOL) return reply(response, 426, { error: "Update Helios on your phone and computer to matching versions." })
    // An older app sends the scanned code here, which would skip the number.
    if (input.code === offer.code) return reply(response, 426, { error: "Update the Helios app on this phone, then scan again." })
    const name = phoneName(input.name)
    if (input.code !== offer.manualCode || !name) {
      return reply(response, 400, { error: "Check the pairing code or show a new one on your computer." })
    }
    this.stopAdvertising()
    const credential = this.enroll(name)
    this.pairing = undefined
    reply(response, 200, credential)
  }

  private async handle(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? "/", "http://localhost")
    const path = url.pathname
    const missing = () => reply(response, 404, { error: "Not found" })
    if (!path.startsWith(PHONE_PATH + "/")) return missing()
    if (request.method === "POST" && path === PHONE_PATH + "/pair") return this.pair(await body(request, 2048), response)
    if (request.method === "POST" && path === PHONE_PATH + "/pair/match") return this.match(await body(request, 2048), response)
    const token = request.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1] ?? ""
    const phone = this.authenticate(token)
    const unauthorized = () => reply(response, 401, { error: "Pair this phone in Helios." })
    if (!phone) return unauthorized()
    if (request.method === "POST" && path === PHONE_PATH + "/commands") {
      const command = await body(request, 1_048_576)
      if (this.authenticate(token) !== phone) return unauthorized()
      return reply(response, 200, await this.commands.run(phone, command))
    }
    if (request.method === "POST" && path === PHONE_PATH + "/attachments") {
      const mimeType = request.headers["content-type"]?.split(";")[0]
      const bytes = await readBytes(request, mimeType === "text/plain" ? textAttachmentBytes : attachmentBytes)
      if (this.authenticate(token) !== phone) return unauthorized()
      return reply(response, 200, savePhoneAttachment(this.store, bytes, url.searchParams.get("name") ?? "", mimeType))
    }
    if (request.method !== "GET") return missing()
    if (path === PHONE_PATH + "/inbox") {
      if (!this.mentions.runtime.catalogModels.length) {
        await Promise.race([this.warmCatalog(), new Promise(resolve => setTimeout(resolve, 3500))])
      }
      this.stream.inbox.dirty = true
      return reply(response, 200, this.stream.inbox.read())
    }
    if (path === PHONE_PATH + "/mentions") {
      const projectId = url.searchParams.get("projectId") ?? ""
      if (!projectId) throw new Error("Choose a project.")
      return reply(response, 200, await searchPhoneMentions(this.mentions, {
        projectId,
        chatId: url.searchParams.get("chatId") || undefined,
        query: url.searchParams.get("q") ?? "",
        kind: url.searchParams.get("kind") || undefined,
        hostId: url.searchParams.get("hostId") || undefined,
        directory: url.searchParams.get("directory") || undefined,
        folder: url.searchParams.get("folder") || undefined,
      }))
    }
    if (path === PHONE_PATH + "/usage") {
      const { runtime } = this.mentions
      // Reading every account at once can outlast a phone request, so the phone lists accounts and then reads each one.
      const accountId = url.searchParams.get("accountId")
      return reply(response, 200, accountId ? await runtime.usage(true, accountId) : runtime.usageAccounts())
    }
    if (path.startsWith(PHONE_PATH + "/artifacts/")) {
      const digest = path.slice((PHONE_PATH + "/artifacts/").length)
      if (!/^[a-f0-9]{64}$/.test(digest)) return missing()
      const file = this.store.artifactPath(digest)
      const { size } = await stat(file).catch(() => { throw new Error("Artifact not found") })
      const head = Buffer.alloc(16)
      const handle = await open(file, "r")
      try { await handle.read(head, 0, Math.min(16, size), 0) } finally { await handle.close() }
      const contentType = rasterMimeType(head) ?? "application/octet-stream"
      response.writeHead(200, { "Content-Type": contentType, "Content-Length": size, "Cache-Control": "private, max-age=31536000, immutable", Connection: "close" })
      await pipeline(createReadStream(file), response).catch(() => response.destroy())
      return
    }
    const workbench = /^\/mobile\/v1\/chats\/([\w-]+)\/(files|file|scratchpads)(?:\/([\w-]+))?$/.exec(path)
    if (workbench) {
      const [, chatId, kind, padId] = workbench
      if (!this.stream.inbox.hasThread(chatId) || (padId && kind !== "scratchpads")) return missing()
      return reply(response, 200, await phoneWorkbench(this.mentions, chatId, kind, url.searchParams.get("path") ?? "", padId))
    }
    const imageId = /^\/mobile\/v1\/chats\/([\w-]+)\/image$/.exec(path)?.[1]
    if (imageId) {
      if (!this.stream.inbox.hasThread(imageId)) return missing()
      return this.serveChatImage(imageId, url.searchParams.get("path") ?? "", response)
    }
    const replyChanges = /^\/mobile\/v1\/chats\/([\w-]+)\/turns\/([^/]+)\/changes$/.exec(path)
    if (replyChanges) {
      const [, chatId, turnId] = replyChanges
      if (!this.stream.inbox.hasThread(chatId)) return missing()
      return reply(response, 200, phoneReplyChanges(this.mentions, chatId, decodeURIComponent(turnId), url.searchParams.get("path")))
    }
    const changesId = /^\/mobile\/v1\/chats\/([\w-]+)\/changes$/.exec(path)?.[1]
    if (changesId) {
      if (!this.stream.inbox.hasThread(changesId)) return missing()
      return reply(response, 200, await phoneChatChanges(this.mentions, changesId))
    }
    const id = /^\/mobile\/v1\/chats\/([\w-]+)\/turns$/.exec(path)?.[1]
    if (!id || !this.stream.inbox.hasThread(id)) return missing()
    const page = this.store.threadTurns(id, url.searchParams.get("before") || null, Number(url.searchParams.get("limit") ?? 50), true, true)
    return reply(response, 200, page)
  }

  private async serveChatImage(chatId: string, rawPath: string, response: ServerResponse) {
    const cleaned = rawPath.replace(/^file:\/\//i, "").trim()
    if (!cleaned || cleaned.length > 4096 || /[\x00-\x1f]/.test(cleaned)) {
      return reply(response, 400, { error: "Invalid image path." })
    }
    const { runtime, hosts } = this.mentions
    const thread = this.store.db.prepare("SELECT project_id FROM threads WHERE id=?").get(chatId)
    const projectId = thread ? String(thread.project_id) : ""
    const roots: { hostId: string; directory: string }[] = []
    const seen = new Set<string>()
    const addRoot = (hostId?: string, directory?: string) => {
      if (!directory) return
      const host = hostId ?? "local"
      const key = `${host}\0${directory}`
      if (seen.has(key)) return
      seen.add(key)
      roots.push({ hostId: host, directory })
    }
    const tree = runtime.chatWorktree(chatId) ?? runtime.delegatedWorkspace(chatId)
    if (tree) addRoot(tree.computerId, tree.directory)
    const runs = runtime.recordedRuns().filter(run => run.threadId === chatId)
    for (let i = runs.length - 1; i >= 0; i--) {
      const run = runs[i]
      addRoot(run.runtimeHostId ?? run.hostId ?? "local", run.executionDirectory ?? run.request.directory)
    }
    if (projectId) {
      for (const root of this.store.projectRoots(projectId)) addRoot(root.hostId, root.directory)
    }

    const forbidden = (file: string) =>
      file.split("/").some(part => /^(?:\.git$|\.ssh$|\.env)/i.test(part))

    const tryLocal = async (candidate: string, allowedRoot: string): Promise<string | undefined> => {
      if (forbidden(candidate)) return undefined
      try {
        const [realRoot, realFile] = await Promise.all([realpath(allowedRoot), realpath(candidate)])
        if (!containsDirectory(realRoot, realFile) || forbidden(realFile)) return undefined
        const info = await stat(realFile)
        return info.isFile() && info.size <= 16 * 1024 * 1024 ? realFile : undefined
      } catch { return undefined }
    }

    let localFile: string | undefined
    const localRoots = roots.filter(root => root.hostId === "local")
    if (isAbsolute(cleaned)) {
      for (const root of localRoots) {
        localFile = await tryLocal(cleaned, root.directory)
        if (localFile) break
      }
      // Also allow Codex clipboard attachments in the system temp directory, matching desktop chat_image.
      if (!localFile && basename(cleaned).startsWith("codex-clipboard-")) {
        localFile = await tryLocal(cleaned, tmpdir())
      }
    } else {
      for (const root of localRoots) {
        localFile = await tryLocal(resolve(root.directory, cleaned), root.directory)
        if (localFile) break
      }
    }

    if (localFile) {
      const { size } = await stat(localFile)
      const head = Buffer.alloc(16)
      const handle = await open(localFile, "r")
      try { await handle.read(head, 0, Math.min(16, size), 0) } finally { await handle.close() }
      const contentType = rasterMimeType(head)
      if (!contentType) return reply(response, 415, { error: "Unsupported image format." })
      response.writeHead(200, { "Content-Type": contentType, "Content-Length": size, "Cache-Control": "private, max-age=300", Connection: "close" })
      await pipeline(createReadStream(localFile), response).catch(() => response.destroy())
      return
    }

    if (hosts) {
      for (const root of roots) {
        if (root.hostId === "local") continue
        let target = cleaned
        if (isAbsolute(cleaned)) {
          const prefix = root.directory.endsWith("/") ? root.directory : `${root.directory}/`
          if (!cleaned.startsWith(prefix)) continue
          target = cleaned.slice(prefix.length)
        }
        try {
          const raw = await hosts.at(root, { directory: root.directory, command: "chat_image", path: target, phone: true }) as number[]
          const bytes = Buffer.from(raw)
          const contentType = rasterMimeType(bytes)
          if (!contentType) continue
          response.writeHead(200, { "Content-Type": contentType, "Content-Length": bytes.length, "Cache-Control": "private, max-age=300", Connection: "close" })
          response.end(bytes)
          return
        } catch { /* Try next root. */ }
      }
    }
    return reply(response, 404, { error: "Image unavailable." })
  }
}
