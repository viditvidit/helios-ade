// Composio REST client. The Platform key stays in the hub; agents and child processes never receive it.
import { createHash } from "node:crypto"
import { SshPasswords } from "./sshPasswords.ts"

const base = "https://backend.composio.dev/api/v3.1"
// Read once and remove, so terminals, Git, and agent processes spawned by the hub cannot inherit it.
const environmentKey = process.env.COMPOSIO_API_KEY?.trim() || undefined
delete process.env.COMPOSIO_API_KEY

export class ComposioError extends Error {
  readonly code: string
  readonly uncertain: boolean
  readonly response?: unknown
  constructor(message: string, code: string, uncertain = false, response?: unknown) {
    super(message)
    this.code = code; this.uncertain = uncertain; this.response = response
  }
}

export type ToolRecord = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  readOnly: boolean
  version: string
  noAuth: boolean
  capabilityId: string
}

type Query = Record<string, string | number | undefined>
type Page<T> = { items?: T[]; next_cursor?: string | null }
const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}

export class Composio {
  private vault: SshPasswords
  constructor(hubId: string) { this.vault = new SshPasswords(hubId, "composio") }

  keySource(): "environment" | "keychain" | undefined {
    return environmentKey ? "environment" : this.vault.read("platform-key") ? "keychain" : undefined
  }
  private key() {
    const key = environmentKey ?? this.vault.read("platform-key")
    if (!key) throw new ComposioError("Add a Composio Platform API key in Settings to connect apps.", "composio_not_configured")
    return key
  }
  /** Changes when the key changes; accounts created under another key need reconnecting. */
  generation() { return createHash("sha256").update(this.key()).digest("hex") }

  async saveKey(key: string) {
    if (environmentKey) throw new ComposioError("COMPOSIO_API_KEY is set for this hub. Change it in the hub environment.", "composio_key_managed")
    validKey(key)
    await this.request("GET", "/toolkits", { limit: 1 }, undefined, key)
    this.vault.save("platform-key", key)
  }
  removeKey() {
    if (environmentKey) throw new ComposioError("COMPOSIO_API_KEY is set for this hub. Remove it from the hub environment.", "composio_key_managed")
    this.vault.remove("platform-key")
  }

  async request<T>(method: "GET" | "POST" | "DELETE", path: string, query?: Query, body?: unknown, key = this.key()): Promise<T> {
    validKey(key)
    const url = new URL(base + path)
    for (const [name, value] of Object.entries(query ?? {})) if (value !== undefined) url.searchParams.set(name, String(value))
    let response: Response
    try {
      response = await fetch(url, { method, signal: AbortSignal.timeout(30_000),
        headers: { "x-api-key": key, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body) })
    } catch {
      // The request may have reached Composio before the connection failed.
      throw new ComposioError("The integration service is unreachable. Check the network and try again.", "composio_unavailable", method !== "GET")
    }
    const text = await response.text()
    let data: unknown = text
    try { data = text ? JSON.parse(text) : undefined } catch { /* Keep the raw body for the receipt. */ }
    if (response.ok) return data as T
    const status = response.status
    const failure = record(data), nested = record(failure.error)
    // Composio explains rejected requests in its error body; show that instead of a generic message.
    const detail = [nested.message, failure.message, typeof failure.error === "string" ? failure.error : undefined]
      .find((value): value is string => typeof value === "string" && value.trim().length > 0)?.trim().slice(0, 300)
    throw new ComposioError(status === 401 || status === 403
      ? "Composio rejected the Platform API key. Check the key and its project permissions."
      : status === 404 ? "Composio could not find this item." : `Composio rejected the request${detail ? `: ${detail}` : ". Check the account and try again."}`,
    `composio_${status}`, method !== "GET" && (status >= 500 || status === 408), { status, body: data })
  }

  async pages<T>(path: string, query: Query) {
    const items: T[] = []
    const seen = new Set<string>()
    let cursor: string | undefined
    while (true) {
      const page = await this.request<Page<T>>("GET", path, { ...query, cursor })
      items.push(...(page.items ?? []))
      cursor = page.next_cursor ?? undefined
      if (!cursor) return items
      if (seen.has(cursor)) throw new ComposioError("Composio returned an invalid page cursor.", "composio_cursor")
      seen.add(cursor)
    }
  }

  /** Every current action in a toolkit, pinned to its concrete version. */
  async tools(toolkit: string) {
    const items = await this.pages<Record<string, unknown>>("/tools", { toolkit_slug: toolkit, toolkit_versions: "latest", limit: 1000 })
    return items.filter(item => !item.is_deprecated && record(item.toolkit).slug === toolkit && !String(item.slug).startsWith("COMPOSIO_")).map(toolRecord)
  }
  async tool(slug: string, version: string) {
    return toolRecord(await this.request<Record<string, unknown>>("GET", `/tools/${encodeURIComponent(slug)}`, { toolkit_versions: version }))
  }
  account(id: string) { return this.request<Record<string, unknown>>("GET", `/connected_accounts/${encodeURIComponent(id)}`) }
  async deleteAccount(id: string) {
    try { await this.request("DELETE", `/connected_accounts/${encodeURIComponent(id)}`) }
    catch (error) { if (!(error instanceof ComposioError && error.code === "composio_404")) throw error }
  }
  /** Starts hosted sign-in for one toolkit with Composio-managed authentication. */
  async link(userId: string, toolkit: string) {
    const session = await this.request<{ session_id?: string }>("POST", "/tool_router/session", undefined, {
      // This session only starts sign-in; actions run through tools/execute pinned to the saved account.
      // The API takes objects here, as Composio's SDK sends them. Multi-account lets one user add several accounts for an app.
      user_id: userId, toolkits: { enable: [toolkit] }, manage_connections: { enable: false }, multi_account: { enable: true } })
    if (!session.session_id) throw new ComposioError("Composio did not start a sign-in session.", "composio_session")
    const link = await this.request<{ connected_account_id?: string; redirect_url?: string }>("POST",
      `/tool_router/session/${encodeURIComponent(session.session_id)}/link`, undefined, { toolkit })
    if (!link.connected_account_id) throw new ComposioError("Composio did not create a sign-in attempt.", "composio_link")
    return { accountId: link.connected_account_id, url: link.redirect_url && /^https:\/\//.test(link.redirect_url) ? link.redirect_url : undefined }
  }
  execute(slug: string, input: { arguments: unknown; userId: string; accountId?: string; version: string }) {
    return this.request<{ successful?: boolean; data?: unknown; error?: string | null }>("POST", `/tools/execute/${encodeURIComponent(slug)}`, undefined, {
      arguments: input.arguments, user_id: input.userId, version: input.version,
      ...(input.accountId ? { connected_account_id: input.accountId } : {}) })
  }
  /** Public profile labels only. The account state holds credentials and is never stored. */
  async identity(toolkit: string, account: Record<string, unknown>, userId: string) {
    const label = record(record(account.state).val).displayName
    let identity: { name?: string; email?: string } | undefined = typeof label === "string" ? { name: label } : undefined
    try {
      const details = await this.request<Record<string, unknown>>("GET", `/toolkits/${encodeURIComponent(toolkit)}`)
      if (typeof details.get_current_user_endpoint !== "string" || details.get_current_user_endpoint_method !== "GET") return identity
      const profile = await this.request<{ status?: number; data?: unknown }>("POST", "/tools/execute/proxy", undefined, {
        endpoint: details.get_current_user_endpoint, method: "GET", connected_account_id: account.id, user_id: userId })
      const value = record(profile.data)
      if (profile.status !== 200) return identity
      const email = [value.emailAddress, value.email].find(item => typeof item === "string") as string | undefined
      const name = [value.login, value.name, email].find(item => typeof item === "string") as string | undefined
      if (name || email) identity = { ...(name && { name }), ...(email && { email }) }
    } catch { /* Labels are optional. Never infer an email address from a display name. */ }
    return identity
  }
}

function validKey(key: string) {
  if (key.startsWith("ck_")) throw new ComposioError("This is a personal Connect key. Use a Composio Platform project API key.", "composio_wrong_key_type")
  if (!key.trim() || /\s/.test(key)) throw new ComposioError("Enter a Composio Platform API key.", "composio_not_configured")
}

export function capabilityId(tool: Pick<ToolRecord, "name" | "version" | "inputSchema" | "readOnly" | "noAuth">) {
  return createHash("sha256").update(JSON.stringify([tool.name, tool.version, tool.inputSchema, tool.readOnly, tool.noAuth])).digest("hex")
}

function toolRecord(item: Record<string, unknown>): ToolRecord {
  const tool = {
    name: String(item.slug), description: String(item.description ?? "").slice(0, 4_000),
    inputSchema: record(item.input_parameters), readOnly: Array.isArray(item.tags) && item.tags.includes("readOnlyHint"),
    version: String(item.version ?? ""), noAuth: item.no_auth === true,
  }
  return { ...tool, capabilityId: capabilityId(tool) }
}

export function catalogEntry(item: Record<string, unknown>) {
  const meta = record(item.meta)
  const schemes = Array.isArray(item.auth_schemes) ? item.auth_schemes : []
  const managed = Array.isArray(item.composio_managed_auth_schemes) ? item.composio_managed_auth_schemes : []
  const icon = typeof meta.logo === "string" && meta.logo.startsWith("https://") ? meta.logo : undefined
  return {
    slug: String(item.slug), name: String(item.name ?? item.slug), description: String(meta.description ?? ""), ...(icon && { icon }),
    categories: (Array.isArray(meta.categories) ? meta.categories : []).map(category => String(record(category).name ?? "")).filter(Boolean),
    auth: item.no_auth === true ? "none" as const : schemes.includes("OAUTH2") ? "oauth" as const : "managed" as const,
    // Like Atom, only OAuth without a Composio-provided OAuth app may need setup; API-key apps collect the key at sign-in.
    // This is a note, not a block: Composio's own error explains a sign-in it cannot start.
    ...(item.no_auth !== true && schemes.includes("OAUTH2") && !managed.includes("OAUTH2") && { authNote: "This app may need its own OAuth app configured in Composio before sign-in works." }),
  }
}
