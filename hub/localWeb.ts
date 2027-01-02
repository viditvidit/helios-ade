import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { randomBytes, randomInt } from "node:crypto"
import { createReadStream, readFileSync, realpathSync } from "node:fs"
import { realpath, stat } from "node:fs/promises"
import type { IncomingMessage, ServerResponse } from "node:http"
import { extname, isAbsolute, join, sep } from "node:path"
import type { WebSocketPeer } from "./webSocket.ts"

// Explicit UI routes only. Never grant an agent context, device service, desktop
// environment or hub management access to a browser credential.
const routes = new Set(`
  /web/logout /web/app /web/workspace /web/terminal/attach /web/terminal/control /web/terminal/status /web/terminal/read
  /snapshot /workspace /workspace/receipt /runtime /runs /runs/diff /runs/queue /runs/queue/action
  /answer /stop /steer /reconcile /delegations /delegations/action /compare /compare/keep /compare/judge-prompt
  /artifacts /catalog /catalog/acp-options /accounts /accounts/configure /accounts/rename /accounts/remove
  /accounts/acp-registry /usage/limits /usage/login /login /login/cancel /login/status /login/terminal /skills
  /project/folder /project/clone /project/file-edit /project/git /project/environment /github /pr/write
  /project/preview-ports /project/preview-ports/resolve /project/previews /project/previews/start /project/previews/stop
  /devices /devices/health /devices/workspace /devices/preview /devices/setup-project /devices/connect /devices/update
  /devices/terminal/attach /devices/terminal/control /devices/terminal/status /devices/terminal/read /devices/terminal/stop
  /devices/upload /devices/download /devices/transfer /chats/move /hosts /hosts/aliases /hosts/probe /hosts/sign-in
  /hosts/save /hosts/update /hosts/github /hosts/password /hosts/remove /hosts/reconcile
  /updates /updates/claude /updates/antigravity /worktrees/list /worktrees/change /worktrees/preferences /worktrees/remove /worktrees/setup
  /scratchpads /scratchpads/mentions /scratchpads/delete /plugins/sources /apps/mentions /apps/logos /apps/catalog /apps/key
  /apps/project /apps/check /apps/connect /apps/connect/cancel /apps/connections /apps/disconnect /apps/rename
  /imports/list /imports/link /imports/view /imports/show /imports/read /imports/resume /imports/sync
  /imports/remote/discover /imports/remote/image /imports/remote/link /imports/remote/sources
`.trim().split(/\s+/))

const types: Record<string, string> = {
  ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png",
  ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".wasm": "application/wasm",
  ".pfb": "application/octet-stream", ".bcmap": "application/octet-stream", ".icc": "application/octet-stream",
  ".txt": "text/plain",
}
type Launch = { directory?: string; projectId?: string; chatId?: string; expires: number }
type Session = { expires: number; peers: Set<WebSocketPeer>; timer: NodeJS.Timeout }

export class LocalWeb {
  private root: string
  private page: string
  private codes = new Map<string, Launch>()
  private failedAttempts = 0
  private sessions = new Map<string, Session>()
  private host = ""

  constructor(path: string) {
    this.root = realpathSync(path)
    const page = readFileSync(this.asset("index.html"), "utf8")
    if (!page.includes("<head>") || !page.includes('src="/assets/')) throw new Error("Build the web app before starting the hub.")
    this.page = page.replace("<head>", '<head><meta name="helios-web" content="local">')
  }

  bind(port: number) { this.host = new URL(`http://127.0.0.1:${port}`).host }

  accepts(request: IncomingMessage) {
    const { host, origin } = request.headers
    return host === this.host && (origin === undefined || origin === `http://${host}`)
  }

  private asset(file: string) {
    const path = join(this.root, file)
    if (!path.startsWith(this.root + sep) || realpathSync(path) !== path) throw new Error("Invalid asset")
    return path
  }

  serve(path: string, response: ServerResponse) {
    if (path === "/" || path === "/index.html") {
      response.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob: data:; worker-src 'self' blob:; connect-src 'self' ws://" + this.host + " blob:; frame-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'")
      response.setHeader("Referrer-Policy", "same-origin")
      response.setHeader("Cross-Origin-Opener-Policy", "same-origin")
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
      response.end(this.page)
      return true
    }
    if (path !== "/theme-init.js" && path !== "/third-party-notices.txt" &&
        !/^\/assets\/[\w.-]+-[\w-]{8}\.(?:js|mjs|css|svg|png|woff2?|ttf)$/.test(path) &&
        !/^\/pdfjs\/(?:cmaps|iccs|standard_fonts|wasm)\/[\w.-]+\.(?:bcmap|icc|ttf|pfb|wasm|js)$/.test(path)) return false
    const mime = types[extname(path)]
    if (!mime) return false
    try {
      const stream = createReadStream(this.asset(path.slice(1)))
      response.writeHead(200, { "Content-Type": mime })
      stream.on("error", () => response.destroy()).pipe(response)
    } catch { response.writeHead(404); response.end() }
    return true
  }

  async launch({ directory: path, projectId, chatId, open }: { directory?: unknown; projectId?: string; chatId?: string; open?: boolean }) {
    let directory: string | undefined
    if (path !== undefined) {
      if (typeof path !== "string" || !isAbsolute(path)) throw new Error("Choose an absolute folder path.")
      directory = await realpath(path)
      if (!(await stat(directory)).isDirectory()) throw new Error("Choose an existing folder.")
    }
    // Bound both outstanding codes and guesses across tabs. Only the launcher can issue more.
    const now = Date.now()
    for (const [key, launch] of this.codes) if (launch.expires <= now) this.codes.delete(key)
    if (!this.codes.size) this.failedAttempts = 0
    if (this.codes.size >= 5) this.codes.delete(this.codes.keys().next().value!)
    let code: string
    do { code = randomInt(100_000_000).toString().padStart(8, "0") } while (this.codes.has(code))
    this.codes.set(code, { directory, projectId, chatId, expires: now + 120_000 })
    const url = `http://${this.host}/`
    if (open === true) {
      try {
        await promisify(execFile)(process.platform === "darwin" ? "/usr/bin/open" : "xdg-open", [url + "#code=" + code], { timeout: 5000 })
        return { opened: true, url }
      } catch { /* The launcher can still show the address and one-time code. */ }
    }
    return { url, code }
  }

  exchange(code: string) {
    const launch = this.codes.get(code)
    this.codes.delete(code)
    if (!launch || launch.expires <= Date.now()) {
      if (++this.failedAttempts >= 5) this.codes.clear()
      throw new Error("Invalid or expired code. Request a new launch code.")
    }
    const token = randomBytes(32).toString("base64url")
    const lifetime = 12 * 60 * 60 * 1000
    const expires = Date.now() + lifetime
    this.sessions.set(token, { expires, peers: new Set(), timer: setTimeout(() => this.logout(token), lifetime).unref() })
    return { ...launch, token, expires }
  }

  logout(token: string) {
    const session = this.sessions.get(token)
    if (!session) return
    this.sessions.delete(token)
    clearTimeout(session.timer)
    for (const peer of session.peers) {
      peer.send('{"type":"unauthorized"}')
      peer.close()
    }
  }

  session(token: string) {
    const session = this.sessions.get(token)
    return session && session.expires > Date.now() ? session : undefined
  }

  allows(path: string) {
    return routes.has(path) || /^\/(?:threads\/[\w-]+\/(?:turns|tool-output)|artifacts\/[a-f0-9]{64})$/.test(path)
  }

  attach(token: string, peer: WebSocketPeer) {
    const session = this.session(token)
    if (!session) {
      peer.send('{"type":"unauthorized"}')
      return false
    }
    session.peers.add(peer)
    const close = peer.onClose
    peer.onClose = () => { session.peers.delete(peer); close() }
    return true
  }
}
