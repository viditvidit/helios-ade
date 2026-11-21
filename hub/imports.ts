import { createHash, randomUUID } from "node:crypto"
import { realpath, stat } from "node:fs/promises"
import { isAbsolute } from "node:path"
import { CodexImporter } from "./codexImport.ts"
import { Conflict, type Store } from "./store.ts"
import type { Runtime } from "./runtime.ts"
import type { ImportSelection } from "../src/shared/imports.ts"
import { validateProjects } from "../src/shared/hub.ts"

export class Imports {
  private provider = new CodexImporter()
  private store: Store
  private runtime: Runtime
  constructor(store: Store, runtime: Runtime) {
    this.store = store; this.runtime = runtime
  }
  private account(id: unknown) {
    const account = this.runtime.accounts().find(account => account.id === id && (!account.providerKind || account.providerKind === "codex"))
    if (!account) throw new Error("Select an available Codex connection")
    return account
  }
  private managedNativeIds(accountId: string) {
    const rows = this.store.db.prepare("SELECT native_id FROM participants JOIN threads ON threads.id=participants.thread_id WHERE account_id=? AND native_id IS NOT NULL").all(accountId)
    return new Set(rows.map(row => String(row.native_id)))
  }
  async reconcileManagedLinks() {
    const accounts = await Promise.all(this.runtime.accounts(true).filter(account => !account.providerKind || account.providerKind === "codex").map(async account => ({
      id: account.id, home: await realpath(account.home).catch(() => undefined),
    })))
    const db = this.store.db
    db.exec("BEGIN IMMEDIATE")
    try {
      const duplicates = db.prepare(`SELECT i.thread_id FROM imports i
        JOIN participants p ON p.native_id=i.native_id
        JOIN threads owner ON owner.id=p.thread_id
        WHERE i.provider='codex' AND i.host='local' AND i.home=? AND p.account_id=?
          AND i.thread_id<>owner.id AND NOT EXISTS (SELECT 1 FROM runs r WHERE r.thread_id=i.thread_id)`)
      let changed = false
      for (const { id, home } of accounts) {
        if (!home) continue
        for (const row of duplicates.all(home, id)) {
          db.prepare("DELETE FROM threads WHERE id=?").run(row.thread_id)
          db.prepare("DELETE FROM imports WHERE thread_id=?").run(row.thread_id)
          changed = true
        }
      }
      if (changed) db.prepare("INSERT INTO events(command_id,kind,payload,created_at) VALUES (?,?,?,?)")
        .run(randomUUID(), "codex.linked", JSON.stringify(this.store.snapshot().projects), Date.now())
      db.exec("COMMIT")
    } catch (error) { db.exec("ROLLBACK"); throw error }
  }
  async discover(id: unknown) {
    try {
      const account = this.account(id)
      const found = await this.provider.discover(account.home)
      const managed = this.managedNativeIds(account.id)
      return { ...found, conversations: found.conversations.filter(chat => !managed.has(chat.nativeId)), capabilities: this.provider.capabilities }
    }
    catch (error) { throw new Error(`Source unavailable. Check the account location and try again. ${error instanceof Error ? error.message : ""}`) }
  }
  async read(id: unknown) {
    if (typeof id !== "string") throw new Error("Invalid chat identity")
    const source = this.store.db.prepare("SELECT i.* FROM imports i JOIN threads t ON t.id=i.thread_id WHERE i.thread_id=? AND i.provider='codex'").get(id)
    const homes = await Promise.all(this.runtime.accounts().filter(account => !account.providerKind || account.providerKind === "codex").map(account => realpath(account.home).catch(() => undefined)))
    if (!source || !homes.includes(String(source.home))) throw new Error("Connect this chat’s Codex account to read it")
    const found = await this.provider.discover(String(source.home))
    const candidate = found.conversations.find(chat => chat.nativeId === source.native_id)
    if (!candidate) throw new Error("This chat is no longer available in Codex. Refresh chats in Settings.")
    const history = await this.provider.read(String(source.home), candidate.key)
    if (history.nativeId !== source.native_id) throw new Error("The source chat identity changed. Refresh chats in Settings.")
    return { turns: history.turns, gaps: history.gaps }
  }
  async import(input: { accountId: unknown; expectedRevision: number; selections: ImportSelection[]; automatic?: boolean; reconcile?: boolean }) {
    if (!Number.isSafeInteger(input.expectedRevision) || !Array.isArray(input.selections) || (!input.selections.length && !input.automatic) || input.selections.length > 20) throw new Error("Select up to 20 conversations")
    const home = await realpath(this.account(input.accountId).home)
    const found = await this.provider.discover(home)
    const histories = []
    const warnings: string[] = []
    for (const selection of input.selections) {
      if (!selection || typeof selection.key !== "string" || !/^[a-f0-9]{64}$/.test(selection.key)) throw new Error("Invalid source chat")
      try {
        const history = found.conversations.find(chat => chat.key === selection.key)
        if (!history) throw new Error("Source chat is no longer available")
        // Automatic imports retain any project mapping already chosen in Helios.
        const mapped = input.automatic && this.store.db.prepare("SELECT p.directory FROM imports i JOIN threads t ON t.id=i.thread_id JOIN projects p ON p.id=t.project_id WHERE i.provider='codex' AND i.host='local' AND i.home=? AND i.native_id=?").get(home, history.nativeId)
        const sourceDirectory = input.automatic ? (mapped ? String(mapped.directory) : history.directory) : selection.directory
        if (typeof sourceDirectory !== "string" || !isAbsolute(sourceDirectory)) throw new Error("No absolute project directory recorded")
        const directory = await realpath(sourceDirectory)
        if (!(await stat(directory)).isDirectory()) throw new Error("Project location must be a directory")
        histories.push({ history, directory })
      } catch (error) {
        if (!input.automatic) throw error
        warnings.push(`Skipped a chat from ${selection.directory || "an unknown project"}: ${error instanceof Error ? error.message : "source unavailable"}. Restore the source or project folder and retry.`)
      }
    }
    this.store.db.exec("BEGIN IMMEDIATE")
    try {
      if (this.store.snapshot().revision !== input.expectedRevision) throw new Conflict("Workspace changed during import. Refresh before importing again.")
      const managed = this.managedNativeIds(this.account(input.accountId).id)
      for (const { history, directory } of histories) {
        if (managed.has(history.nativeId)) continue
        const id = `codex-${createHash("sha256").update(`local\0${home}\0${history.nativeId}`).digest("hex")}`
        if (this.store.runtimeTurns().some(run => run.threadId === id)) throw new Error("This chat has managed work; reimport cannot overwrite it")
        let project = this.store.db.prepare("SELECT id FROM projects WHERE host_id='local' AND directory=?").get(directory)
        if (!project) { project = { id: randomUUID() }; this.store.db.prepare("INSERT INTO projects VALUES (?,?,?,?)").run(project.id, randomUUID(), "local", directory) }
        const thread = { id, title: history.title, mode: "plan", turns: [], files: [], updatedAt: history.updatedAt }
        this.store.db.prepare("INSERT INTO threads VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET project_id=excluded.project_id,data=excluded.data").run(id, project.id, JSON.stringify(thread))
        this.store.db.prepare("INSERT INTO imports(thread_id,provider,host,home,native_id,archive,gaps,parent_native_id) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(thread_id) DO UPDATE SET archive=excluded.archive,gaps=excluded.gaps,parent_native_id=excluded.parent_native_id").run(id, "codex", "local", home, history.nativeId, "", "[]", history.parentNativeId ?? null)
      }
      // Remove stale Helios links only after a complete, successful source listing.
      if (input.automatic && input.reconcile && found.complete) {
        const visible = new Set(found.conversations.map(chat => chat.nativeId))
        for (const row of this.store.db.prepare("SELECT thread_id,native_id FROM imports WHERE provider='codex' AND host='local' AND home=?").all(home)) {
          if ((visible.has(String(row.native_id)) && !managed.has(String(row.native_id))) || this.store.runtimeTurns().some(run => run.threadId === row.thread_id)) continue
          this.store.db.prepare("DELETE FROM threads WHERE id=?").run(row.thread_id)
          this.store.db.prepare("DELETE FROM imports WHERE thread_id=?").run(row.thread_id)
        }
      }
      const snapshot = this.store.snapshot()
      validateProjects(snapshot.projects)
      if (Buffer.byteLength(JSON.stringify(snapshot)) > 24 * 1024 * 1024) throw new Error("Imported workspace is too large. Select fewer or smaller chats.")
      this.store.db.prepare("INSERT INTO events(command_id,kind,payload,created_at) VALUES (?,?,?,?)").run(randomUUID(), "codex.linked", JSON.stringify(snapshot.projects), Date.now())
      this.store.db.exec("COMMIT")
      return { ...this.store.snapshot(), warnings }
    } catch (error) { this.store.db.exec("ROLLBACK"); throw error }
  }
}
