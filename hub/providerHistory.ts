import { createHash, randomUUID } from "node:crypto"
import { realpath, stat } from "node:fs/promises"
import { isAbsolute } from "node:path"
import { AcpAgent, isAcp } from "./acpAgent.ts"
import { record, records, string } from "./acp.ts"
import { CodexImporter } from "./codexImport.ts"
import type { Runtime } from "./runtime.ts"
import { Conflict } from "./store.ts"
import type { Store } from "./store.ts"
import { accountDevice } from "../src/shared/devices.ts"
import type { ImportCandidate, SourceChat } from "../src/shared/imports.ts"
import type { SavedTurn } from "../src/shared/hub.ts"
import type { AccountView } from "../src/shared/runtime.ts"

const identity = (...parts: string[]) => createHash("sha256").update(parts.join("\0")).digest("hex")

export class ProviderHistory {
  private store: Store
  private runtime: Runtime
  private codex = new CodexImporter()

  constructor(store: Store, runtime: Runtime) {
    this.store = store
    this.runtime = runtime
    store.db.exec("CREATE TABLE IF NOT EXISTS provider_source_transcripts(thread_id TEXT PRIMARY KEY,artifact TEXT NOT NULL)")
  }

  private account(id: unknown) {
    const account = this.runtime.accounts().find(account => account.id === id)
    if (!account) throw new Error("The source account is unavailable")
    return account
  }

  private async agent(account: AccountView) {
    if (!isAcp(account)) throw new Error("Select an ACP account")
    const { binary, cwd, env } = await this.runtime.agentSetup.prepare(account)
    const agent = new AcpAgent(account, binary, cwd, env, () => {})
    try { await agent.initialize(this.runtime.agentSetup.authMethod(account)); return agent }
    catch (error) { await agent.close(); throw error }
  }

  async discover(accountId: unknown, directory?: string): Promise<{ home: string; chats: ImportCandidate[]; truncated?: boolean }> {
    const account = this.account(accountId)
    const owned = new Set(this.store.db.prepare("SELECT native_id FROM orchestration_provider_threads p JOIN threads t ON t.id=p.thread_id WHERE p.account_id=?").all(account.id).map(row => row.native_id))
    if (!isAcp(account)) {
      const home = await realpath(account.home)
      const { conversations } = await this.codex.discover(home)
      const matching = conversations.filter(chat => !owned.has(chat.nativeId) && (!directory || chat.directory === directory))
      return { home, chats: matching.slice(0, 500), truncated: matching.length > 500 }
    }
    const agent = await this.agent(account)
    try {
      const chats: ImportCandidate[] = []
      const cursors = new Set<string>()
      let cursor: string | undefined, truncated = false
      for (let index = 0; index < 5; index++) {
        const page = await agent.historyPage(directory, cursor)
        for (const entry of records(page.sessions).slice(0, 200)) {
          const id = string(entry.sessionId), cwd = string(entry.cwd)
          if (!id || id.length > 4096 || !cwd || !isAbsolute(cwd) || owned.has(id)) continue
          const updatedAt = typeof entry.updatedAt === "string" ? Date.parse(entry.updatedAt) : Number(entry.updatedAt ?? 0)
          chats.push({ key: identity(account.id, id), nativeId: id, title: (string(entry.title) || "Agent conversation").slice(0, 200), directory: cwd,
            updatedAt: Number.isFinite(updatedAt) && updatedAt >= 0 ? updatedAt : 0, continuation: "history-only", gaps: [] })
        }
        cursor = string(page.nextCursor)
        if (!cursor || cursors.has(cursor)) break
        cursors.add(cursor)
        truncated = index === 4
      }
      return { home: account.home, chats, truncated }
    } finally { await agent.close() }
  }

  async replay(accountId: unknown, cwd: string, nativeId: string): Promise<SourceChat> {
    if (typeof cwd !== "string" || !isAbsolute(cwd) || typeof nativeId !== "string" || !nativeId || nativeId.length > 4096) throw new Error("Invalid ACP source")
    const account = this.account(accountId)
    if (this.store.db.prepare("SELECT 1 FROM orchestration_provider_threads WHERE account_id=? AND native_id=?").get(account.id, nativeId)) throw new Error("Open the managed Helios chat for this session")
    if (!isAcp(account)) {
      const home = await realpath(account.home)
      const found = (await this.codex.discover(home)).conversations.find(chat => chat.nativeId === nativeId)
      if (!found) throw new Error("This chat is no longer available in Codex")
      const { turns, gaps } = await this.codex.read(home, found.key)
      return { turns, gaps }
    }
    const agent = await this.agent(account)
    const turns: SavedTurn[] = []
    let size = 0
    let current: SavedTurn | undefined
    let userChunk = false
    try {
      await agent.replayHistory(await realpath(cwd), nativeId, message => {
        if (message.method !== "session/update") return
        const params = record(message.params)
        if (params.sessionId !== nativeId) return
        const update = record(params.update)
        const role = update.sessionUpdate
        const text = string(record(update.content).text)
        if ((role !== "user_message_chunk" && role !== "agent_message_chunk") || !text || size + text.length > 2_000_000) return
        size += text.length
        if (!current || (role === "user_message_chunk" && !userChunk)) {
          current = { id: identity(account.id, nativeId, String(turns.length)), providerKind: account.providerKind, prompt: "", parts: [] }
          turns.push(current)
        }
        userChunk = role === "user_message_chunk"
        if (userChunk) current.prompt += text
        else {
          const part = current.parts.at(-1)
          if (part?.type === "text") part.text += text
          else current.parts.push({ type: "text", text })
        }
      })
      return { turns, gaps: ["The provider transcript contains text messages. Native tool results and attachments remain with the source."] }
    } finally { await agent.close() }
  }

  private async scan(input: { accountIds: string[]; directory?: string }) {
    if (!Array.isArray(input.accountIds) || input.accountIds.length > 32 ||
      input.accountIds.some(id => typeof id !== "string") || (input.directory !== undefined && (typeof input.directory !== "string" || !isAbsolute(input.directory)))) throw new Error("Invalid history refresh")
    const targets = this.store.db.prepare("SELECT id,directory FROM projects WHERE registration IS NULL OR registration='added'").all()
      .filter(project => !input.directory || project.directory === input.directory)
      .map(project => ({ id: String(project.id), directory: String(project.directory) }))
    const warnings: string[] = []
    const localFolders = new Map<string, string>()
    for (const target of targets) for (const path of this.store.projectFolders(target.id, "local")) {
      if (!localFolders.has(path)) localFolders.set(path, target.id)
    }
    const sources = await Promise.all([...new Set(input.accountIds)].map(async id => {
      const remote = accountDevice(id)
      const account = remote ? this.runtime.devices?.accounts().find(row => row.id === id) : this.runtime.accounts().find(row => row.id === id)
      if (!account) return []
      const host = remote?.hostId ?? "local"
      const provider = account.providerKind ?? "codex"
      try {
        if (!remote) {
          const found = await this.discover(id)
          const rows = await Promise.all(found.chats.map(async chat => {
            const cwd = await realpath(chat.directory).catch(() => undefined)
            if (!cwd || !(await stat(cwd).catch(() => undefined))?.isDirectory()) return
            const target = localFolders.get(cwd)
            if (target) return { id, host, provider, home: found.home, chat: { ...chat, directory: cwd }, target }
          }))
          return rows.flatMap(row => row ? [row] : [])
        }
        const remoteFolders = new Map<string, string>()
        for (const target of targets) for (const path of this.store.projectFolders(target.id, host)) {
          if (!remoteFolders.has(path)) remoteFolders.set(path, target.id)
        }
        return (await Promise.all([...remoteFolders].map(async ([cwd, target]) => {
          const found = await this.runtime.devices!.call<Awaited<ReturnType<ProviderHistory["discover"]>>>(host, "/device/imports/discover", { accountId: remote.accountId, cwd })
          return found.chats.filter(chat => chat.directory === cwd).map(chat => ({ id, host, provider, home: found.home, chat, target }))
        }))).flat()
      } catch (error) { warnings.push(`${account.name}: ${String(error instanceof Error ? error.message : error)}`); return [] }
    }))
    const db = this.store.db
    const candidates = sources.flat().filter(({ id, host, provider, home, chat }) =>
      !db.prepare("SELECT 1 FROM orchestration_provider_threads WHERE account_id=? AND native_id=?").get(id, chat.nativeId) &&
      !db.prepare("SELECT 1 FROM imports WHERE provider=? AND host=? AND home=? AND native_id=?").get(provider, host, home, chat.nativeId))
    return { candidates, warnings }
  }

  /** Records one source chat as a linked, history-only thread; false when Helios already has it. A chat the user picked is shown in the sidebar. */
  private insert(source: { id: string; host: string; provider: string; home: string; chat: ImportCandidate; target: string }, shown = false) {
    const db = this.store.db
    const { id: accountId, host, provider, home, chat, target } = source
    if (db.prepare("SELECT 1 FROM orchestration_provider_threads p JOIN threads t ON t.id=p.thread_id WHERE p.account_id=? AND p.native_id=?").get(accountId, chat.nativeId)) return false
    if (db.prepare("SELECT 1 FROM imports WHERE provider=? AND host=? AND home=? AND native_id=?").get(provider, host, home, chat.nativeId))
      return shown && Number(db.prepare("UPDATE imports SET shown=1 WHERE provider=? AND host=? AND home=? AND native_id=? AND shown IS NOT 1").run(provider, host, home, chat.nativeId).changes) > 0
    const id = `${provider}-${provider === "codex" ? identity(host, home, chat.nativeId) : identity(host, accountId, chat.nativeId)}`
    this.store.writeThread({ id, title: chat.title, mode: "plan", turns: [], files: [], updatedAt: chat.updatedAt }, target)
    db.prepare("INSERT INTO imports(thread_id,provider,host,home,native_id,archive,gaps,parent_native_id,source_directory,shown) VALUES (?,?,?,?,?,'',?,?,?,?)")
      .run(id, provider, host, home, chat.nativeId, JSON.stringify(chat.gaps), chat.parentNativeId ?? null, chat.directory, shown ? 1 : null)
    return true
  }

  private async source(id: string) {
    const remote = accountDevice(id)
    const account = remote ? this.runtime.devices?.accounts().find(row => row.id === id) : this.runtime.accounts().find(row => row.id === id)
    if (!account) throw new Error("The source account is unavailable")
    return { remote, account, host: remote?.hostId ?? "local", provider: account.providerKind ?? "codex" }
  }

  private async nativeChats(id: string) {
    const { remote, host } = await this.source(id)
    return remote ? await this.runtime.devices!.call<Awaited<ReturnType<ProviderHistory["discover"]>>>(host, "/device/imports/discover", { accountId: remote.accountId }) : await this.discover(id)
  }

  /** Every native chat each account reports, whether or not Helios has a project for it, for review before importing. */
  async list(input: { accountIds: string[] }) {
    if (!Array.isArray(input.accountIds) || input.accountIds.length > 32 || input.accountIds.some(id => typeof id !== "string")) throw new Error("Invalid history request")
    const db = this.store.db
    const projects = db.prepare("SELECT id,host_id FROM projects WHERE registration IS NULL OR registration='added'").all().map(project => String(project.id))
    const warnings: string[] = []
    const chats = (await Promise.all([...new Set(input.accountIds)].map(async id => {
      try {
        const { account, host, provider } = await this.source(id)
        const found = await this.nativeChats(id)
        if (found.truncated) warnings.push(`${account.name}: only the most recent chats are listed.`)
        const folders = new Map<string, string>()
        for (const project of projects) for (const path of this.store.projectFolders(project, host)) if (!folders.has(path)) folders.set(path, project)
        return await Promise.all(found.chats.map(async chat => {
          const directory = host === "local" ? await realpath(chat.directory).catch(() => chat.directory) : chat.directory
          return { accountId: id, accountName: account.name, provider, host, nativeId: chat.nativeId, title: chat.title, directory, updatedAt: chat.updatedAt,
            ...(() => {
              const row = db.prepare("SELECT shown FROM imports WHERE provider=? AND host=? AND home=? AND native_id=?").get(provider, host, found.home, chat.nativeId)
              return { imported: !!row, ...(row && !row.shown ? { hidden: true as const } : {}) }
            })(),
            projectId: folders.get(directory) }
        }))
      } catch (error) { warnings.push(String(error instanceof Error ? error.message : error)); return [] }
    }))).flat().sort((a, b) => b.updatedAt - a.updatedAt)
    return { chats, warnings }
  }

  /** Reads a native chat's transcript for display; nothing is stored. */
  async view(input: { accountId: string; nativeId: string; directory: string }) {
    const { remote, host } = await this.source(input.accountId)
    return remote ? await this.runtime.devices!.call<SourceChat>(host, "/device/imports/read", { accountId: remote.accountId, cwd: input.directory, nativeId: input.nativeId })
      : await this.replay(input.accountId, input.directory, input.nativeId)
  }

  /** Imports the chosen native chats. Chats outside a registered project folder go to the project chosen for them. */
  async link(input: { selections: { accountId: string; nativeId: string; projectId?: string }[]; expectedRevision: number }) {
    const { selections } = input
    if (!Number.isSafeInteger(input.expectedRevision) || !Array.isArray(selections) || !selections.length || selections.length > 500 ||
      selections.some(item => typeof item?.accountId !== "string" || typeof item.nativeId !== "string" || (item.projectId !== undefined && typeof item.projectId !== "string"))) throw new Error("Select up to 500 chats")
    const db = this.store.db
    const warnings: string[] = []
    const sources = []
    for (const accountId of new Set(selections.map(item => item.accountId))) {
      try {
        const { host, provider } = await this.source(accountId)
        const found = await this.nativeChats(accountId)
        const folders = new Map<string, string>()
        for (const project of db.prepare("SELECT id FROM projects WHERE registration IS NULL OR registration='added'").all()) for (const path of this.store.projectFolders(String(project.id), host)) if (!folders.has(path)) folders.set(path, String(project.id))
        for (const item of selections.filter(item => item.accountId === accountId)) {
          const chat = found.chats.find(chat => chat.nativeId === item.nativeId)
          if (!chat) { warnings.push("A selected chat is no longer available in its source."); continue }
          const directory = host === "local" ? await realpath(chat.directory).catch(() => chat.directory) : chat.directory
          const target = folders.get(directory) ?? item.projectId
          if (!target || !db.prepare("SELECT 1 FROM projects WHERE id=? AND (registration IS NULL OR registration='added')").get(target)) { warnings.push(`“${chat.title}” needs a project.`); continue }
          sources.push({ id: accountId, host, provider, home: found.home, chat: { ...chat, directory }, target })
        }
      } catch (error) { warnings.push(String(error instanceof Error ? error.message : error)) }
    }
    db.exec("BEGIN IMMEDIATE")
    try {
      if (this.store.snapshot().revision !== input.expectedRevision) throw new Conflict("Workspace changed during import. Refresh before importing again.")
      let changed = false
      for (const source of sources) changed = this.insert(source, true) || changed
      if (changed) db.prepare("INSERT INTO events(command_id,kind,payload,created_at) VALUES (?,?,?,?)").run(randomUUID(), "history.synced", JSON.stringify(this.store.snapshot().projects), Date.now())
      const snapshot = this.store.snapshot()
      db.exec("COMMIT")
      return { ...snapshot, warnings }
    } catch (error) { db.exec("ROLLBACK"); throw error }
  }

  async preview(input: { accountIds: string[]; directory?: string }) {
    const { candidates, warnings } = await this.scan(input)
    return { count: candidates.length, warnings }
  }

  async sync(input: { accountIds: string[]; directory?: string; expectedRevision: number }) {
    if (!Number.isSafeInteger(input.expectedRevision)) throw new Error("Invalid history revision")
    const { candidates, warnings } = await this.scan(input)
    const db = this.store.db
    db.exec("BEGIN IMMEDIATE")
    try {
      if (this.store.snapshot().revision !== input.expectedRevision) throw new Conflict("Workspace changed during history refresh")
      let changed = false
      for (const source of candidates.slice(0, 1000)) changed = this.insert(source) || changed
      if (changed) db.prepare("INSERT INTO events(command_id,kind,payload,created_at) VALUES (?,?,?,?)")
        .run(randomUUID(), "history.synced", this.store.projectIdsPayload(), Date.now())
      const snapshot = this.store.snapshot()
      db.exec("COMMIT")
      return { ...snapshot, warnings }
    } catch (error) { db.exec("ROLLBACK"); throw error }
  }

  async read(id: string): Promise<SourceChat> {
    const row = this.store.db.prepare("SELECT i.*,p.directory,p.id AS project_id FROM imports i JOIN threads t ON t.id=i.thread_id JOIN projects p ON p.id=t.project_id WHERE i.thread_id=?").get(id)
    if (!row) throw new Error("This source chat is unavailable")
    const { host, home, native_id: nativeId, provider } = row
    try {
      const remote = host !== "local"
      const account = (remote ? this.runtime.devices?.accounts() ?? [] : this.runtime.accounts()).find(account =>
        account.providerKind === provider && account.home === home && (account.hostId ?? "local") === host)
      if (!account) throw new Error("Connect this chat’s source account")
      const cwd = row.source_directory ? String(row.source_directory) : this.store.threadFolder(id, String(host))
      const transcript = remote ? await this.runtime.devices!.call<SourceChat>(String(host), "/device/imports/read", { accountId: accountDevice(account.id)!.accountId, cwd, nativeId }) :
        await this.replay(account.id, cwd, String(nativeId))
      const artifact = this.store.putArtifact(Buffer.from(JSON.stringify(transcript)))
      this.store.db.prepare("INSERT INTO provider_source_transcripts VALUES (?,?) ON CONFLICT(thread_id) DO UPDATE SET artifact=excluded.artifact").run(id, artifact)
      return transcript
    } catch (error) {
      const cached = this.store.db.prepare("SELECT artifact FROM provider_source_transcripts WHERE thread_id=?").get(id)
      if (!cached) throw error
      const transcript = JSON.parse(this.store.artifact(String(cached.artifact)).toString()) as SourceChat
      return { ...transcript, gaps: [...transcript.gaps, "Showing the last available source transcript."] }
    }
  }
}
