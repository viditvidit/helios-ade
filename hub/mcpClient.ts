// Minimal MCP client for hub-managed stdio processes, Streamable HTTP servers, and OAuth 2.1 + PKCE.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import { createServer, type Server } from "node:http"
import { createInterface } from "node:readline"
import { record, records, string } from "./acp.ts"

export type RawMcpTool = {
  name: string
  description?: string
  inputSchema?: Record<string, unknown>
  readOnlyHint?: boolean
}

export type OAuthTokenRecord = {
  accessToken: string
  refreshToken?: string
  expiresAt?: number
  tokenEndpoint?: string
  clientId?: string
}

export class McpAuthRequiredError extends Error {
  readonly resourceMetadataUrl?: string
  constructor(message: string, resourceMetadataUrl?: string) {
    super(message)
    this.resourceMetadataUrl = resourceMetadataUrl
  }
}

export class McpCallError extends Error {
  readonly uncertain: boolean
  constructor(message: string, uncertain = false) {
    super(message)
    this.uncertain = uncertain
  }
}

function parseTools(result: unknown): { tools: RawMcpTool[]; nextCursor?: string } {
  const payload = record(result)
  const tools = records(payload.tools).flatMap(entry => {
    const name = string(entry.name)
    if (!name) return []
    const annotations = record(entry.annotations)
    return [{
      name,
      description: string(entry.description)?.slice(0, 2_000),
      inputSchema: entry.inputSchema && typeof entry.inputSchema === "object" && !Array.isArray(entry.inputSchema)
        ? entry.inputSchema as Record<string, unknown> : { type: "object", properties: {} },
      ...(annotations.readOnlyHint === true ? { readOnlyHint: true } : {}),
    }]
  })
  return { tools, nextCursor: string(payload.nextCursor) }
}

/** Strips Helios internal tokens and provider API keys from stdio MCP child environments. */
export function mcpChildEnv(extra: Record<string, string>, secrets: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env }
  for (const name of [
    "HELIOS_HUB_TOKEN", "HELIOS_CONTEXT_TOKEN", "COMPOSIO_API_KEY",
    "OPENAI_API_KEY", "CODEX_API_KEY", "CODEX_ACCESS_TOKEN",
    "CURSOR_API_KEY", "CURSOR_AUTH_TOKEN", "GEMINI_API_KEY", "GOOGLE_API_KEY",
    "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN",
  ]) delete env[name]
  return { ...env, ...extra, ...secrets }
}

export class StdioMcpClient {
  private child: ChildProcessWithoutNullStreams
  private requests = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()
  private nextId = 0
  private closed = false
  private initialized = false
  private stderrLines: string[] = []
  private redact: (value: string) => string
  private onExit?: (reason: string) => void

  constructor(command: string, args: string[], env: NodeJS.ProcessEnv, secretValues: string[], onExit?: (reason: string) => void) {
    this.onExit = onExit
    const secrets = secretValues.filter(Boolean)
    this.redact = value => secrets.reduce((acc, secret) => acc.replaceAll(secret, "[redacted]"), value)
    this.child = spawn(command, args, { env, stdio: "pipe", detached: process.platform !== "win32" })
    createInterface({ input: this.child.stderr, crlfDelay: Infinity }).on("line", line => {
      this.stderrLines.push(this.redact(line).slice(0, 500))
      if (this.stderrLines.length > 20) this.stderrLines.shift()
    })
    const failAll = (reason: string) => {
      if (this.closed) return
      this.closed = true
      const detail = this.stderrLines.length ? ` (${this.stderrLines.slice(-2).join(" | ")})` : ""
      const err = new McpCallError(`${reason}${detail}`, true)
      for (const waiter of this.requests.values()) waiter.reject(err)
      this.requests.clear()
      this.onExit?.(this.redact(`${reason}${detail}`))
    }
    this.child.on("error", error => failAll(`Failed to start MCP server: ${this.redact(error.message)}`))
    this.child.on("exit", (code, signal) => failAll(signal ? `MCP server exited with signal ${signal}` : `MCP server exited with code ${code ?? 0}`))
    this.child.stdin.on("error", () => failAll("MCP server stdin closed"))
    createInterface({ input: this.child.stdout, crlfDelay: Infinity }).on("line", line => {
      if (!line.trim()) return
      let frame: Record<string, unknown>
      try { frame = record(JSON.parse(line)) } catch { return }
      const id = typeof frame.id === "number" ? frame.id : undefined
      if (id === undefined) return
      const waiter = this.requests.get(id)
      if (!waiter) return
      this.requests.delete(id)
      if (frame.error) {
        const msg = this.redact(string(record(frame.error).message) ?? "MCP request failed")
        waiter.reject(new McpCallError(msg, false))
      } else {
        waiter.resolve(frame.result)
      }
    })
  }

  get connected() { return !this.closed }

  private request(method: string, params: object, timeoutMs = 20_000): Promise<unknown> {
    if (this.closed) return Promise.reject(new McpCallError("MCP server is not running", false))
    const id = ++this.nextId
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.requests.delete(id)
        reject(new McpCallError(`MCP ${method} timed out`, method === "tools/call"))
      }, timeoutMs)
      this.requests.set(id, {
        resolve: value => { clearTimeout(timer); resolve(value) },
        reject: error => { clearTimeout(timer); reject(error) },
      })
      try { this.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n") }
      catch (error) { this.requests.delete(id); clearTimeout(timer); reject(new McpCallError(error instanceof Error ? error.message : String(error), false)) }
    })
  }

  private notify(method: string, params: object = {}) {
    if (this.closed) return
    try { this.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n") } catch { /* ignore */ }
  }

  async ensureInitialized() {
    if (this.initialized) return
    await this.request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "helios", version: "1" } }, 20_000)
    this.notify("notifications/initialized")
    this.initialized = true
  }

  async listTools(): Promise<RawMcpTool[]> {
    await this.ensureInitialized()
    const all: RawMcpTool[] = []
    let cursor: string | undefined
    for (let page = 0; page < 10; page++) {
      const { tools, nextCursor } = parseTools(await this.request("tools/list", cursor ? { cursor } : {}, 20_000))
      all.push(...tools)
      if (!nextCursor) break
      cursor = nextCursor
    }
    return all
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    await this.ensureInitialized()
    return this.request("tools/call", { name, arguments: args }, 120_000)
  }

  close() {
    if (this.closed) return
    this.closed = true
    for (const waiter of this.requests.values()) waiter.reject(new McpCallError("MCP server stopped", true))
    this.requests.clear()
    const pid = this.child.pid
    try {
      if (pid && process.platform !== "win32") process.kill(-pid, "SIGTERM")
      else this.child.kill("SIGTERM")
    } catch { /* already exited */ }
    setTimeout(() => {
      try {
        if (pid && process.platform !== "win32") process.kill(-pid, "SIGKILL")
        else this.child.kill("SIGKILL")
      } catch { /* already exited */ }
    }, 2_000).unref()
  }
}

function parseWwwAuthenticateResource(header: string | null): string | undefined {
  if (!header) return undefined
  const match = /resource_metadata="([^"]+)"/i.exec(header)
  return match?.[1]
}

function parseSseJsonRpc(body: string, expectedId: number): Record<string, unknown> | undefined {
  let fallback: Record<string, unknown> | undefined
  for (const block of body.split(/\r?\n\r?\n/)) {
    const dataLines = block.split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => line.slice(5).trim())
    if (!dataLines.length) continue
    try {
      const parsed = record(JSON.parse(dataLines.join("\n")))
      if (parsed.id === expectedId) return parsed
      if (parsed.result !== undefined || parsed.error !== undefined) fallback = parsed
    } catch { /* skip non-JSON SSE events */ }
  }
  return fallback
}

export class HttpMcpClient {
  private url: string
  private getAccessToken: () => Promise<string | undefined>
  private sessionId?: string
  private nextId = 0
  private initialized = false

  constructor(url: string, getAccessToken: () => Promise<string | undefined>) {
    this.url = url
    this.getAccessToken = getAccessToken
  }

  private async post(payload: object, expectedId?: number, timeoutMs = 30_000): Promise<unknown> {
    const token = await this.getAccessToken()
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(this.sessionId ? { "Mcp-Session-Id": this.sessionId } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }
    let response: Response
    try {
      response = await fetch(this.url, { method: "POST", headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(timeoutMs) })
    } catch (error) {
      throw new McpCallError(error instanceof Error ? error.message : String(error), expectedId !== undefined)
    }
    const nextSession = response.headers.get("mcp-session-id")
    if (nextSession) this.sessionId = nextSession
    if (response.status === 401) {
      throw new McpAuthRequiredError("This MCP server requires sign-in.", parseWwwAuthenticateResource(response.headers.get("www-authenticate")))
    }
    if (expectedId === undefined) return undefined
    // The request reached the server, so a lost or unreadable reply leaves its outcome unknown.
    let text: string
    try { text = await response.text() }
    catch (error) { throw new McpCallError(`The MCP server's reply was interrupted: ${error instanceof Error ? error.message : String(error)}`, true) }
    if (!response.ok) {
      // Error bodies can echo request details, so only the status is kept.
      throw new McpCallError(`HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}`, response.status >= 500)
    }
    const contentType = (response.headers.get("content-type") ?? "").toLowerCase()
    const frame = contentType.includes("text/event-stream") ? parseSseJsonRpc(text, expectedId) : (() => {
      try { return record(JSON.parse(text)) } catch { return undefined }
    })()
    if (!frame) throw new McpCallError("Invalid JSON-RPC response from MCP server", true)
    if (frame.error) throw new McpCallError(string(record(frame.error).message) ?? "MCP request failed", false)
    return frame.result
  }

  private request(method: string, params: object, timeoutMs = 30_000) {
    const id = ++this.nextId
    return this.post({ jsonrpc: "2.0", id, method, params }, id, timeoutMs)
  }

  async ensureInitialized() {
    if (this.initialized) return
    await this.request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "helios", version: "1" } }, 20_000)
    await this.post({ jsonrpc: "2.0", method: "notifications/initialized", params: {} }).catch(() => {})
    this.initialized = true
  }

  async listTools(): Promise<RawMcpTool[]> {
    await this.ensureInitialized()
    const all: RawMcpTool[] = []
    let cursor: string | undefined
    for (let page = 0; page < 10; page++) {
      const { tools, nextCursor } = parseTools(await this.request("tools/list", cursor ? { cursor } : {}, 25_000))
      all.push(...tools)
      if (!nextCursor) break
      cursor = nextCursor
    }
    return all
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    await this.ensureInitialized()
    return this.request("tools/call", { name, arguments: args }, 120_000)
  }

  reset() {
    this.initialized = false
    this.sessionId = undefined
  }
}

async function fetchJson(url: string): Promise<Record<string, unknown> | undefined> {
  try {
    const response = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10_000) })
    if (!response.ok) return undefined
    return record(await response.json())
  } catch { return undefined }
}

async function discoverOAuthMetadata(serverUrl: string, resourceMetadataUrl?: string) {
  const origin = new URL(serverUrl).origin
  const resourceMeta = (resourceMetadataUrl ? await fetchJson(resourceMetadataUrl) : undefined)
    ?? await fetchJson(`${origin}/.well-known/oauth-protected-resource`)
  const authServers = Array.isArray(resourceMeta?.authorization_servers)
    ? resourceMeta.authorization_servers.filter((v): v is string => typeof v === "string") : []
  const issuer = (authServers[0] ?? origin).replace(/\/$/, "")
  const authMeta = await fetchJson(`${issuer}/.well-known/oauth-authorization-server`)
    ?? await fetchJson(`${issuer}/.well-known/openid-configuration`)
  const authorizationEndpoint = string(authMeta?.authorization_endpoint)
  const tokenEndpoint = string(authMeta?.token_endpoint)
  const registrationEndpoint = string(authMeta?.registration_endpoint)
  if (!authorizationEndpoint || !tokenEndpoint) {
    throw new Error("Could not discover OAuth endpoints for this MCP server.")
  }
  return { authorizationEndpoint, tokenEndpoint, registrationEndpoint }
}

export async function startMcpOAuth(serverUrl: string, resourceMetadataUrl?: string, existingClientId?: string): Promise<{
  authorizationUrl: string
  waitForToken: Promise<OAuthTokenRecord>
  cancel: () => void
}> {
  const { authorizationEndpoint, tokenEndpoint, registrationEndpoint } = await discoverOAuthMetadata(serverUrl, resourceMetadataUrl)
  const verifier = randomBytes(32).toString("base64url")
  const challenge = createHash("sha256").update(verifier).digest("base64url")
  const state = randomBytes(16).toString("hex")

  let resolveCallback!: (code: string) => void
  let rejectCallback!: (error: Error) => void
  const callbackPromise = new Promise<string>((resolve, reject) => { resolveCallback = resolve; rejectCallback = reject })

  const server: Server = createServer((req, res) => {
    const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1")
    if (reqUrl.pathname !== "/callback") { res.writeHead(404); res.end(); return }
    const error = reqUrl.searchParams.get("error")
    const code = reqUrl.searchParams.get("code")
    const returnedState = reqUrl.searchParams.get("state")
    if (error || !code || returnedState !== state) {
      res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" })
      res.end("<html><body><h2>Sign-in failed</h2><p>You can close this tab and return to Helios.</p></body></html>")
      rejectCallback(new Error(error ? `OAuth error: ${error}` : "Invalid OAuth callback"))
      return
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
    res.end("<html><body><h2>Signed in</h2><p>You can close this tab and return to Helios.</p></body></html>")
    resolveCallback(code)
  })

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => resolve())
  })
  const port = (server.address() as { port: number }).port
  const redirectUri = `http://127.0.0.1:${port}/callback`

  let clientId = existingClientId
  if (!clientId && registrationEndpoint) {
    const reg = await fetch(registrationEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        client_name: "Helios",
        redirect_uris: [redirectUri],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      }),
      signal: AbortSignal.timeout(10_000),
    })
    if (reg.ok) clientId = string(record(await reg.json()).client_id)
  }
  if (!clientId) {
    server.close()
    throw new Error("This MCP server requires a pre-registered OAuth client ID, which is not supported.")
  }

  const authUrl = new URL(authorizationEndpoint)
  authUrl.searchParams.set("response_type", "code")
  authUrl.searchParams.set("client_id", clientId)
  authUrl.searchParams.set("redirect_uri", redirectUri)
  authUrl.searchParams.set("state", state)
  authUrl.searchParams.set("code_challenge", challenge)
  authUrl.searchParams.set("code_challenge_method", "S256")

  const timer = setTimeout(() => rejectCallback(new Error("OAuth sign-in timed out")), 10 * 60_000)
  timer.unref()

  const cancel = () => {
    clearTimeout(timer)
    server.close()
    rejectCallback(new Error("Sign-in cancelled"))
  }

  const waitForToken = callbackPromise.then(async code => {
    clearTimeout(timer)
    server.close()
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: clientId!,
      code_verifier: verifier,
    })
    const res = await fetch(tokenEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: body.toString(),
      signal: AbortSignal.timeout(15_000),
    })
    const payload = record(await res.json().catch(() => ({})))
    const accessToken = string(payload.access_token)
    if (!res.ok || !accessToken) throw new Error(string(payload.error_description) ?? string(payload.error) ?? "Failed to exchange OAuth code")
    const expiresIn = typeof payload.expires_in === "number" ? payload.expires_in : undefined
    return {
      accessToken,
      refreshToken: string(payload.refresh_token),
      expiresAt: expiresIn ? Date.now() + expiresIn * 1000 : undefined,
      tokenEndpoint,
      clientId: clientId!,
    }
  }).catch(error => {
    clearTimeout(timer)
    server.close()
    throw error
  })

  return { authorizationUrl: authUrl.toString(), waitForToken, cancel }
}

export async function refreshMcpOAuthToken(token: OAuthTokenRecord): Promise<OAuthTokenRecord | undefined> {
  if (!token.refreshToken || !token.tokenEndpoint || !token.clientId) return undefined
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: token.refreshToken,
    client_id: token.clientId,
  })
  const res = await fetch(token.tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: body.toString(),
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) return undefined
  const payload = record(await res.json().catch(() => ({})))
  const accessToken = string(payload.access_token)
  if (!accessToken) return undefined
  const expiresIn = typeof payload.expires_in === "number" ? payload.expires_in : undefined
  return {
    accessToken,
    refreshToken: string(payload.refresh_token) ?? token.refreshToken,
    expiresAt: expiresIn ? Date.now() + expiresIn * 1000 : undefined,
    tokenEndpoint: token.tokenEndpoint,
    clientId: token.clientId,
  }
}
