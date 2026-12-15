// App connections supplied through Composio. The hub owns the key, account IDs, and tool snapshots.

export type AppKeyStatus = {
  configured: boolean
  source?: "environment" | "keychain"
  error?: string
}

export type AppCatalogEntry = {
  slug: string
  name: string
  description: string
  icon?: string
  categories: string[]
  auth: "none" | "oauth" | "managed"
  /** Set when sign-in may need an OAuth app configured in Composio. Connect stays available. */
  authNote?: string
}

export type AppCatalog = {
  items: AppCatalogEntry[]
  fetchedAt?: number
  stale: boolean
  error?: string
}

export type AppConnectionStatus = "pending" | "connected" | "reconnect" | "failed"

export type AppConnectionView = {
  id: string
  toolkitSlug: string
  name: string
  icon?: string
  status: AppConnectionStatus
  identity?: { name?: string; email?: string }
  /** The user's name for this account. */
  label?: string
  error?: string
  toolCount: number
  createdAt: number
  /** Present while hosted sign-in is pending. Open it on the desktop. */
  authorizationUrl?: string
}

export type SkillView = { name: string; description: string; /** Folder relative to the source checkout. */ path: string }

export type PluginView = {
  name: string
  description: string
  skills: SkillView[]
  unavailableReason?: string
}

export type PluginSourceView = {
  id: string
  url: string
  name: string
  fetchedAt?: number
  error?: string
  updating: boolean
  /** `key` is `<sourceId>:<plugin name>`, used for project enablement. */
  plugins: (PluginView & { key: string })[]
}

import type { ProjectMcpServer } from "./mcp.ts"

/** `defaults` maps an app slug to the project's default connection for it. Hubs started before defaults existed omit it. */
export type ProjectPlugins = { connectionIds: string[]; pluginKeys: string[]; defaults?: Record<string, string>; mcpServers?: ProjectMcpServer[] }
