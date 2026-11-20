import { createServer } from "node:http"
import { homedir } from "node:os"
import { resolve } from "node:path"
import { createHash, timingSafeEqual } from "node:crypto"
import { Store, Conflict } from "./store.ts"

const directoryFlag = process.argv.indexOf("--data-dir")
if (directoryFlag >= 0 && !process.argv[directoryFlag + 1]) throw new Error("--data-dir requires a path")
const directory = resolve(directoryFlag >= 0 ? process.argv[directoryFlag + 1] : `${homedir()}/.helios/hub`)
const token = process.env.HELIOS_HUB_TOKEN
if (!token || token.length < 32) throw new Error("Set HELIOS_HUB_TOKEN to a random value of at least 32 characters")
const port = Number(process.env.HELIOS_HUB_PORT ?? 1421)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid hub port")
const hash = (value: string) => createHash("sha256").update(value).digest()
const origins = new Set(["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost", "http://127.0.0.1:1420", "http://localhost:1420"])
const store = new Store(directory)
const server = createServer(async (request, response) => {
  response.setHeader("Cache-Control", "no-store")
  response.setHeader("X-Content-Type-Options", "nosniff")
  const origin = request.headers.origin
  if (origin && !origins.has(origin)) { response.writeHead(403); response.end(); return }
  if (origin) { response.setHeader("Access-Control-Allow-Origin", origin); response.setHeader("Vary", "Origin") }
  if (request.method === "OPTIONS") {
    response.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type")
    response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
    response.writeHead(204); response.end(); return
  }
  if (!timingSafeEqual(hash(request.headers.authorization ?? ""), hash(`Bearer ${token}`))) { response.writeHead(401); response.end(); return }
  try {
    const url = new URL(request.url ?? "/", "http://localhost")
    let result: unknown
    if (request.method === "GET" && url.pathname === "/snapshot") result = store.snapshot()
    else if (request.method === "GET" && url.pathname === "/events") {
      const after = Number(url.searchParams.get("after") ?? 0)
      if (!Number.isSafeInteger(after) || after < 0) throw new Error("Invalid cursor")
      result = store.events(after)
    } else if (request.method === "GET" && url.pathname.startsWith("/artifacts/")) {
      const bytes = store.artifact(url.pathname.slice(11))
      response.writeHead(200, { "Content-Type": "application/octet-stream" }); response.end(bytes); return
    } else if (request.method === "POST" && ["/workspace", "/artifacts"].includes(url.pathname)) {
      const chunks: Buffer[] = []; let size = 0
      for await (const chunk of request) {
        size += chunk.length
        if (size > 32 * 1024 * 1024) { response.writeHead(413); response.end(); return }
        chunks.push(Buffer.from(chunk))
      }
      const body = Buffer.concat(chunks)
      result = url.pathname === "/workspace" ? store.save(JSON.parse(body.toString("utf8"))) : { hash: store.putArtifact(body) }
    } else { response.writeHead(404); response.end(); return }
    response.writeHead(200, { "Content-Type": "application/json" }); response.end(JSON.stringify(result))
  } catch (error) {
    response.writeHead(error instanceof Conflict ? 409 : 400, { "Content-Type": "application/json" })
    response.end(JSON.stringify({ error: error instanceof Error ? error.message : "Hub request failed" }))
  }
})
server.requestTimeout = 30_000
server.listen(port, "127.0.0.1", () => process.stdout.write(`Helios hub listening on 127.0.0.1:${port}\n`))
function shutdown() { server.close(() => { store.db.close(); process.exit(0) }); server.closeIdleConnections() }
process.on("SIGTERM", shutdown)
process.on("SIGINT", shutdown)
