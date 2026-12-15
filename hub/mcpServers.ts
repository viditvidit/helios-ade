// Hub-owned shared MCP server registry, OS credential vault, process pool, and per-project tool enablement.
import { randomUUID } from "node:crypto"
import { record } from "./acp.ts"
import {
  HttpMcpClient, McpAuthRequiredError, McpCallError, StdioMcpClient,
  mcpChildEnv, refreshMcpOAuthToken, startMcpOAuth, type OAuthTokenRecord, type RawMcpTool,
} from "./mcpClient.ts"
import { discoverNativeMcpServers } from "./mcpDiscovery.ts"
import { SshPasswords } from "./sshPasswords.ts"
import type { Store } from "./store.ts"
import {
  secretName, validMcpServerName, type McpDiscoveredServer, type McpHealth, type McpServerView,
  type McpTransport, type ProjectMcpServer,
} from "../src/shared/mcp.ts"

type StoredServer = {
  id: string
  name: string
  transport: McpTransport
  command?: string
  args?: string[]
  /** Non-secret environment variables only. */
  env?: Record<string, string>
  /** Names of secret env vars stored in the hub OS credential store. */
  secretEnvKeys: string[]
  url?: string
  oauthRequired?: boolean
  oauthConnected?: boolean
  oauthExpiresAt?: number
  resourceMetadataUrl?: string
  tools: RawMcpTool[]
  /** Tool names explicitly marked trusted read-only by the user. */
  trustedReadOnlyTools: string[]
  lastCheckedAt?: number
  createdAt: number
}

type RuntimeState = {
  health: McpHealth
  error?: string
  stdio?: StdioMcpClient
  http?: HttpMcpClient
  oauth?: { authorizationUrl: string; cancel: () => void }
}

export type EnabledMcpTool = {
  relayedName: string
  serverId: string
  serverName: string
  toolName: string
  description: string
  inputSchema: Record<string, unknown>
  trustedReadOnly: boolean
}

function cleanStringRecord(value: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, entry] of Object.entries(record(value))) {
    const trimmed = key.trim()
    if (trimmed && typeof entry === "string") out[trimmed] = entry
  }
  return out
}

function cleanArgs(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === "string")
}


/** Fills `${NAME}` placeholders in imported arguments from the server's stored secrets at launch. */
function fillSecrets(args: string[], secrets: Record<string, string>) {
  return args.map(arg => arg.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (match, key: string) => secrets[key] ?? match))
}

function validateUrl(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) throw new Error("Enter an HTTP or HTTPS URL for this MCP server.")
  let parsed: URL
  try { parsed = new URL(raw.trim()) } catch { throw new Error("Enter a valid HTTP or HTTPS URL.") }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("Use an http:// or https:// URL.")
  if (parsed.username || parsed.password || [...parsed.searchParams.keys()].some(key => secretName.test(key))) {
    throw new Error("Do not put credentials in the server URL. Sign in with OAuth instead.")
  }
  return parsed.toString()
}

export class McpServers {
  /** Called when a server's URL or command changes, so callers can drop grants tied to the old endpoint. */
  onEndpointChange?: (serverId: string) => void
  private store: Store
  private vault: SshPasswords
  private runtime = new Map<string, RuntimeState>()

  constructor(store: Store) {
    this.store = store
    this.vault = new SshPasswords(store.hubId, "mcp")
    store.db.exec(`CREATE TABLE IF NOT EXISTS mcp_servers (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS project_mcp_servers (
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        server_id TEXT NOT NULL REFERENCES mcp_servers(id) ON DELETE CASCADE,
        tools TEXT NOT NULL,
        PRIMARY KEY (project_id, server_id)
      );`)
  }

  private all(): StoredServer[] {
    return this.store.db.prepare("SELECT data FROM mcp_servers").all()
      .map(row => JSON.parse(String(row.data)) as StoredServer)
      .sort((a, b) => a.createdAt - b.createdAt)
  }

  private get(id: string): StoredServer {
    const row = this.store.db.prepare("SELECT data FROM mcp_servers WHERE id=?").get(id)
    if (!row) throw new Error("This MCP server no longer exists.")
    return JSON.parse(String(row.data)) as StoredServer
  }

  private save(server: StoredServer) {
    this.store.db.prepare("INSERT INTO mcp_servers VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data=excluded.data")
      .run(server.id, JSON.stringify(server))
  }

  private state(id: string): RuntimeState {
    let entry = this.runtime.get(id)
    if (!entry) { entry = { health: "idle" }; this.runtime.set(id, entry) }
    return entry
  }

  private readSecrets(serverId: string): Record<string, string> {
    const raw = this.vault.read(`secrets:${serverId}`)
    if (!raw) return {}
    try { return cleanStringRecord(JSON.parse(raw)) } catch { return {} }
  }

  private writeSecrets(serverId: string, secrets: Record<string, string>) {
    if (!Object.keys(secrets).length) {
      try { this.vault.remove(`secrets:${serverId}`) } catch { /* ignore */ }
      return
    }
    this.vault.save(`secrets:${serverId}`, JSON.stringify(secrets))
  }

  private readOAuth(serverId: string): OAuthTokenRecord | undefined {
    const raw = this.vault.read(`oauth:${serverId}`)
    if (!raw) return undefined
    try { return JSON.parse(raw) as OAuthTokenRecord } catch { return undefined }
  }

  private writeOAuth(serverId: string, token: OAuthTokenRecord | undefined) {
    if (!token) {
      try { this.vault.remove(`oauth:${serverId}`) } catch { /* ignore */ }
      return
    }
    this.vault.save(`oauth:${serverId}`, JSON.stringify(token))
  }

  private view(server: StoredServer): McpServerView {
    const rt = this.runtime.get(server.id)
    const trusted = new Set(server.trustedReadOnlyTools)
    const health: McpHealth = rt?.health ?? (server.oauthRequired && !server.oauthConnected ? "auth_required" : "idle")
    return {
      id: server.id,
      name: server.name,
      transport: server.transport,
      ...(server.command ? { command: server.command } : {}),
      ...(server.args ? { args: server.args } : {}),
      ...(server.env && Object.keys(server.env).length ? { env: server.env } : {}),
      secretEnvKeys: server.secretEnvKeys,
      ...(server.url ? { url: server.url } : {}),
      ...(server.transport === "http" ? {
        oauth: {
          required: Boolean(server.oauthRequired),
          connected: Boolean(server.oauthConnected),
          pending: Boolean(rt?.oauth),
          ...(rt?.oauth ? { authorizationUrl: rt.oauth.authorizationUrl } : {}),
          ...(server.oauthExpiresAt ? { expiresAt: server.oauthExpiresAt } : {}),
        },
      } : {}),
      health,
      ...(rt?.error ? { error: rt.error } : {}),
      host: "hub",
      tools: server.tools.map(tool => ({
        name: tool.name,
        ...(tool.description ? { description: tool.description } : {}),
        ...(tool.inputSchema ? { inputSchema: tool.inputSchema } : {}),
        ...(tool.readOnlyHint ? { readOnlyHint: true } : {}),
        trustedReadOnly: trusted.has(tool.name),
      })),
      ...(server.lastCheckedAt ? { lastCheckedAt: server.lastCheckedAt } : {}),
      createdAt: server.createdAt,
    }
  }

  list(): McpServerView[] {
    return this.all().map(server => this.view(server))
  }

  discover(): McpDiscoveredServer[] {
    return discoverNativeMcpServers(this.all())
  }

  private ensureUniqueName(name: string, excludeId?: string) {
    if (!validMcpServerName(name)) {
      throw new Error("Short name must be 1–40 letters, digits, hyphens, or single underscores (no double underscores).")
    }
    const lower = name.toLowerCase()
    if (this.all().some(other => other.id !== excludeId && other.name.toLowerCase() === lower)) {
      throw new Error(`An MCP server named "${name}" already exists.`)
    }
  }

  async add(input: Record<string, unknown>): Promise<McpServerView> {
    const name = typeof input.name === "string" ? input.name.trim() : ""
    this.ensureUniqueName(name)
    const transport: McpTransport = input.transport === "http" ? "http" : "stdio"
    const id = randomUUID()
    let server: StoredServer
    if (transport === "http") {
      const url = validateUrl(input.url)
      server = { id, name, transport, url, secretEnvKeys: [], tools: [], trustedReadOnlyTools: [], createdAt: Date.now() }
    } else {
      const command = typeof input.command === "string" ? input.command.trim() : ""
      if (!command) throw new Error("Enter a command to launch this stdio MCP server.")
      const args = cleanArgs(input.args)
      const env = cleanStringRecord(input.env)
      const secrets = cleanStringRecord(input.secretEnv)
      const secretEnvKeys = Object.keys(secrets).sort()
      if (secretEnvKeys.length) this.writeSecrets(id, secrets)
      server = { id, name, transport, command, args, env, secretEnvKeys, tools: [], trustedReadOnlyTools: [], createdAt: Date.now() }
    }
    this.save(server)
    // Try initial tool discovery without failing the add if the server needs OAuth or is temporarily offline.
    try { return await this.refresh(id) } catch { return this.view(this.get(id)) }
  }

  async update(input: Record<string, unknown>): Promise<McpServerView> {
    const id = typeof input.id === "string" ? input.id : ""
    const current = this.get(id)
    const next: StoredServer = { ...current }
    let restart = false
    let endpoint = false

    if (typeof input.name === "string") {
      const trimmed = input.name.trim()
      if (trimmed !== current.name) {
        this.ensureUniqueName(trimmed, id)
        next.name = trimmed
      }
    }
    if (current.transport === "stdio") {
      if (typeof input.command === "string") {
        const command = input.command.trim()
        if (!command) throw new Error("Enter a command to launch this stdio MCP server.")
        if (command !== current.command) { next.command = command; restart = true; endpoint = true }
      }
      if (input.args !== undefined) {
        const args = cleanArgs(input.args)
        if (JSON.stringify(args) !== JSON.stringify(current.args ?? [])) { next.args = args; restart = true; endpoint = true }
      }
      if (input.env !== undefined) {
        const env = cleanStringRecord(input.env)
        if (JSON.stringify(env) !== JSON.stringify(current.env ?? {})) { next.env = env; restart = true }
      }
      if (input.secretEnv !== undefined || Array.isArray(input.removeSecretEnvKeys)) {
        const existing = this.readSecrets(id)
        if (Array.isArray(input.removeSecretEnvKeys)) {
          for (const key of input.removeSecretEnvKeys) if (typeof key === "string") delete existing[key]
        }
        for (const [key, value] of Object.entries(cleanStringRecord(input.secretEnv))) {
          if (value) existing[key] = value
        }
        this.writeSecrets(id, existing)
        next.secretEnvKeys = Object.keys(existing).sort()
        restart = true
      }
    } else if (typeof input.url === "string") {
      const url = validateUrl(input.url)
      if (url !== current.url) { next.url = url; restart = true; endpoint = true }
    }
    if (endpoint) {
      // A new endpoint is a different server: never send it the old sign-in, trust, or chat grants.
      this.writeOAuth(id, undefined)
      Object.assign(next, { tools: [], trustedReadOnlyTools: [], oauthConnected: false, oauthExpiresAt: undefined, resourceMetadataUrl: undefined })
      this.onEndpointChange?.(id)
    }
    if (Array.isArray(input.trustedReadOnlyTools)) {
      const known = new Set(next.tools.map(t => t.name))
      next.trustedReadOnlyTools = [...new Set(input.trustedReadOnlyTools.filter((t): t is string => typeof t === "string" && known.has(t)))]
    }

    this.save(next)
    if (restart) this.stopRuntime(id)
    return this.view(next)
  }

  remove(id: unknown): McpServerView[] {
    if (typeof id !== "string") throw new Error("Choose an MCP server to remove.")
    this.get(id)
    this.stopRuntime(id)
    this.writeSecrets(id, {})
    this.writeOAuth(id, undefined)
    this.store.db.prepare("DELETE FROM mcp_servers WHERE id=?").run(id)
    this.runtime.delete(id)
    return this.list()
  }

  private stopRuntime(id: string) {
    const rt = this.runtime.get(id)
    if (!rt) return
    rt.stdio?.close()
    rt.stdio = undefined
    rt.http?.reset()
    rt.http = undefined
    rt.oauth?.cancel()
    rt.oauth = undefined
    rt.health = "idle"
    rt.error = undefined
  }

  private ensureClient(server: StoredServer): StdioMcpClient | HttpMcpClient {
    const rt = this.state(server.id)
    if (server.transport === "stdio") {
      if (rt.stdio?.connected) return rt.stdio
      if (!server.command) throw new Error("Stdio MCP server has no command configured.")
      const secrets = this.readSecrets(server.id)
      rt.health = "starting"
      rt.error = undefined
      const client = new StdioMcpClient(
        server.command,
        fillSecrets(server.args ?? [], secrets),
        mcpChildEnv(server.env ?? {}, secrets),
        Object.values(secrets),
        reason => {
          if (rt.stdio === client) {
            rt.stdio = undefined
            rt.health = "error"
            rt.error = reason
          }
        },
      )
      rt.stdio = client
      return client
    }
    if (!rt.http) {
      if (!server.url) throw new Error("HTTP MCP server has no URL configured.")
      rt.http = new HttpMcpClient(server.url, async () => {
        const token = this.readOAuth(server.id)
        if (!token) return undefined
        if (token.expiresAt && Date.now() >= token.expiresAt - 60_000 && token.refreshToken) {
          const refreshed = await refreshMcpOAuthToken(token)
          if (refreshed) {
            this.writeOAuth(server.id, refreshed)
            const latest = this.get(server.id)
            this.save({ ...latest, oauthConnected: true, oauthExpiresAt: refreshed.expiresAt })
            return refreshed.accessToken
          }
        }
        return token.accessToken
      })
    }
    return rt.http
  }

  async refresh(id: unknown): Promise<McpServerView> {
    if (typeof id !== "string") throw new Error("Choose an MCP server to refresh.")
    const server = this.get(id)
    const rt = this.state(id)
    rt.health = "starting"
    rt.error = undefined
    try {
      const client = this.ensureClient(server)
      const tools = await client.listTools()
      const known = new Set(tools.map(t => t.name))
      const latest = this.get(id)
      if (latest.url !== server.url || latest.command !== server.command || JSON.stringify(latest.args ?? []) !== JSON.stringify(server.args ?? [])) {
        throw new Error("The server changed while its tools were loading. Refresh again.")
      }
      const updated: StoredServer = {
        ...latest,
        tools,
        // Use the trust saved now, not when the refresh began, so a removal made meanwhile stays removed.
        trustedReadOnlyTools: latest.trustedReadOnlyTools.filter(t => known.has(t)),
        lastCheckedAt: Date.now(),
      }
      this.save(updated)
      rt.health = "connected"
      rt.error = undefined
      return this.view(updated)
    } catch (error) {
      if (error instanceof McpAuthRequiredError) {
        const updated: StoredServer = {
          ...this.get(id),
          oauthRequired: true,
          oauthConnected: false,
          resourceMetadataUrl: error.resourceMetadataUrl ?? server.resourceMetadataUrl,
        }
        this.save(updated)
        rt.health = "auth_required"
        rt.error = error.message
        return this.view(updated)
      }
      rt.health = "error"
      rt.error = error instanceof Error ? error.message : String(error)
      return this.view(this.get(id))
    }
  }

  async startOAuth(id: unknown): Promise<McpServerView> {
    if (typeof id !== "string") throw new Error("Choose an MCP server to sign in.")
    const server = this.get(id)
    if (server.transport !== "http" || !server.url) throw new Error("OAuth sign-in is only for HTTP MCP servers.")
    const rt = this.state(id)
    rt.oauth?.cancel()
    const existing = this.readOAuth(id)
    const flow = await startMcpOAuth(server.url, server.resourceMetadataUrl, existing?.clientId)
    rt.oauth = { authorizationUrl: flow.authorizationUrl, cancel: flow.cancel }
    rt.error = undefined
    void flow.waitForToken.then(async token => {
      if (rt.oauth?.authorizationUrl === flow.authorizationUrl) rt.oauth = undefined
      this.writeOAuth(id, token)
      const latest = this.get(id)
      this.save({ ...latest, oauthRequired: true, oauthConnected: true, oauthExpiresAt: token.expiresAt })
      rt.http?.reset()
      await this.refresh(id)
    }, error => {
      if (rt.oauth?.authorizationUrl === flow.authorizationUrl) rt.oauth = undefined
      rt.health = "auth_required"
      rt.error = error instanceof Error ? error.message : String(error)
    })
    return this.view(this.get(id))
  }

  cancelOAuth(id: unknown): McpServerView {
    if (typeof id !== "string") throw new Error("Choose an MCP server.")
    const rt = this.runtime.get(id)
    rt?.oauth?.cancel()
    if (rt) rt.oauth = undefined
    return this.view(this.get(id))
  }

  projectServers(projectId: string): ProjectMcpServer[] {
    if (!projectId) return []
    return this.store.db.prepare("SELECT server_id, tools FROM project_mcp_servers WHERE project_id=?").all(projectId)
      .map(row => ({ serverId: String(row.server_id), tools: JSON.parse(String(row.tools)) as string[] }))
  }

  setProjectServers(projectId: string, entries: unknown) {
    if (!Array.isArray(entries)) throw new Error("Provide a list of MCP server settings.")
    const known = new Map(this.all().map(s => [s.id, new Set(s.tools.map(t => t.name))]))
    const cleaned = new Map<string, string[]>()
    for (const entry of entries) {
      const item = record(entry)
      const serverId = typeof item.serverId === "string" ? item.serverId : ""
      if (!known.has(serverId)) continue
      const allowedTools = known.get(serverId)!
      const tools = Array.isArray(item.tools)
        ? [...new Set(item.tools.filter((t): t is string => typeof t === "string" && (allowedTools.size === 0 || allowedTools.has(t))))]
        : []
      cleaned.set(serverId, tools)
    }
    this.store.transaction(() => {
      this.store.db.prepare("DELETE FROM project_mcp_servers WHERE project_id=?").run(projectId)
      const insert = this.store.db.prepare("INSERT INTO project_mcp_servers (project_id, server_id, tools) VALUES (?, ?, ?)")
      for (const [serverId, tools] of cleaned) insert.run(projectId, serverId, JSON.stringify(tools))
    })
  }

  enabledToolsForProject(projectId: string): EnabledMcpTool[] {
    const enabled = this.projectServers(projectId)
    if (!enabled.length) return []
    const servers = new Map(this.all().map(s => [s.id, s]))
    const result: EnabledMcpTool[] = []
    for (const entry of enabled) {
      const server = servers.get(entry.serverId)
      if (!server) continue
      const allowedTools = new Set(entry.tools)
      const trusted = new Set(server.trustedReadOnlyTools)
      for (const tool of server.tools) {
        if (!allowedTools.has(tool.name)) continue
        result.push({
          relayedName: `${server.name}__${tool.name}`,
          serverId: server.id,
          serverName: server.name,
          toolName: tool.name,
          description: tool.description ?? "",
          inputSchema: tool.inputSchema ?? { type: "object", properties: {} },
          trustedReadOnly: trusted.has(tool.name),
        })
      }
    }
    return result
  }

  resolveEnabledTool(projectId: string, relayedName: string): EnabledMcpTool | undefined {
    const sep = relayedName.indexOf("__")
    if (sep <= 0) return undefined
    const serverName = relayedName.slice(0, sep).toLowerCase()
    const toolName = relayedName.slice(sep + 2)
    return this.enabledToolsForProject(projectId).find(
      tool => tool.serverName.toLowerCase() === serverName && tool.toolName === toolName,
    )
  }

  async callTool(serverId: string, toolName: string, args: Record<string, unknown>): Promise<unknown> {
    const server = this.get(serverId)
    const rt = this.state(serverId)
    // If a stdio process previously crashed, ensureClient starts a fresh one before sending.
    const client = this.ensureClient(server)
    try {
      const result = await client.callTool(toolName, args)
      rt.health = "connected"
      rt.error = undefined
      return this.redact(serverId, result)
    } catch (error) {
      if (error instanceof Error) error.message = this.redact(serverId, error.message)
      if (error instanceof McpAuthRequiredError) {
        this.save({ ...this.get(serverId), oauthRequired: true, oauthConnected: false, resourceMetadataUrl: error.resourceMetadataUrl ?? server.resourceMetadataUrl })
        rt.health = "auth_required"
        rt.error = error.message
        throw new McpCallError(error.message, false)
      }
      if (error instanceof McpCallError) throw error
      throw new McpCallError(error instanceof Error ? error.message : String(error), true)
    }
  }

  /** Replaces this server's stored secrets and sign-in tokens wherever they appear, before anything is saved or relayed. */
  private redact<T>(serverId: string, value: T): T {
    const token = this.readOAuth(serverId)
    const known = [...Object.values(this.readSecrets(serverId)), token?.accessToken, token?.refreshToken]
      .filter((secret): secret is string => typeof secret === "string" && secret.length >= 4)
    if (!known.length) return value
    const clean = (text: string) => known.reduce((acc, secret) => acc.replaceAll(secret, "[redacted]"), text)
    if (typeof value === "string") return clean(value) as T
    const text = JSON.stringify(value)
    return text === undefined ? value : JSON.parse(clean(text)) as T
  }

  close() {
    for (const id of [...this.runtime.keys()]) this.stopRuntime(id)
    this.runtime.clear()
  }
}
