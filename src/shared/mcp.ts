// Shared MCP servers configured on the coordinating hub and relayed to local and device agents.

export type McpTransport = "stdio" | "http"

export type McpHealth = "idle" | "starting" | "connected" | "error" | "auth_required"

export type McpToolView = {
  name: string
  description?: string
  inputSchema?: Record<string, unknown>
  /** Advisory hint reported by the MCP server. Only `trustedReadOnly` skips write approvals. */
  readOnlyHint?: boolean
  /** Explicitly marked trusted read-only by the user in Apps → MCP. */
  trustedReadOnly: boolean
}

export type McpOAuthStatus = {
  required: boolean
  connected: boolean
  pending?: boolean
  authorizationUrl?: string
  expiresAt?: number
}

export type McpServerView = {
  id: string
  /** Editable short name used as the `<server>__<tool>` prefix. */
  name: string
  transport: McpTransport
  command?: string
  args?: string[]
  /** Non-secret environment variables for stdio servers. */
  env?: Record<string, string>
  /** Names of secret environment variables kept in the hub OS credential store. */
  secretEnvKeys: string[]
  url?: string
  oauth?: McpOAuthStatus
  health: McpHealth
  error?: string
  /** Owning computer; shared MCP servers always run on the coordinating hub. */
  host: "hub"
  tools: McpToolView[]
  lastCheckedAt?: number
  createdAt: number
}

export type McpDiscoveredServer = {
  key: string
  /** Label of the installed agent configuration where this entry was found. */
  source: string
  sourcePath: string
  name: string
  transport: McpTransport
  command?: string
  args?: string[]
  /** Non-secret environment variables only. Secret values are never copied from native configs. */
  env?: Record<string, string>
  /** Secret environment variable names detected in the native config (values omitted). */
  secretEnvKeys: string[]
  url?: string
  alreadyImported: boolean
}

export type ProjectMcpServer = {
  serverId: string
  /** Enabled tool names on this server for the project. */
  tools: string[]
}

const SERVER_NAME_PATTERN = /^[a-z0-9][a-z0-9_-]{0,39}$/i

export function validMcpServerName(name: string): boolean {
  return SERVER_NAME_PATTERN.test(name) && !name.includes("__")
}

export function sanitizeMcpServerName(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/__+/g, "-").replace(/^[^a-z0-9]+/, "").slice(0, 40)
  return cleaned || "mcp-server"
}

/** Names that usually hold credentials; such values belong in the OS credential store. */
export const secretName = /(?:key|token|secret|pass|pwd|auth|bearer|cred|cookie|private|signature|cert)/i
