import { createHash, randomUUID } from "node:crypto"
import { realpath, stat } from "node:fs/promises"
import { isAbsolute } from "node:path"
import { CodexImporter } from "./codex-import.ts"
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
    const account = this.runtime.accounts().find(account => account.id === id)
    if (!account) throw new Error("Select an available Codex connection")
    return account
  }
  async discover(id: unknown) {
    try { return { ...await this.provider.discover(this.account(id).home), capabilities: this.provider.capabilities } }
    catch (error) { throw new Error(`Source unavailable. Check the account location and try again. ${error instanceof Error ? error.message : ""}`) }
  }
  async import(input: { accountId: unknown; expectedRevision: number; selections: ImportSelection[] }) {
    if (!Number.isSafeInteger(input.expectedRevision) || !Array.isArray(input.selections) || !input.selections.length || input.selections.length > 20) throw new Error("Select 1–20 conversations")
    const home = await realpath(this.account(input.accountId).home)
    const histories = []
    for (const selection of input.selections) {
      if (!selection || typeof selection.key !== "string" || !/^[a-f0-9]{64}$/.test(selection.key) || typeof selection.directory !== "string" || !isAbsolute(selection.directory)) throw new Error("Choose an absolute project directory for each chat")
      const directory = await realpath(selection.directory)
      if (!(await stat(directory)).isDirectory()) throw new Error("Project location must be a directory")
      histories.push({ history: await this.provider.read(home, selection.key), directory })
    }
    this.store.db.exec("BEGIN IMMEDIATE")
    try {
      if (this.store.snapshot().revision !== input.expectedRevision) throw new Conflict("Workspace changed during import. Refresh before importing again.")
      for (const { history, directory } of histories) {
        const id = `codex-${createHash("sha256").update(`local\0${home}\0${history.nativeId}`).digest("hex")}`
        if (this.store.runtimeTurns().some(run => run.threadId === id)) throw new Error("This chat has managed work; reimport cannot overwrite it")
        const existing = this.store.db.prepare("SELECT data FROM threads WHERE id=?").get(id)
        let project = this.store.db.prepare("SELECT id FROM projects WHERE host_id='local' AND directory=?").get(directory)
        if (!project) { project = { id: randomUUID() }; this.store.db.prepare("INSERT INTO projects VALUES (?,?,?,?)").run(project.id, randomUUID(), "local", directory) }
        const thread = { id, title: existing ? JSON.parse(String(existing.data)).title : history.title, mode: "plan", turns: history.turns, files: [], updatedAt: history.updatedAt }
        this.store.db.prepare("INSERT INTO threads VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET project_id=excluded.project_id,data=excluded.data").run(id, project.id, JSON.stringify(thread))
        const archive = this.store.putArtifact(history.archive)
        this.store.db.prepare("INSERT INTO imports VALUES (?,?,?,?,?,?,?) ON CONFLICT(thread_id) DO UPDATE SET archive=excluded.archive,gaps=excluded.gaps").run(id, "codex", "local", home, history.nativeId, archive, JSON.stringify(history.gaps))
      }
      const snapshot = this.store.snapshot()
      validateProjects(snapshot.projects)
      if (Buffer.byteLength(JSON.stringify(snapshot)) > 24 * 1024 * 1024) throw new Error("Imported workspace is too large. Select fewer or smaller chats.")
      this.store.db.prepare("INSERT INTO events(command_id,kind,payload,created_at) VALUES (?,?,?,?)").run(randomUUID(), "codex.imported", JSON.stringify(snapshot.projects), Date.now())
      this.store.db.exec("COMMIT")
      return this.store.snapshot()
    } catch (error) { this.store.db.exec("ROLLBACK"); throw error }
  }
}
