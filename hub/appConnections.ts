// User app accounts connected through Composio, with the catalog cache and pinned tool snapshots.
import { randomUUID } from "node:crypto"
import type { Store } from "./store.ts"
import { Composio, ComposioError, catalogEntry } from "./composio.ts"
import type { ToolRecord } from "./composio.ts"
import { AppLogos } from "./appLogos.ts"
import { promptLiterals } from "../src/shared/promptLiterals.ts"
import { join } from "node:path"
import type { AppCatalog, AppCatalogEntry, AppConnectionStatus, AppConnectionView, AppKeyStatus } from "../src/shared/apps.ts"

type Connection = {
  id: string
  toolkitSlug: string
  name: string
  icon?: string
  status: AppConnectionStatus
  accountId?: string
  generation: string
  identity?: { name?: string; email?: string }
  error?: string
  tools: ToolRecord[]
  createdAt: number
  authorizationUrl?: string
  expiresAt?: number
  /** The unusable account a reconnect replaces, removed once the new one is active. */
  previousAccountId?: string
  /** Cancelling a reconnect keeps the connection and its project enablement. */
  reconnect?: boolean
  /** The user's name for this account, shown before its email. */
  label?: string
}

const CATALOG_TTL = 86_400_000
const SIGN_IN_WINDOW = 10 * 60_000
const ENDED = new Set(["FAILED", "EXPIRED", "INACTIVE", "REVOKED"])
/** The user's name for the account, its email or name, or its position among the app's accounts, so accounts stay distinguishable. */
function accountLabel(connection: Connection, connections: Connection[]) {
  const peers = connections.filter(other => other.toolkitSlug === connection.toolkitSlug).sort((a, b) => a.createdAt - b.createdAt)
  return connection.label ?? connection.identity?.email ?? connection.identity?.name ?? `Account ${peers.findIndex(other => other.id === connection.id) + 1}`
}
const mentionPattern = /(?<!\S)@app:([a-z0-9_-]{1,80})(?=\s|$|[.,;:!?)])/gi
export const mentionedApps = (prompt: string) => {
  const literal = promptLiterals(prompt)
  return [...new Set([...prompt.matchAll(mentionPattern)].filter(match => !literal(match.index)).map(match => match[1].toLowerCase()))]
}
const message = (error: unknown) => error instanceof Error ? error.message : String(error)

export class AppConnections {
  readonly composio: Composio
  private polls = new Map<string, AbortController>()
  readonly logos: AppLogos
  private icons?: Map<string, AppCatalogEntry>
  private store: Store
  constructor(store: Store) {
    this.store = store
    this.composio = new Composio(store.hubId)
    // Only URLs from the saved catalog or saved connections are fetched.
    this.logos = new AppLogos(join(store.artifacts, "..", "app-logos"), slug => this.catalogMap().get(slug)?.icon ?? this.all().find(connection => connection.toolkitSlug === slug)?.icon)
    store.db.exec(`CREATE TABLE IF NOT EXISTS app_connections (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS app_catalog (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL, fetched_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS project_apps (project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        connection_id TEXT NOT NULL REFERENCES app_connections(id) ON DELETE CASCADE, PRIMARY KEY (project_id, connection_id));
      CREATE TABLE IF NOT EXISTS project_app_defaults (project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, toolkit_slug TEXT NOT NULL,
        connection_id TEXT NOT NULL REFERENCES app_connections(id) ON DELETE CASCADE, PRIMARY KEY (project_id, toolkit_slug));`)
    // A restart interrupts sign-in polling. Resume it until the attempt's own deadline.
    for (const connection of this.all()) if (connection.status === "pending") this.poll(connection.id)
  }

  /** One Composio user per hub. Never accept a user ID from a request or model. */
  private userId() {
    this.store.db.prepare("INSERT OR IGNORE INTO metadata VALUES ('composio_user_id', ?)").run(`helios_${randomUUID()}`)
    return String(this.store.db.prepare("SELECT value FROM metadata WHERE key='composio_user_id'").get()!.value)
  }
  private all() {
    return this.store.db.prepare("SELECT data FROM app_connections").all().map(row => JSON.parse(String(row.data)) as Connection)
  }
  private get(id: string) {
    const row = this.store.db.prepare("SELECT data FROM app_connections WHERE id=?").get(id)
    if (!row) throw new Error("This app connection no longer exists.")
    return JSON.parse(String(row.data)) as Connection
  }
  private save(connection: Connection) {
    this.store.db.prepare("INSERT INTO app_connections VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data=excluded.data").run(connection.id, JSON.stringify(connection))
  }
  private view(connection: Connection, generation?: string): AppConnectionView {
    const stale = connection.status === "connected" && generation !== undefined && connection.generation !== generation
    return { id: connection.id, toolkitSlug: connection.toolkitSlug, name: connection.name, ...(connection.icon && { icon: connection.icon }),
      status: stale ? "reconnect" : connection.status, ...(connection.identity && { identity: connection.identity }), ...(connection.label && { label: connection.label }),
      ...(stale ? { error: "The Composio key changed. Reconnect this account." } : connection.error && { error: connection.error }),
      toolCount: connection.tools.length, createdAt: connection.createdAt,
      ...(connection.status === "pending" && connection.authorizationUrl && { authorizationUrl: connection.authorizationUrl }) }
  }

  private catalogMap() {
    if (!this.icons) {
      const row = this.store.db.prepare("SELECT data FROM app_catalog WHERE id=1").get()
      this.icons = new Map((row ? JSON.parse(String(row.data)) as AppCatalogEntry[] : []).map(item => [item.slug, item]))
    }
    return this.icons
  }
  /** Catalog names for app slugs, so mentions can show the app's name. */
  names(slugs: unknown) {
    const names: Record<string, string> = {}
    if (!Array.isArray(slugs)) return names
    for (const slug of slugs) {
      const name = typeof slug === "string" ? this.catalogMap().get(slug)?.name ?? this.all().find(connection => connection.toolkitSlug === slug)?.name : undefined
      if (name) names[slug] = name
    }
    return names
  }

  /** Names one account so several accounts for an app can be told apart. An empty label restores the default. */
  rename(id: unknown, label: unknown) {
    if (typeof label !== "string") throw new Error("Enter a name for this account.")
    const name = label.trim().replace(/\s+/g, " ")
    if (name.length > 60) throw new Error("Use 60 characters or fewer.")
    const connection = this.get(String(id))
    this.save({ ...connection, label: name || undefined })
    return this.list()
  }

  keyStatus(): AppKeyStatus {
    try {
      const source = this.composio.keySource()
      return { configured: Boolean(source), ...(source && { source }) }
    }
    catch (error) { return { configured: false, error: message(error) } }
  }
  async saveKey(key: unknown) {
    if (typeof key !== "string") throw new Error("Enter a Composio Platform API key.")
    await this.composio.saveKey(key.trim())
    return this.keyStatus()
  }
  removeKey() { this.composio.removeKey(); return this.keyStatus() }

  async catalog(query = "", refresh = false): Promise<AppCatalog> {
    const row = this.store.db.prepare("SELECT data, fetched_at FROM app_catalog WHERE id=1").get()
    const cached = row ? { items: JSON.parse(String(row.data)) as AppCatalogEntry[], fetchedAt: Number(row.fetched_at) } : undefined
    const matches = (items: AppCatalogEntry[]) => !query ? items : items.filter(item =>
      `${item.name} ${item.slug} ${item.description} ${item.categories.join(" ")}`.toLowerCase().includes(query.toLowerCase()))
    // Catalogs saved before authNote replaced the old blocking flag are refreshed once.
    if (cached && !refresh && Date.now() - cached.fetchedAt < CATALOG_TTL && !cached.items.some(item => "unavailableReason" in item)) return { items: matches(cached.items), fetchedAt: cached.fetchedAt, stale: false }
    try {
      const items = (await this.composio.pages<Record<string, unknown>>("/toolkits", { limit: 1000, sort_by: "usage" })).map(catalogEntry)
      const fetchedAt = Date.now()
      this.store.db.prepare("INSERT INTO app_catalog VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET data=excluded.data, fetched_at=excluded.fetched_at").run(JSON.stringify(items), fetchedAt)
      this.icons = undefined
      this.logos.warm(items.map(item => item.slug))
      return { items: matches(items), fetchedAt, stale: false }
    } catch (error) {
      if (!cached) throw error
      return { items: matches(cached.items), fetchedAt: cached.fetchedAt, stale: true, error: message(error) }
    }
  }

  list() {
    let generation: string | undefined
    try { generation = this.composio.generation() } catch { /* Without a key, saved status is all we can show. */ }
    return this.all().sort((a, b) => a.createdAt - b.createdAt).map(connection => this.view(connection, generation))
  }

  /** Rechecks saved accounts with Composio. A missing or inactive account needs reconnecting. */
  async check() {
    const generation = this.composio.generation()
    for (const connection of this.all()) {
      if (connection.status !== "connected" || !connection.accountId || connection.generation !== generation) continue
      try { await this.activeAccount(connection) }
      catch (error) {
        if (!(error instanceof ComposioError) || error.code !== "app_account_inactive") continue
        this.save({ ...connection, status: "reconnect", error: error.message })
      }
    }
    return this.list()
  }

  /** Reconnecting keeps the connection ID, so projects that enabled it keep access. */
  async connect(toolkitSlug: unknown, reconnectId?: unknown) {
    const existing = reconnectId === undefined ? undefined : this.get(String(reconnectId))
    if (existing) {
      if (this.view(existing, this.composio.generation()).status === "connected" || existing.status === "pending") throw new Error("This account is already connected or signing in.")
      toolkitSlug = existing.toolkitSlug
    }
    if (typeof toolkitSlug !== "string" || !/^[a-z0-9_-]{1,80}$/i.test(toolkitSlug)) throw new Error("Choose an app to connect.")
    const entry = (await this.catalog()).items.find(item => item.slug === toolkitSlug)
    const tools = await this.composio.tools(toolkitSlug)
    if (!tools.length) throw new Error("This app has no supported actions.")
    const generation = this.composio.generation()
    const connection: Connection = { id: existing?.id ?? randomUUID(), toolkitSlug, name: entry?.name ?? existing?.name ?? toolkitSlug,
      ...((entry?.icon ?? existing?.icon) && { icon: entry?.icon ?? existing?.icon }), status: "connected", generation, tools, createdAt: existing?.createdAt ?? Date.now(),
      ...(existing && { reconnect: true }), ...(existing?.accountId && existing.generation === generation && { previousAccountId: existing.accountId }) }
    if (tools.every(tool => tool.noAuth)) { this.save(connection); return this.view(connection) }
    const attempt = await this.composio.link(this.userId(), toolkitSlug)
    // Save the attempt before returning its URL, so a restart can finish or cancel it.
    Object.assign(connection, { status: "pending", accountId: attempt.accountId, authorizationUrl: attempt.url, expiresAt: Date.now() + SIGN_IN_WINDOW })
    this.save(connection)
    this.poll(connection.id)
    return this.view(connection)
  }

  async cancel(id: unknown) {
    const connection = this.get(String(id))
    if (connection.status !== "pending") throw new Error("This sign-in has already finished.")
    this.polls.get(connection.id)?.abort()
    if (connection.accountId) await this.composio.deleteAccount(connection.accountId)
    if (connection.reconnect) this.finish({ ...connection, accountId: connection.previousAccountId, previousAccountId: undefined }, "failed", "Reconnect was cancelled.")
    else this.store.db.prepare("DELETE FROM app_connections WHERE id=?").run(connection.id)
    return this.list()
  }

  async disconnect(id: unknown) {
    const connection = this.get(String(id))
    this.polls.get(connection.id)?.abort()
    // An account made under another key belongs to that Composio project; leave it there.
    let generation: string | undefined
    try { generation = this.composio.generation() } catch { /* Disconnect locally without a key. */ }
    if (connection.generation === generation) for (const account of [connection.accountId, connection.previousAccountId]) if (account) await this.composio.deleteAccount(account)
    this.store.db.prepare("DELETE FROM app_connections WHERE id=?").run(connection.id)
    return this.list()
  }

  close() {
    for (const controller of this.polls.values()) controller.abort()
    this.polls.clear()
  }

  private poll(id: string) {
    if (this.polls.has(id)) return
    const controller = new AbortController()
    this.polls.set(id, controller)
    void (async () => {
      try {
        while (!controller.signal.aborted) {
          const connection = this.get(id)
          if (connection.status !== "pending" || !connection.accountId) return
          if (Date.now() > (connection.expiresAt ?? 0)) { this.finish(connection, "failed", "Sign-in expired. Connect the app again."); return }
          let account: Record<string, unknown> | undefined
          try { account = await this.composio.account(connection.accountId) }
          catch (error) {
            if (error instanceof ComposioError && error.code === "composio_404") { this.finish(connection, "failed", "Sign-in was cancelled or expired."); return }
          }
          if (controller.signal.aborted) return
          if (account?.status === "ACTIVE") {
            if (!this.ownAccount(connection, account)) { this.finish(connection, "failed", "Composio returned a different account."); return }
            // Two rows for one Composio account would let removing either one break the other.
            if (this.all().some(other => other.id !== id && other.accountId === connection.accountId)) {
              this.finish({ ...connection, accountId: undefined }, "failed", "This account is already connected. Sign in with a different account to add another.")
              return
            }
            const identity = await this.composio.identity(connection.toolkitSlug, account, this.userId())
            if (controller.signal.aborted) return
            const previous = this.get(id).previousAccountId
            this.save({ ...this.get(id), status: "connected", ...(identity && { identity }), authorizationUrl: undefined, expiresAt: undefined, error: undefined, previousAccountId: undefined, reconnect: undefined })
            if (previous && previous !== connection.accountId) await this.composio.deleteAccount(previous).catch(() => {})
            return
          }
          if (ENDED.has(String(account?.status))) { this.finish(connection, "failed", "Sign-in failed. Connect the app again."); return }
          await new Promise<void>(resolve => {
            const onAbort = () => { clearTimeout(timer); resolve() }
            const timer = setTimeout(() => { controller.signal.removeEventListener("abort", onAbort); resolve() }, 1500)
            timer.unref()
            controller.signal.addEventListener("abort", onAbort, { once: true })
          })
        }
      } catch { /* The record was removed. */ }
      finally { this.polls.delete(id) }
    })()
  }
  private finish(connection: Connection, status: AppConnectionStatus, error: string) {
    this.save({ ...connection, status, error, authorizationUrl: undefined, expiresAt: undefined })
  }
  private ownAccount(connection: Connection, account: Record<string, unknown>) {
    const toolkit = account.toolkit && typeof account.toolkit === "object" ? (account.toolkit as Record<string, unknown>).slug : undefined
    return account.id === connection.accountId && account.user_id === this.userId() && toolkit === connection.toolkitSlug
  }
  private async activeAccount(connection: Connection) {
    const inactive = new ComposioError("This app account is unavailable or expired. Reconnect it in Settings.", "app_account_inactive")
    let account: Record<string, unknown>
    try { account = await this.composio.account(connection.accountId!) }
    catch (error) { throw error instanceof ComposioError && error.code === "composio_404" ? inactive : error }
    if (!this.ownAccount(connection, account) || account.status !== "ACTIVE") throw inactive
  }

  /** Connections this project's agents may use. Nothing is shared with a project until the user enables it. */
  projectConnections(projectId: string) {
    return this.store.db.prepare("SELECT connection_id FROM project_apps WHERE project_id=?").all(projectId).map(row => String(row.connection_id))
  }
  setProjectConnections(projectId: string, connectionIds: unknown) {
    if (!Array.isArray(connectionIds) || !connectionIds.every(id => typeof id === "string")) throw new Error("Choose app connections.")
    const ids = [...new Set(connectionIds as string[])]
    for (const id of ids) this.get(id)
    this.store.transaction(() => {
      this.store.db.prepare("DELETE FROM project_apps WHERE project_id=?").run(projectId)
      for (const id of ids) this.store.db.prepare("INSERT INTO project_apps VALUES (?, ?)").run(projectId, id)
      // A default must stay one of the project's enabled accounts.
      this.store.db.prepare("DELETE FROM project_app_defaults WHERE project_id=? AND connection_id NOT IN (SELECT connection_id FROM project_apps WHERE project_id=?)").run(projectId, projectId)
    })
    return this.projectConnections(projectId)
  }
  /** The chosen default account for each app in a project. */
  projectDefaults(projectId: string) {
    return Object.fromEntries(this.store.db.prepare("SELECT toolkit_slug, connection_id FROM project_app_defaults WHERE project_id=?").all(projectId)
      .map(row => [String(row.toolkit_slug), String(row.connection_id)]))
  }
  setProjectDefault(projectId: string, toolkitSlug: unknown, connectionId: unknown) {
    if (typeof toolkitSlug !== "string") throw new Error("Choose an app.")
    if (connectionId === null) this.store.db.prepare("DELETE FROM project_app_defaults WHERE project_id=? AND toolkit_slug=?").run(projectId, toolkitSlug)
    else {
      const connection = this.get(String(connectionId))
      if (connection.toolkitSlug !== toolkitSlug) throw new Error("Choose an account for this app.")
      if (!this.projectConnections(projectId).includes(connection.id)) throw new Error("Turn this account on for the project before making it the default.")
      this.store.db.prepare("INSERT INTO project_app_defaults VALUES (?, ?, ?) ON CONFLICT(project_id, toolkit_slug) DO UPDATE SET connection_id=excluded.connection_id").run(projectId, toolkitSlug, connection.id)
    }
    return this.projectDefaults(projectId)
  }

  /** The project's enabled accounts. Each app's default is the project's choice, or its first enabled account. */
  access(projectId: string) {
    const all = this.all().sort((a, b) => a.createdAt - b.createdAt)
    const enabled = new Set(this.projectConnections(projectId))
    const defaults = this.projectDefaults(projectId)
    const usable = all.filter(connection => enabled.has(connection.id))
    const isDefault = (connection: Connection) => (defaults[connection.toolkitSlug] && enabled.has(defaults[connection.toolkitSlug])
      ? defaults[connection.toolkitSlug] : usable.find(other => other.toolkitSlug === connection.toolkitSlug)?.id) === connection.id
    return usable.map(connection => ({ connection, label: accountLabel(connection, all), isDefault: isDefault(connection) }))
  }

  /** Bounded discovery over the project's saved action snapshots. It never reads app content. */
  search(projectId: string, input: { query?: unknown; connectionId?: unknown; tool?: unknown }) {
    let generation: string | undefined
    try { generation = this.composio.generation() } catch { /* Report saved status without a key. */ }
    const usable = this.access(projectId).filter(({ connection }) => input.connectionId === undefined || connection.id === input.connectionId)
    const apps = usable.map(({ connection, label, isDefault }) => {
      const view = this.view(connection, generation)
      return { connectionId: view.id, app: view.name, toolkit: view.toolkitSlug, account: label, status: view.status,
        ...(isDefault && { default: true }), ...(view.error && { error: view.error }) }
    })
    if (!usable.length) return { apps, tools: [], note: "No apps are enabled for this project. Ask the user to turn apps on in the project's Apps tab." }
    const words = typeof input.query === "string" ? input.query.toLowerCase().split(/[^a-z0-9]+/).filter(word => word.length > 1) : []
    const matches = usable.flatMap(({ connection }) => connection.tools.map(tool => {
      const text = `${tool.name} ${tool.description}`.toLowerCase()
      const score = tool.name === input.tool ? 1_000 : words.reduce((total, word) => total + (tool.name.toLowerCase().includes(word) ? 3 : text.includes(word) ? 1 : 0), 0)
      return { connection, tool, score }
    })).filter(match => input.tool ? match.tool.name === input.tool : !words.length || match.score > 0)
      .sort((a, b) => b.score - a.score).slice(0, 25)
    return { apps, ...(new Set(apps.map(app => app.toolkit)).size < apps.length && { accounts: "Use each app's default account unless the user names another." }),
      tools: matches.map(({ connection, tool }, index) => ({ connectionId: connection.id, tool: tool.name, readOnly: tool.readOnly,
        description: tool.description.slice(0, index < 8 ? 1_200 : 240), ...(index < 8 && { inputSchema: tool.inputSchema }) })),
      ...(matches.length === 25 && { note: "More actions match. Narrow the query, or pass tool for an exact schema." }) }
  }
  /** Connected apps enabled for a project, one entry per app, for composer `@app:` mentions. */
  mentionable(projectId: string) {
    const apps = new Map<string, { slug: string; name: string; accounts: string[]; defaultAccount?: string }>()
    for (const { connection, label, isDefault } of this.access(projectId)) {
      if (connection.status !== "connected") continue
      const app = apps.get(connection.toolkitSlug) ?? { slug: connection.toolkitSlug, name: connection.name, accounts: [] }
      app.accounts.push(label)
      if (isDefault) app.defaultAccount = label
      apps.set(connection.toolkitSlug, app)
    }
    return [...apps.values()].sort((a, b) => a.name.localeCompare(b.name))
  }
  /** Tells the agent which accounts an `@app:` mention refers to, and which one is the project's default. Mentions grant nothing beyond project enablement. */
  mentionContext(projectId: string, prompt: string) {
    const slugs = mentionedApps(prompt)
    if (!slugs.length) return ""
    const access = this.access(projectId)
    const lines = slugs.map(slug => {
      const entries = access.filter(entry => entry.connection.toolkitSlug === slug)
      const connected = entries.filter(entry => entry.connection.status === "connected")
      if (!entries.length) return `- @app:${slug}: not enabled for this project. Ask the user to turn it on in the project's Apps tab.`
      if (!connected.length) return `- @app:${slug} (${entries[0].connection.name}): needs reconnecting. Ask the user to reconnect it on the Apps page.`
      const preferred = connected.find(entry => entry.isDefault) ?? (connected.length === 1 ? connected[0] : undefined)
      const others = connected.filter(entry => entry !== preferred)
      return `- @app:${slug} (${connected[0].connection.name}): ` +
        (preferred ? `default connectionId ${preferred.connection.id} (${preferred.label})` : "no default, ask which account to use") +
        (others.length ? `; other accounts ${others.map(entry => `connectionId ${entry.connection.id} (${entry.label})`).join(", ")}` : "")
    })
    return `The user mentioned these apps. Use them with helios_apps_search and helios_apps_execute. Use the default account unless the user names another:\n${lines.join("\n")}`
  }

  /** The saved action, for approval decisions before anything is sent. */
  action(id: string, slug: string) {
    const connection = this.get(id)
    const tool = connection.tools.find(item => item.name === slug)
    if (!tool) throw new ComposioError("This action is not available on the connected account.", "app_tool_unknown")
    return { connection: this.view(connection), tool }
  }

  /** Runs one saved action on its pinned account and version. Callers check run access first. */
  async execute(id: string, slug: string, args: unknown) {
    const connection = this.get(id)
    const tool = connection.tools.find(item => item.name === slug)
    if (!tool) throw new ComposioError("This action is not available on the connected account.", "app_tool_unknown")
    if (connection.status !== "connected" || connection.generation !== this.composio.generation()) {
      throw new ComposioError("Reconnect this app account in Settings before using it.", "app_account_inactive")
    }
    if (!tool.version || tool.version === "latest") throw new ComposioError("This action has no saved version. Reconnect the app to refresh it.", "app_tool_version")
    // Nothing has been sent to the app yet, so these checks are never uncertain.
    const live = await this.composio.tool(slug, tool.version)
    if (live.capabilityId !== tool.capabilityId) throw new ComposioError("The saved action definition changed. Reconnect the app to review it again.", "app_tool_changed")
    if (connection.accountId) await this.activeAccount(connection)
    const result = await this.composio.execute(slug, { arguments: args ?? {}, userId: this.userId(), accountId: connection.accountId, version: tool.version })
    if (!result.successful) {
      throw new ComposioError(result.error || "The app rejected or failed the action.", "app_action_failed", !tool.readOnly, result)
    }
    return { connectionId: id, tool: slug, readOnly: tool.readOnly, data: result.data }
  }
}
