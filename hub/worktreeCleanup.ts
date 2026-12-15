import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { existsSync, realpathSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { git, retainedIgnored } from "./gitWorktree.ts"
import { delegationWait, type DelegationView } from "../src/shared/delegation.ts"
import type { RetainedTree } from "../src/shared/worktrees.ts"
import type { Store } from "./store.ts"
import type { Runtime } from "./runtime.ts"
import type { HostTerminals } from "./hostTerminals.ts"

type Worker = DelegationView & { checkout: string }
type Selection = Pick<RetainedTree, "threadId" | "directory" | "branch"> & { acknowledged?: string[]; recreate?: boolean; terminals: string[] }
const execute = promisify(execFile)

export class WorktreeCleanup {
  private pending = new Set<string>()
  private store: Store
  private runtime: Runtime
  private root: string
  private terminals: HostTerminals
  constructor(store: Store, runtime: Runtime, root: string, terminals: HostTerminals) {
    this.store = store; this.runtime = runtime; this.root = root; this.terminals = terminals
    store.db.exec("CREATE TABLE IF NOT EXISTS worktree_cleanup(directory TEXT PRIMARY KEY,state TEXT,owner TEXT)")
    const prior = runtime.workspaceLockState
    runtime.workspaceLockState = path => prior(path) ?? (this.pending.has(path) ? "busy" :
      this.state(path) === "pending" ? "uncertain" : undefined)
    runtime.removedTrees = () => store.db.prepare("SELECT owner FROM worktree_cleanup WHERE state='removed'").all()
      .map(row => JSON.parse(String(row.owner)) as RetainedTree)
    runtime.removedTree = path => this.state(path) === "removed"
  }
  private state(path: string) {
    return this.store.db.prepare("SELECT state FROM worktree_cleanup WHERE directory=?").get(path)?.state
  }
  private owners() {
    const db = this.store.db
    const rows = new Map<string, RetainedTree>()
    function add(tree: RetainedTree) {
      const key = JSON.stringify([tree.computerId, tree.directory])
      const existing = rows.get(key)
      if (existing && existing.threadId !== tree.threadId) existing.blocker = "Shared checkout"
      else rows.set(key, tree)
    }
    for (const { data } of db.prepare("SELECT data FROM chat_worktrees").all()) {
      const { directory, checkout, computerId, branch, threadId, state } = JSON.parse(String(data))
      if (directory) add({ directory, checkout, computerId, branch, threadId, ignored: [], blocker: state === "ready" ? undefined : "Creation needs inspection" })
    }
    // A kept comparison attempt's worktree belongs to its parent chat's record, so list it once there.
    const adopted = new Set(db.prepare("SELECT data FROM chat_worktrees").all().map(row => JSON.parse(String(row.data)).workerId).filter(Boolean))
    const tasks = db.prepare("SELECT data FROM delegations").all().map(row => JSON.parse(String(row.data)) as Worker)
    for (const task of tasks) {
      if (adopted.has(task.child.id)) continue
      const { directory, checkout, computerId, child } = task
      if (task.worktree && directory !== checkout) add({ directory, checkout, computerId, branch: "helios/" + child.id, threadId: child.id, updatedAt: task.finishedAt ?? child.updatedAt, ignored: [] })
    }
    return [...rows.values()]
  }
  private records() {
    const rows = this.owners()
    const db = this.store.db
    const tasks = db.prepare("SELECT data FROM delegations WHERE open=1").all().map(row => JSON.parse(String(row.data)) as Worker)
    const registered = db.prepare("SELECT id FROM projects").all().flatMap(row => this.store.projectFolders(String(row.id), "local"))
    const queued = this.runtime.view().queued
    for (const tree of rows.values()) {
      const thread = db.prepare("SELECT data FROM threads WHERE id=?").get(tree.threadId)
      const chat = thread && JSON.parse(String(thread.data))
      tree.title = chat?.title
      tree.updatedAt = chat?.updatedAt ?? tree.updatedAt
      for (const task of tasks.filter(task => task.computerId === tree.computerId && task.directory === tree.directory)) {
        tree.updatedAt = Math.max(tree.updatedAt ?? 0, task.finishedAt ?? task.child.updatedAt ?? 0)
        if (task.child.id !== tree.threadId) tree.blocker = "Shared checkout"
        else if (delegationWait(task)) tree.blocker = "Pending delegation or continuation · " + task.state
      }
      if (!chat) tree.recommendation = "Chat deleted"
      else if (tree.updatedAt && Date.now() - tree.updatedAt > 7 * 86400000) tree.recommendation = "Inactive over a week"
      if (tree.computerId !== "local") { tree.blocker = "Inspect on the owning computer"; continue }
      if (rows.some(other => other.computerId === tree.computerId && other.checkout === tree.directory &&
          this.state(other.directory) !== "removed")) tree.blocker = "Source for another worktree"
      if (registered.some(folder => folder === tree.directory || folder.startsWith(tree.directory + "/"))) tree.blocker = "Shared with a registered project"
      tree.removed = this.state(tree.directory) === "removed"
      if (queued?.some(item => item.threadId === tree.threadId)) tree.blocker = "Queued message"
      if (this.store.threadBusy(tree.threadId)) tree.blocker = "Pending work"
      if (this.terminals.openTerminals().some(tab => tab.directory === tree.directory || tab.directory.startsWith(tree.directory + "/"))) tree.blocker = "Open terminal"
      if (this.runtime.workspaceLocked(tree.directory) || this.runtime.workspaceActive(tree.directory, false, "local")) tree.blocker = "Active or uncertain work"
    }
    return rows
  }
  private async inspect(tree: RetainedTree) {
    const { directory, checkout, branch } = tree
    const worker = branch.slice("helios/".length)
    if (!/^helios\/(chat-|delegate-)[\w-]+$/.test(branch) ||
        directory !== join(realpathSync(join(this.root, worker.startsWith("chat-") ? "worktrees" : "contributors")), worker))
      throw new Error("Unverified ownership · inspect only")
    if (tree.removed) {
      if (existsSync(directory)) throw new Error("Path already occupied")
      await git(checkout, ["show-ref", "--verify", "refs/heads/" + branch])
      return
    }
    const listing = await git(checkout, ["worktree", "list", "--porcelain", "-z"])
    if (realpathSync(directory) !== directory || !listing.split("\0\0").some(record => record.startsWith("worktree " + directory + "\0") &&
        record.split("\0").includes("branch refs/heads/" + branch))) throw new Error("Checkout or branch changed · inspect only")
    if (await git(directory, ["status", "--porcelain", "--untracked-files=all"])) throw new Error("Uncommitted or untracked files")
    const copy: string[] = JSON.parse(String(this.store.db.prepare("SELECT data FROM setup_jobs WHERE id=?").get(tree.threadId)?.data ?? "{}")).copy ?? []
    tree.ignored = await retainedIgnored(directory, copy)
  }
  async list() {
    const rows = this.records()
    for (const folder of ["worktrees", "contributors"]) {
      const root = join(this.root, folder)
      if (!existsSync(root)) continue
      for (const entry of readdirSync(root, { withFileTypes: true })) {
        const directory = join(realpathSync(root), entry.name)
        if (entry.isDirectory() && !rows.some(tree => tree.directory === directory && tree.computerId === "local"))
          rows.push({ threadId: directory, computerId: "local", directory, checkout: "Unknown repository", branch: "Unknown branch", ignored: [], blocker: "No ownership receipt · inspect only" })
      }
    }
    for (const tree of rows) {
      if (tree.computerId !== "local") continue
      try {
        if (!tree.removed) tree.kib = parseInt((await execute("du", ["-sk", tree.directory])).stdout, 10)
        if (!tree.blocker) await this.inspect(tree)
      } catch (error) { tree.blocker = String(error) }
    }
    return rows
  }
  async change(input: Selection) {
    const find = () => this.records().find(row => row.threadId === input.threadId && row.directory === input.directory && row.branch === input.branch)
    const tree = find()
    if (!tree || tree.blocker || Boolean(input.recreate) !== tree.removed) throw new Error(tree?.blocker ?? "Refresh worktrees")
    const { directory, checkout, branch } = tree
    if (input.terminals.some(path => path === directory || path.startsWith(directory + "/"))) throw new Error("Close terminal tabs first")
    this.pending.add(directory)
    try {
      await this.inspect(tree)
      if (tree.ignored.length && JSON.stringify(input.acknowledged) !== JSON.stringify(tree.ignored)) throw new Error("Review ignored files in Settings → Worktrees")
      this.pending.delete(directory)
      const latest = find()
      if (!latest || latest.checkout !== checkout || latest.blocker) throw new Error(latest?.blocker ?? "Ownership changed")
      const owner = JSON.stringify({ directory, checkout, branch, computerId: tree.computerId, threadId: tree.threadId, ignored: [] })
      const save = this.store.db.prepare("INSERT OR REPLACE INTO worktree_cleanup VALUES (?,?,?)")
      save.run(directory, "pending", owner)
      this.pending.add(directory)
      try { await git(checkout, ["worktree", tree.removed ? "add" : "remove", directory, ...(tree.removed ? [branch] : [])]) }
      catch (error) {
        // Git exited with an error, so nothing changed: restore the previous state. A timeout or kill stays pending for inspection.
        const { code, killed } = error as { code?: unknown; killed?: boolean }
        if (typeof code === "number" && !killed) {
          if (tree.removed) save.run(directory, "removed", owner)
          else this.store.db.prepare("DELETE FROM worktree_cleanup WHERE directory=?").run(directory)
          this.runtime.touch()
        }
        throw error
      }
      save.run(directory, tree.removed ? "ready" : "removed", owner)
      this.runtime.touch()
    } finally { this.pending.delete(directory) }
  }
}
