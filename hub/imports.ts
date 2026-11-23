import { createHash, randomUUID } from "node:crypto"
import { realpath, stat } from "node:fs/promises"
import { realpathSync } from "node:fs"
import { isAbsolute } from "node:path"
import { CodexImporter } from "./codexImport.ts"
import { Conflict, type Store } from "./store.ts"
import type { Runtime } from "./runtime.ts"
import type { ImportSelection, SourceChat, SourceContinuation } from "../src/shared/imports.ts"
import type { SavedThread } from "../src/shared/hub.ts"
import { validateProjects } from "../src/shared/hub.ts"

import type { RemoteImports } from "./remoteImports.ts"
import { accountDevice } from "../src/shared/devices.ts"

export class Imports {
  private provider = new CodexImporter()
  private store: Store
  private runtime: Runtime
  private remote?: RemoteImports
  constructor(store: Store, runtime: Runtime, remote?: RemoteImports) {
    this.store = store; this.runtime = runtime
    this.remote = remote
  }
  private account(id: unknown) {
    const account = this.runtime.accounts().find(account => account.id === id && (!account.providerKind || account.providerKind === "codex"))
    if (!account) throw new Error("Select an available Codex connection")
    return account
  }
  private managedNativeIds(accountId: string) {
    const rows = this.store.db.prepare("SELECT native_id FROM orchestration_provider_threads b JOIN threads t ON t.id=b.thread_id WHERE b.account_id=?").all(accountId)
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
        JOIN orchestration_provider_threads p ON p.native_id=i.native_id
        JOIN threads owner ON owner.id=p.thread_id
        WHERE i.provider='codex' AND i.host='local' AND i.home=? AND p.account_id=?
          AND i.archive='' AND i.thread_id<>owner.id AND NOT EXISTS (SELECT 1 FROM runs r WHERE r.thread_id=i.thread_id)`)
      let changed = false
      for (const { id, home } of accounts) {
        if (!home) continue
        for (const row of duplicates.all(home, id)) {
          this.store.orchestration.removeThread(String(row.thread_id))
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
      return { ...found, conversations: found.conversations.filter(chat => !managed.has(chat.nativeId)), capabilities: { ...this.provider.capabilities, nativeContinuation: true } }
    }
    catch (error) { throw new Error(`Source unavailable. Check the account location and try again. ${error instanceof Error ? error.message : ""}`) }
  }
  private async history(home: string, nativeId: string) {
    const found = await this.provider.discover(home)
    const candidate = found.conversations.find(chat => chat.nativeId === nativeId)
    if (!candidate) throw new Error("This chat is no longer available in Codex. Refresh chats in Settings.")
    const history = await this.provider.read(home, candidate.key)
    if (history.nativeId !== nativeId) throw new Error("The source chat identity changed. Refresh chats in Settings.")
    return history
  }
  private async sourceAccount(home: string) {
    for (const account of this.runtime.accounts().filter(account => !account.providerKind || account.providerKind === "codex")) {
      if (await realpath(account.home).catch(() => undefined) === home) return account
    }
  }
  async read(id: unknown): Promise<SourceChat> {
    if (typeof id !== "string") throw new Error("Invalid chat identity")
    const source = this.store.db.prepare("SELECT i.* FROM imports i JOIN threads t ON t.id=i.thread_id WHERE i.thread_id=? AND i.provider='codex'").get(id)
    if (!source) throw new Error("This Codex chat is no longer linked")
    if (source.archive) return JSON.parse(this.store.artifact(String(source.archive)).toString()) as SourceChat
    const account = await this.sourceAccount(String(source.home))
    if (!account) throw new Error("Connect this chat’s Codex account to read it")
    const history = await this.history(String(source.home), String(source.native_id))
    return { turns: history.turns, gaps: history.gaps, accountId: account.id }
  }
  async resume(input: { threadId: unknown; expectedRevision: number; modelId?: string }): Promise<SourceContinuation> {
    if (typeof input.threadId !== "string" || !Number.isSafeInteger(input.expectedRevision)) throw new Error("Invalid chat or workspace revision")
    if (input.modelId !== undefined && typeof input.modelId !== "string") throw new Error("Invalid model selection")
    const { threadId, expectedRevision } = input
    const db = this.store.db
    const lookup = db.prepare(`SELECT i.host,i.home,i.native_id,i.archive,i.source_directory,p.directory,p.host_id,t.data FROM imports i
      JOIN threads t ON t.id=i.thread_id JOIN projects p ON p.id=t.project_id
      WHERE i.thread_id=? AND i.provider='codex'`)
    const source = lookup.get(threadId)
    if (!source) throw new Error("Original Codex session unavailable")
    const host = String(source.host)
    const remote = host !== "local"
    const home = String(source.home), nativeId = String(source.native_id), directory = this.store.threadFolder(threadId, host, source.source_directory ? String(source.source_directory) : undefined)
    const account = remote ? this.runtime.devices?.accounts().find(account => account.hostId === host && account.home === home && !account.error && (!account.providerKind || account.providerKind === "codex") && (!account.providerKind || account.providerKind === "codex")) : await this.sourceAccount(home)
    if (!account) throw new Error("Connect the original Codex account in Settings → Agents")
    const history = source.archive ? undefined : remote ? await this.remote!.read(threadId) : await this.history(home, nativeId)
    if (history && "directory" in history && await realpath(String(history.directory)) !== await realpath(directory)) throw new Error("Open the chat in its original project folder to resume it")
    if (input.modelId && !input.modelId.startsWith(`${account.id}/`)) throw new Error("Choose a model from the original account")
    const device = accountDevice(account.id)
    const modelId = device ? `${account.id}/${(await this.runtime.devices!.call<string>(host, "/device/source-model", { home, nativeId, directory, modelId: input.modelId && device.accountId + input.modelId.slice(account.id.length) })).split("/").slice(1).join("/")}` : await this.runtime.importedModel(account, nativeId, directory, input.modelId)
    db.exec("BEGIN IMMEDIATE")
    try {
      const current = lookup.get(threadId)
      const snapshot = this.store.snapshot()
      if (!current || current.host !== host || current.home !== home || current.native_id !== nativeId || current.directory !== source.directory || current.source_directory !== source.source_directory || snapshot.revision !== expectedRevision) throw new Conflict("The workspace changed. Reload before resuming this chat.")
      const registered = (remote ? this.runtime.devices?.accounts() : this.runtime.accounts())?.find(candidate => candidate.id === account.id)
      if (!registered || (remote ? registered.home : realpathSync(registered.home)) !== home) throw new Error("The original Codex account is no longer available")
      const owner = db.prepare("SELECT p.id,p.thread_id,p.model_id FROM participants p JOIN orchestration_provider_threads b ON b.participant_id=p.id WHERE b.account_id=? AND b.native_id=?").get(account.id, nativeId)
      if (current.archive && owner?.thread_id === threadId) {
        db.exec("COMMIT")
        return { revision: snapshot.revision, participantId: String(owner.id), modelId: input.modelId ?? String(owner.model_id) }
      }
      if (!history || owner) throw new Error("This native session already has a Helios participant")
      if ((source.host_id === "local" && this.runtime.workspaceLocked(String(source.directory))) || this.runtime.workspaceActive(directory, false, remote ? host : undefined)) throw new Error("Resolve active work in this project before resuming the chat")
      const participantId = randomUUID()
      const archive = this.store.putArtifact(Buffer.from(JSON.stringify({ turns: history.turns, gaps: history.gaps })))
      const names = this.runtime.participants.list(threadId).map(member => member.name.toLowerCase())
      let name = "Codex"
      for (let i = 2; names.includes(name.toLowerCase()); i++) name = `Codex ${i}`
      this.runtime.participants.add({ id: participantId, threadId, name, modelId })
      this.runtime.participants.bind(participantId, nativeId)
      db.prepare("UPDATE imports SET archive=? WHERE thread_id=?").run(archive, threadId)
      const data = JSON.parse(String(current.data)) as SavedThread
      this.store.writeThread({ ...data, participantId, modelId, turns: [] }, String(db.prepare("SELECT project_id FROM threads WHERE id=?").get(threadId)?.project_id))
      const event = db.prepare("INSERT INTO events(command_id,kind,payload,created_at) VALUES (?,?,?,?)")
        .run(randomUUID(), "codex.resumed", JSON.stringify(this.store.snapshot().projects), Date.now())
      db.exec("COMMIT")
      return { revision: Number(event.lastInsertRowid), participantId, modelId }
    } catch (error) { db.exec("ROLLBACK"); throw error }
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
        const mapped = input.automatic && this.store.db.prepare("SELECT p.directory FROM imports i JOIN threads t ON t.id=i.thread_id JOIN projects p ON p.id=t.project_id WHERE p.host_id='local' AND i.provider='codex' AND i.host='local' AND i.home=? AND i.native_id=?").get(home, history.nativeId)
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
        if (this.store.db.prepare("SELECT 1 FROM imports WHERE thread_id=? AND archive<>''").get(id)) continue
        if (this.store.runtimeTurns().some(run => run.threadId === id)) throw new Error("This chat has managed work; reimport cannot overwrite it")
        let project = this.store.db.prepare("SELECT id FROM projects WHERE host_id='local' AND directory=?").get(directory)
        if (!project) { project = { id: randomUUID() }; this.store.db.prepare("INSERT INTO projects(id,workspace_id,host_id,directory) VALUES (?,?,?,?)").run(project.id, randomUUID(), "local", directory) }
        const thread = { id, title: history.title, mode: "plan", turns: [], files: [], updatedAt: history.updatedAt }
        this.store.writeThread({ ...thread, mode: "plan" }, String(project.id))
        this.store.db.prepare("INSERT INTO imports(thread_id,provider,host,home,native_id,archive,gaps,parent_native_id) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(thread_id) DO UPDATE SET archive=excluded.archive,gaps=excluded.gaps,parent_native_id=excluded.parent_native_id").run(id, "codex", "local", home, history.nativeId, "", "[]", history.parentNativeId ?? null)
      }
      // Remove stale Helios links only after a complete, successful source listing.
      if (input.automatic && input.reconcile && found.complete) {
        const visible = new Set(found.conversations.map(chat => chat.nativeId))
        for (const row of this.store.db.prepare("SELECT thread_id,native_id FROM imports WHERE provider='codex' AND host='local' AND home=? AND archive=''").all(home)) {
          if ((visible.has(String(row.native_id)) && !managed.has(String(row.native_id))) || this.store.runtimeTurns().some(run => run.threadId === row.thread_id)) continue
          this.store.orchestration.removeThread(String(row.thread_id))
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
