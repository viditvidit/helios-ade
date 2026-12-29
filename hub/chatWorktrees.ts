import { existsSync, realpathSync } from "node:fs"
import { createHash } from "node:crypto"
import { join } from "node:path"
import type { Store } from "./store.ts"
import type { Runtime } from "./runtime.ts"
import { git, prepareWorkspace, WorktreePreparationRejected } from "./gitWorktree.ts"
import { accountDevice } from "../src/shared/devices.ts"
import { activeRun } from "../src/shared/runtime.ts"
import type { ChatWorktreeView, RunRequest } from "../src/shared/runtime.ts"

type ChatWorktree = ChatWorktreeView & { workerId: string; projectFolder?: string }

/** Gives an ordinary chat its own Git worktree, created from the selected checkout on the chat's first send. */
export class ChatWorktrees {
  private store: Store
  private runtime: Runtime
  private directory: string

  constructor(store: Store, runtime: Runtime, directory: string) {
    this.store = store
    this.runtime = runtime
    this.directory = directory
    store.db.exec("CREATE TABLE IF NOT EXISTS chat_worktrees(thread_id TEXT PRIMARY KEY,data TEXT NOT NULL)")
    runtime.chatWorktree = id => this.get(id)
    runtime.chatWorktrees = () => this.rows().map(({ workerId: _worker, projectFolder: _folder, ...view }) => view)
    runtime.prepareChatWorktree = input => this.prepare(input)
    runtime.adoptChatWorktree = worktree => this.adopt(worktree)
    // Keep ownership receipts for Settings even after a chat disappears.
    void this.recover()
  }

  private rows() {
    return this.store.db.prepare("SELECT c.data FROM chat_worktrees c JOIN threads t ON t.id=c.thread_id").all().map(row => JSON.parse(String(row.data)) as ChatWorktree)
  }
  private get(threadId: string) {
    const row = this.store.db.prepare("SELECT data FROM chat_worktrees WHERE thread_id=?").get(threadId)
    return row ? JSON.parse(String(row.data)) as ChatWorktree : undefined
  }
  private save(worktree: ChatWorktree) {
    this.store.db.prepare("INSERT INTO chat_worktrees VALUES (?,?) ON CONFLICT(thread_id) DO UPDATE SET data=excluded.data").run(worktree.threadId, JSON.stringify(worktree))
    this.runtime.touch()
  }
  private forget(threadId: string) { this.store.db.prepare("DELETE FROM chat_worktrees WHERE thread_id=?").run(threadId); this.runtime.touch() }

  /** Adopts a prepared worker worktree (e.g. a kept Compare attempt) as this chat's checkout for follow-ups. */
  adopt(worktree: Omit<ChatWorktreeView, "state"> & { workerId: string; projectFolder?: string }) {
    const current = this.get(worktree.threadId)
    if (current && current.directory !== worktree.directory) this.retain(current)
    this.save({ ...worktree, state: "ready" })
  }
  /** Keeps the ownership of a checkout the chat does not use, so Settings → Worktrees can still inspect and remove it. */
  retain(worktree: Omit<ChatWorktree, "state">, state: "ready" | "uncertain" = "ready") {
    const retained = `${worktree.threadId}~replaced-${Date.now()}`
    this.store.db.prepare("INSERT INTO chat_worktrees VALUES (?,?)").run(retained, JSON.stringify({ ...worktree, state, threadId: retained }))
  }

  /** Removes a chat's worktree before the chat is deleted. Git keeps the branch and refuses uncommitted or untracked files. */
  async remove(threadId: string, cleanup: import("./worktreeCleanup.ts").WorktreeCleanup, terminals: string[]) {
    const worktree = this.get(threadId)
    if (!worktree) return
    if (worktree.state !== "ready") throw new Error(`Inspect ${worktree.directory || "the worktree"} before removing it`)
    const view = this.runtime.view()
    if (this.store.threadBusy(threadId) || view.runs.some(run => run.threadId === threadId && activeRun(run.state)) ||
      view.queued?.some(item => item.threadId === threadId)) throw new Error("Finish active and queued work in this chat first")
    if (worktree.computerId === "local") {
      if (!this.runtime.removedTree(worktree.directory)) await cleanup.change({ ...worktree, terminals })
    } else {
      if (!this.runtime.devices) throw new Error("Selected computer unavailable")
      await this.runtime.devices.call(worktree.computerId, "/device/workspace", { command: "removeWorktree", directory: worktree.checkout, worktree: worktree.directory, copy: this.runtime.setup?.copyList(threadId) })
    }
    this.forget(threadId)
  }

  private async prepare(input: RunRequest) {
    const saved = this.get(input.threadId)
    if (saved?.state === "ready") return
    if (saved?.state === "preparing") throw new Error("This chat’s worktree is still being created")
    if (saved?.state === "uncertain" && saved.computerId === "local") throw new Error(saved.error)
    const thread = this.store.db.prepare("SELECT data FROM threads WHERE id=?").get(input.threadId)
    if (!thread) throw new Error("Save this thread in its project before running")
    if (JSON.parse(String(thread.data)).parentThreadId || this.runtime.delegatedWorkspace(input.threadId)) throw new Error("Side chats and delegated chats use their parent’s checkout")
    if (!saved && (this.runtime.recordedTurns(input.threadId).length || this.store.db.prepare("SELECT 1 FROM imports WHERE thread_id=?").get(input.threadId))) {
      throw new Error("Choose a worktree before the chat’s first message")
    }
    const computerId = saved?.computerId ?? input.computerId ?? accountDevice(String(input.modelId).split("/")[0])?.hostId ?? "local"
    const workerId = saved?.workerId ?? `chat-${createHash("sha256").update(input.threadId).digest("hex").slice(0, 10)}`
    const branch = `helios/${workerId}`
    if (computerId === "local") {
      const checkout = realpathSync(this.store.threadFolder(input.threadId, "local", input.projectFolder))
      this.runtime.requireProjectWorkspaceIdle(checkout, "local")
      const root = join(this.directory, "worktrees")
      const worktree: ChatWorktree = { threadId: input.threadId, computerId, checkout, projectFolder: input.projectFolder, directory: join(root, workerId), branch, base: "", state: "preparing", workerId }
      try {
        const result = await prepareWorkspace(checkout, root, workerId, true, () => this.save(worktree), true)
        this.save({ ...worktree, directory: result.workspace, base: result.base, state: "ready" })
      } catch (error) {
        // Git reports a failed `worktree add` before it leaves a usable checkout, so the chat can try again.
        this.forget(input.threadId)
        throw error instanceof WorktreePreparationRejected ? new Error(error.message) : error
      }
      this.runtime.setup?.begin(this.get(input.threadId)!, input)
      return
    }
    const devices = this.runtime.devices
    if (!devices) throw new Error("Selected computer unavailable")
    const checkout = saved?.checkout ?? devices.location(input.threadId, computerId, input.projectFolder).directory
    const projectFolder = saved ? saved.projectFolder : input.projectFolder
    const worktree: ChatWorktree = { threadId: input.threadId, computerId, checkout, projectFolder, directory: "", branch, base: "", state: "preparing", workerId }
    this.save(worktree)
    try {
      // The device keeps a receipt for this operation ID, so asking again returns the earlier outcome instead of repeating it.
      const result = await devices.call<{ workspace: string; base: string }>(computerId, "/device/workspace",
        { command: "prepare", id: workerId, directory: checkout, workerId, worktreeBranch: true, allowDirty: true })
      this.save({ ...worktree, directory: result.workspace, base: result.base, state: "ready" })
    } catch (error) {
      this.save({ ...worktree, state: "uncertain", error: error instanceof Error ? error.message : String(error) })
      throw error
    }
    this.runtime.setup?.begin(this.get(input.threadId)!, input)
  }

  /** A local creation interrupted by a hub restart is checked, never repeated. */
  private async recover() {
    for (const worktree of this.rows()) {
      if (worktree.state !== "preparing") continue
      if (worktree.computerId !== "local") { this.save({ ...worktree, state: "uncertain", error: "Send again to check the worktree on the device" }); continue }
      if (!existsSync(worktree.directory)) { this.forget(worktree.threadId); continue }
      try {
        const top = realpathSync((await git(worktree.directory, ["rev-parse", "--show-toplevel"])).trim())
        if (top !== realpathSync(worktree.directory)) throw new Error("Not a worktree root")
        const base = (await git(worktree.directory, ["rev-parse", "HEAD"])).trim()
        this.save({ ...worktree, directory: top, base, state: "ready" })
      } catch {
        this.save({ ...worktree, state: "uncertain", error: `Inspect ${worktree.directory}. Helios did not finish creating this worktree.` })
      }
    }
  }
}
