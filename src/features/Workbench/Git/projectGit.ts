import type { WorkspaceAccess } from "@/shared/hosts"
import type { FileRoot } from "@/features/Sessions"
import { fileRootKey } from "../projectRoots"
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react"
import type { Change } from "@/shared/runner"

export type Counts = { additions?: number | null; deletions?: number | null }
export type GitChange = { path: string; previous_path?: string | null; index: string; worktree: string; deleted: boolean; staged_counts: Counts | null; unstaged_counts: Counts | null; worktree_stamp?: string }
export type GitChanges = { repository: boolean; branch: string | null; detached: boolean; upstream?: string | null; ahead?: number | null; behind?: number | null; has_staged: boolean; entries: GitChange[]; total_files: number; truncated: boolean; totals: Counts | null }
/** `recent` lists up to five local branches with the newest commits first; older device runtimes leave it out. */
export type GitBranches = { local: string[]; remote: string[]; protected_branches: string[]; has_remote: boolean; recent?: string[] }
export type IndexAction = { kind: "stage" | "unstage"; path: string; previousPath?: string }
type GitAction =
  | { kind: "switchBranch"; name: string; remote: boolean }
  | { kind: "createBranch"; name: string }
  | { kind: "renameBranch"; name: string; newName: string }
  | { kind: "deleteBranch"; name: string }
  | { kind: "commitChanges"; message: string; expectedBranch: string; newBranch?: string; push: boolean }
  | { kind: "commit"; message: string }
  | { kind: "createPr"; draft: boolean; expectedBranch: string; expectedHead: string; title: string; body: string }
  | { kind: "prContext" }
  | { kind: "fetch" | "pull" | "push" }
export type Checkout = { root: FileRoot; access: WorkspaceAccess }
type IndexMove = { action: IndexAction; refreshAt?: number }

export function workingTreeTotals(data: GitChanges) {
  if (!data.totals) return null
  const untracked = data.entries.reduce((sum, entry) =>
    sum + (entry.index === "?" ? entry.unstaged_counts?.additions ?? 0 : 0), 0)
  return { additions: (data.totals.additions ?? 0) + untracked, deletions: data.totals.deletions ?? 0 }
}

export function workingTreeChangeCount(data: GitChanges | undefined, reported: Change[]) {
  return data?.repository ? data.total_files : reported.length
}

// Each checkout owns its reads and index queue, including writes finishing after navigation.
export class WorkingTree {
  readonly root: FileRoot
  readonly access: WorkspaceAccess
  private moves: IndexMove[] = []
  private tail = Promise.resolve()
  private listeners = new Set<() => void>()
  private reading = false
  private refreshQueued = false
  version = 0
  data?: GitChanges
  error?: string
  actionError?: string
  /** What the last successful action returned, such as the link of a pull request it created. */
  actionResult?: string
  revision = 0
  diffRevision = 0
  filesRevision = 0
  exclusiveBusy = false
  updatingFiles = false

  constructor(checkout: Checkout) {
    this.root = checkout.root
    this.access = checkout.access
  }
  get staging() { return this.moves.map(move => move.action) }
  get busy() { return this.exclusiveBusy || this.moves.length > 0 }
  subscribe(listener: () => void) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  private changed() {
    this.version++
    this.listeners.forEach(listener => listener())
  }
  refresh = () => {
    if (!this.root.directory) return
    this.revision++
    this.changed()
    if (this.reading) this.refreshQueued = true
    else this.readChanges(false)
  }
  poll = () => {
    if (this.root.directory && !this.reading && !this.busy) this.readChanges(true)
  }
  private readChanges(live: boolean) {
    const revision = this.revision
    this.reading = true
    void this.access.invoke<GitChanges>("project_changes", { directory: this.root.directory, includeStamp: true }).then(data => {
      if (revision !== this.revision) return
      if (live && !this.error && JSON.stringify(this.data) === JSON.stringify(data)) return
      if (live && (data.branch !== this.data?.branch || data.repository !== this.data?.repository || data.detached !== this.data?.detached)) this.revision++
      this.data = data
      this.error = undefined
      this.moves = this.moves.filter(move => move.refreshAt === undefined || move.refreshAt > revision)
      this.diffRevision++
      this.changed()
    }, error => {
      if (revision !== this.revision) return
      const message = String(error)
      if (live && this.error === message) return
      this.error = message
      this.data = undefined
      this.moves = this.moves.filter(move => move.refreshAt === undefined)
      this.changed()
    }).finally(() => {
      this.reading = false
      if (!this.refreshQueued) return
      this.refreshQueued = false
      this.readChanges(false)
    })
  }
  private async write(action: GitAction | IndexAction) {
    try {
      const result = await this.access.invoke<string | null>("project_git_action", { directory: this.root.directory, action })
      this.actionResult = typeof result === "string" ? result : undefined
      return true
    } catch (error) {
      this.actionError = `Git action failed. ${error instanceof Error ? error.message : String(error)}`
      return false
    }
  }
  act = async (action: GitAction) => {
    if (this.busy || !this.root.directory) return false
    this.actionError = undefined
    this.actionResult = undefined
    this.exclusiveBusy = true
    this.updatingFiles = ["switchBranch", "createBranch", "pull"].includes(action.kind) || (action.kind === "commitChanges" && !!action.newBranch)
    this.changed()
    try {
      const success = await this.write(action)
      if ((success || action.kind === "commitChanges") && this.updatingFiles) this.filesRevision++
      // Show the branch Git just switched to while the full status read, which counts every change, catches up.
      if (success && this.data && (action.kind === "createBranch" || (action.kind === "switchBranch" && !action.remote))) {
        this.data = { ...this.data, branch: action.name, detached: false }
      }
      return success
    } finally {
      this.exclusiveBusy = false
      this.updatingFiles = false
      this.refresh()
    }
  }
  /** `branch` names the branch an action just switched to, before the status read catches up. */
  async createPullRequest(draft: boolean, write: (evidence: string) => Promise<{ title: string; body: string }>, branch?: string) {
    if (this.busy) return false
    const expectedBranch = branch ?? this.data?.branch
    this.exclusiveBusy = true
    this.actionError = undefined
    this.actionResult = undefined
    this.changed()
    try {
      if (!await this.write({ kind: "prContext" })) return false
      const context = JSON.parse(this.actionResult ?? "null") as { branch: string; head: string; evidence: string } | null
      this.actionResult = undefined
      if (!context || context.branch !== expectedBranch) throw new Error("The branch changed. Try again from the current branch.")
      const copy = await write(context.evidence)
      return await this.write({ kind: "createPr", draft, expectedBranch: context.branch, expectedHead: context.head, ...copy })
    } catch (error) {
      this.actionError = error instanceof Error ? error.message : String(error)
      return false
    } finally {
      this.exclusiveBusy = false
      this.refresh()
    }
  }
  /** Stages every unstaged change, for a commit asked for without choosing files. */
  async stageAll() {
    // The status list is capped, so staging from a truncated one would silently leave files out of the commit.
    if (this.data?.truncated) {
      this.actionError = "Too many changed files to stage at once. Stage them in Changes, then commit."
      this.changed()
      return false
    }
    const paths = this.data?.entries.filter(entry => entry.worktree !== " ") ?? []
    this.exclusiveBusy = true
    this.actionError = undefined
    this.changed()
    try {
      for (const entry of paths) if (!await this.write({ kind: "stage", path: entry.path, previousPath: entry.previous_path ?? undefined })) return false
      return true
    } finally {
      this.exclusiveBusy = false
      this.changed()
    }
  }
  stage(action: IndexAction) {
    if (!this.root.directory || this.exclusiveBusy || this.staging.some(move =>
      [action.path, action.previousPath].some(path => path && (path === move.path || path === move.previousPath)))) return
    this.actionError = undefined
    const move: IndexMove = { action }
    this.moves.push(move)
    this.changed()
    this.tail = this.tail.then(async () => {
      if (await this.write(action)) move.refreshAt = this.revision + 1
      else this.moves = this.moves.filter(entry => entry !== move)
      this.refresh()
    })
  }
}

export function useComputerWorkingTrees(checkouts: Checkout[]) {
  const cache = useRef(new Map<string, WorkingTree>())
  const trees = useMemo(() => checkouts.map(checkout => {
    const key = fileRootKey(checkout.root)
    const cached = cache.current.get(key)
    if (cached?.access.invoke === checkout.access.invoke) return cached
    const tree = new WorkingTree(checkout)
    cache.current.set(key, tree)
    return tree
  }), [checkouts])
  const subscribe = useCallback((listener: () => void) => {
    const remove = trees.map(tree => tree.subscribe(listener))
    return () => remove.forEach(stop => stop())
  }, [trees])
  useSyncExternalStore(subscribe, () => trees.map(tree => tree.version).join(","))
  const refresh = useCallback(() => trees.forEach(tree => tree.refresh()), [trees])
  useEffect(() => {
    for (const [key, tree] of cache.current) {
      if (!trees.includes(tree) && !tree.busy) cache.current.delete(key)
    }
    refresh()
    window.addEventListener("focus", refresh)
    return () => window.removeEventListener("focus", refresh)
  }, [trees, refresh])
  return { trees, refresh }
}
