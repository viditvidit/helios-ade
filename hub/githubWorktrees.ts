import { randomUUID } from "node:crypto"
import { realpath } from "node:fs/promises"
import { join } from "node:path"
import { accountDevice } from "../src/shared/devices.ts"
import { gitHubWorktreeValid, gitHubSha, type GitHubWorktree } from "../src/shared/github.ts"
import { projectRelativePath } from "../src/shared/projectReference.ts"
import type { RunRequest } from "../src/shared/runtime.ts"
import { GitHubError, githubConnection, githubRemotes } from "./githubTransport.ts"
import { githubHead } from "./githubReads.ts"
import { git, prepareWorkspace } from "./gitWorktree.ts"
import { overlappingDirectories } from "./projectCommandRunner.ts"
import type { Devices } from "./devices.ts"
import type { Runtime } from "./runtime.ts"
import type { Store } from "./store.ts"

type Binding = { directory: string; source: string; hostId: string; projectId: string }
type Row = { thread_id: string; operation_id: string; project_id: string; host_id: string; source: string; spec: string; workspace: string | null }
export const githubWorktreeOperation = (id: unknown) => typeof id === "string" && /^github-worktree-[a-f0-9-]{36}$/.test(id)

async function checkoutPrefix(directory: string) {
  const prefix = (await git(directory, ["rev-parse", "--show-prefix"])).replace(/\n$/, "").replace(/\/$/, "")
  if (!projectRelativePath(prefix)) throw new Error("Could not resolve the selected folder inside the repository.")
  return prefix
}

export async function githubWorktreeBase(directory: string, spec: GitHubWorktree) {
  if (!gitHubWorktreeValid(spec) || !(await githubRemotes(directory)).some(remote => remote.name === spec.remote && remote.repo === spec.repo)) throw new GitHubError("changed", "The original GitHub remote is unavailable. Open the item again on its checkout.")
  const connection = await githubConnection(spec.accountId, true)
  if (spec.pull) {
    await githubHead(connection, `/repos/${spec.repo}/pulls/${spec.pull.number}`, spec.pull.head)
    await git(directory, ["fetch", "--no-tags", "--no-recurse-submodules", "--", spec.remote, `refs/pull/${spec.pull.number}/head`], { GIT_TERMINAL_PROMPT: "0" })
    if ((await git(directory, ["rev-parse", "FETCH_HEAD"])).trim() !== spec.pull.head) throw new GitHubError("changed", "The pull request head moved during fetch. Open the latest PR before starting a worktree.")
  }
  const base = spec.pull?.head ?? (await git(directory, ["rev-parse", "--verify", "HEAD"])).trim()
  if (!gitHubSha.test(base)) throw new GitHubError("bad-input", "Commit an initial revision before starting a worktree.")
  const prefix = await checkoutPrefix(directory)
  if (prefix && (await git(directory, ["cat-file", "-t", `${base}:${prefix}`]).catch(() => "")).trim() !== "tree") {
    throw new GitHubError("bad-input", "The selected project folder does not exist in this commit.")
  }
  return { base, prefix }
}

export async function prepareGitHubWorktree(directory: string, root: string, id: string, revision: Awaited<ReturnType<typeof githubWorktreeBase>>, beforeCreate?: () => void) {
  const worktree = await prepareWorkspace(directory, root, id, true, beforeCreate, revision.base)
  const workspace = join(worktree.workspace, revision.prefix)
  if (await realpath(workspace) !== workspace) throw new Error("The project folder moved outside its worktree.")
  return { ...worktree, workspace }
}

export async function inspectGitHubWorktree(directory: string, root: string, id: string, head?: string) {
  const worktree = await realpath(join(root, id)).catch(() => undefined)
  if (!worktree) return
  const list = await git(directory, ["worktree", "list", "--porcelain", "-z"])
  if (!list.split("\0\0").some(record => record.split("\0").includes(`worktree ${worktree}`) && record.split("\0").includes(`branch refs/heads/helios/${id}`))) return
  const base = (await git(worktree, ["rev-parse", "HEAD"])).trim()
  const workspace = join(worktree, await checkoutPrefix(directory))
  return (!head || base === head) && await realpath(workspace).catch(() => undefined) === workspace ? { workspace, base } : undefined
}

export class GitHubWorktrees {
  private preparing = new Set<string>()
  private pendingRuns = new Map<string, { id: string; stopped: boolean }>()
  private readonly store: Store
  private readonly devices: Devices
  private readonly runtime: Runtime
  private readonly root: string
  constructor(store: Store, devices: Devices, runtime: Runtime, root: string) {
    this.store = store
    this.devices = devices
    this.runtime = runtime
    this.root = root
    store.db.exec(`CREATE TABLE IF NOT EXISTS github_worktrees (
      thread_id TEXT PRIMARY KEY, operation_id TEXT NOT NULL UNIQUE, project_id TEXT NOT NULL, host_id TEXT NOT NULL, source TEXT NOT NULL, spec TEXT NOT NULL, workspace TEXT
    )`)
  }

  binding(threadId: string): Binding | undefined {
    const row = this.store.db.prepare("SELECT w.* FROM github_worktrees w JOIN threads t ON t.id=w.thread_id AND t.project_id=w.project_id WHERE w.thread_id=? AND w.workspace IS NOT NULL").get(threadId) as Row | undefined
    return row?.workspace ? { directory: row.workspace, source: row.source, hostId: row.host_id, projectId: row.project_id } : undefined
  }

  lock(directory: string, hostId: string) {
    const rows = this.store.db.prepare("SELECT thread_id,source FROM github_worktrees WHERE host_id=? AND workspace IS NULL").all(hostId)
    const matches = rows.filter(row => overlappingDirectories(directory, String(row.source)))
    return matches.some(row => !this.preparing.has(String(row.thread_id))) ? "uncertain" as const : matches.length ? "busy" as const : undefined
  }

  uncertain() {
    return (this.store.db.prepare("SELECT * FROM github_worktrees WHERE workspace IS NULL").all() as Row[])
      .filter(row => !this.preparing.has(row.thread_id)).map(row => ({ id: row.operation_id, directory: row.source, hostId: row.host_id }))
  }

  async reconcile(id: string) {
    const row = this.store.db.prepare("SELECT * FROM github_worktrees WHERE operation_id=? AND workspace IS NULL").get(id) as Row | undefined
    if (!row || this.preparing.has(row.thread_id)) throw new Error("Wait for worktree preparation to finish before reconciling.")
    if (await this.recover(row, true)) return
    this.store.db.prepare("DELETE FROM github_worktrees WHERE operation_id=? AND workspace IS NULL").run(id)
  }

  stopPendingRun(threadId: string, runId?: string) {
    const pending = this.pendingRuns.get(threadId)
    if (pending && (!runId || pending.id === runId)) pending.stopped = true
  }

  async prepare({ id, threadId, modelId, computerId, projectFolder, prompt, attachments }: RunRequest) {
    const thread = /^[\w-]{1,120}$/.test(threadId) ? this.store.db.prepare("SELECT project_id,data FROM threads WHERE id=?").get(threadId) : undefined
    if (!thread) return
    const request = JSON.parse(String(thread.data)).githubWorktree as unknown
    if (request === undefined) return
    if (!gitHubWorktreeValid(request) || typeof modelId !== "string") throw new Error("Invalid GitHub worktree request.")
    const { hostId, directory } = request
    const accountHost = accountDevice(modelId.split("/")[0])?.hostId ?? "local"
    if ((computerId ?? accountHost) !== hostId || accountHost !== hostId || projectFolder && projectFolder !== directory) throw new Error("Choose an agent account on the GitHub worktree’s original computer.")
    const projectId = String(thread.project_id)
    const original = this.store.projectFolder(projectId, hostId, directory)
    const old = this.store.db.prepare("SELECT * FROM github_worktrees WHERE thread_id=?").get(threadId) as Row | undefined
    const encoded = JSON.stringify(request)
    if (old && (old.spec !== encoded || old.project_id !== projectId)) throw new Error("This GitHub worktree belongs to a different checkout selection.")
    if (old?.workspace) return
    if (this.preparing.has(threadId) || this.pendingRuns.has(threadId)) throw new Error("This chat’s worktree is still being prepared.")
    if (!/^[\w-]{1,120}$/.test(id) || typeof prompt !== "string" || (!prompt.trim() && !attachments?.length) ||
      ![...this.runtime.accounts(), ...this.devices.accounts()].some(account => account.id === modelId.split("/")[0])) throw new Error("Choose an account and enter a prompt before creating a worktree.")
    const pending = { id, stopped: false }
    this.pendingRuns.set(threadId, pending)
    try {
      if (old) {
        if (!await this.recover(old)) throw new Error("Inspect the retained files and reconcile worktree preparation in Settings → Devices before retrying.")
      } else await this.create(threadId, projectId, original, request, encoded)
    } finally { this.pendingRuns.delete(threadId) }
    if (pending.stopped) throw new Error("Stopped before running the agent. The chat will reuse its prepared worktree on the next send.")
  }

  private async create(threadId: string, projectId: string, original: string, request: GitHubWorktree, encoded: string) {
    const { hostId } = request
    if (hostId !== "local") {
      if (this.devices.connection(hostId).status !== "connected") throw new Error("Reconnect the GitHub worktree’s computer before sending.")
      this.devices.requireCurrentCatalog(hostId)
    }
    if (this.runtime.workspaceActive(original, false, hostId === "local" ? undefined : hostId) || this.runtime.activeProjectWriter(original, hostId) ||
      (hostId === "local" && this.runtime.workspaceLocked(original))) throw new Error("Finish or reconcile workspace activity before preparing this GitHub worktree.")
    // The durable row owns this attempt even if a device reply is lost.
    this.preparing.add(threadId)
    try {
      const operationId = `github-worktree-${randomUUID()}`
      this.store.db.prepare("INSERT INTO github_worktrees VALUES (?,?,?,?,?,?,NULL)").run(threadId, operationId, projectId, hostId, original, encoded)
      let workspace: string
      if (hostId === "local") {
        const base = await githubWorktreeBase(original, request).catch(error => {
          this.store.db.prepare("DELETE FROM github_worktrees WHERE thread_id=? AND workspace IS NULL").run(threadId)
          throw error
        })
        workspace = (await prepareGitHubWorktree(original, this.root, operationId, base)).workspace
      } else {
        const result = await this.devices.call<{ workspace: string } | { rejected: string }>(hostId, "/device/workspace", {
          id: operationId, command: "github-prepare", directory: original, workerId: operationId, github: request,
        })
        if ("rejected" in result) {
          this.store.db.prepare("DELETE FROM github_worktrees WHERE thread_id=? AND workspace IS NULL").run(threadId)
          throw new Error(result.rejected)
        }
        workspace = result.workspace
      }
      this.finish(operationId, workspace)
    } catch (error) {
      if (this.store.db.prepare("SELECT 1 FROM github_worktrees WHERE thread_id=? AND workspace IS NULL").get(threadId)) {
        throw new Error("Worktree preparation was interrupted. Retry the send to recover it, or inspect the workspace in Settings → Devices.")
      }
      throw error
    } finally { this.preparing.delete(threadId) }
  }

  private async recover(row: Row, reviewed = false) {
    if (this.preparing.has(row.thread_id)) throw new Error("Worktree preparation is in progress.")
    this.preparing.add(row.thread_id)
    try {
      const spec = JSON.parse(row.spec) as GitHubWorktree
      const found = row.host_id === "local" ? await inspectGitHubWorktree(row.source, this.root, row.operation_id, spec.pull?.head)
        : await this.devices.call<{ workspace?: string }>(row.host_id, "/device/workspace", {
          command: "github-inspect", directory: row.source, id: row.operation_id, github: spec, reviewed,
        })
      if (!found?.workspace) return false
      this.finish(row.operation_id, found.workspace)
      return true
    } finally { this.preparing.delete(row.thread_id) }
  }

  private finish(id: string, workspace: string) {
    if (typeof workspace !== "string" || !workspace.startsWith("/") || workspace.includes("\0")) throw new Error("The worktree location could not be verified.")
    this.store.db.prepare("UPDATE github_worktrees SET workspace=? WHERE operation_id=? AND workspace IS NULL").run(workspace, id)
  }
}
