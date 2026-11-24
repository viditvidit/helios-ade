import type { WorkspaceAccess } from "@/shared/hosts"
import { useWorkspaceAccess } from "@/features/Hub/workspaceAccess"
import { useToast } from "@/components/ui/toast"
import { useEffect, useRef, useState } from "react"
import type { Change } from "@/shared/runner"
import { useProjectRead } from "./useProjectRead"

export type Counts = { additions?: number | null; deletions?: number | null }
export type GitChange = { path: string; previous_path?: string | null; index: string; worktree: string; deleted: boolean; staged_counts: Counts | null; unstaged_counts: Counts | null }
export type GitChanges = { repository: boolean; branch: string | null; detached: boolean; has_staged: boolean; entries: GitChange[]; total_files: number; truncated: boolean; totals: Counts | null }
export type GitBranches = { local: string[]; remote: string[]; protected_branches: string[]; has_remote: boolean }
export type IndexAction = { kind: "stage" | "unstage"; path: string; previousPath?: string }
type GitAction =
  | { kind: "switchBranch"; name: string; remote: boolean }
  | { kind: "createBranch"; name: string }
  | { kind: "renameBranch"; name: string; newName: string }
  | { kind: "deleteBranch"; name: string }
  | { kind: "commit"; message: string }
  | { kind: "fetch" | "pull" | "push" }
type IndexMove = { action: IndexAction; scope: string; invoke: WorkspaceAccess["invoke"]; refreshAt?: number }

function unconfirmedMoves(moves: IndexMove[], readRevision?: number) {
  return moves.filter(move => move.refreshAt === undefined || readRevision === undefined || readRevision < move.refreshAt)
}

export function workingTreeChangeCount(data: GitChanges | undefined, reported: Change[]) {
  return data?.repository ? data.total_files : reported.length
}

export function useWorkingTree(directory: string | undefined, access?: WorkspaceAccess) {
  const inherited = useWorkspaceAccess()
  const toast = useToast()
  const { invoke, id } = access ?? inherited
  const scope = JSON.stringify([directory, id])
  const result = useProjectRead<GitChanges>("project_changes", directory, "", undefined, undefined, access)
  const { refresh, readRevision } = result
  const actionInProgress = useRef(false)
  const stageTail = useRef<Promise<void>>(undefined)
  const [pending, setPending] = useState<{ directory: string; updatesFiles: boolean }>()
  const [indexMoves, setIndexMoves] = useState<IndexMove[]>([])
  const [filesRevision, setFilesRevision] = useState(0)
  const outstanding = unconfirmedMoves(indexMoves, readRevision)
  const staging = outstanding.filter(move => move.scope === scope && move.invoke === invoke).map(move => move.action)

  useEffect(() => {
    if (!directory) return
    window.addEventListener("focus", refresh)
    return () => window.removeEventListener("focus", refresh)
  }, [directory, refresh])

  useEffect(() => {
    setIndexMoves(current => {
      const remaining = unconfirmedMoves(current, readRevision)
      return remaining.length === current.length ? current : remaining
    })
  }, [readRevision])

  async function write(action: GitAction | IndexAction) {
    try {
      await invoke("project_git_action", { directory, action })
      return true
    } catch (error) {
      toast(`Git action failed. ${error instanceof Error ? error.message : String(error)}`, true)
      return false
    }
  }

  async function act(action: GitAction) {
    if (!directory || actionInProgress.current || stageTail.current || outstanding.length) return false
    const updatesFiles = action.kind === "switchBranch" || action.kind === "createBranch" || action.kind === "pull"
    actionInProgress.current = true
    setPending({ directory, updatesFiles })
    try {
      const success = await write(action)
      if (success && updatesFiles) setFilesRevision((value) => value + 1)
      return success
    } finally {
      refresh()
      setPending(undefined)
      actionInProgress.current = false
    }
  }

  function stage(action: IndexAction) {
    if (!directory || actionInProgress.current || staging.some(move =>
      [action.path, action.previousPath].some(path => path && (path === move.path || path === move.previousPath)))) return
    const move = { action, scope, invoke }
    setIndexMoves(current => [...current, move])
    // Each click belongs to the selected checkout, and Git index writes must run serially.
    const task = (stageTail.current ?? Promise.resolve()).then(async () => {
      const success = await write(action)
      const refreshAt = refresh()
      setIndexMoves(current => success
        ? current.map(item => item === move ? { ...move, refreshAt } : item)
        : current.filter(item => item !== move))
    }).finally(() => { if (stageTail.current === task) stageTail.current = undefined })
    stageTail.current = task
  }

  return {
    ...result, act, stage, staging, filesRevision,
    busy: Boolean(pending || outstanding.length),
    exclusiveBusy: Boolean(pending),
    updatingFiles: pending?.directory === directory && !!pending?.updatesFiles,
  }
}

export type WorkingTree = ReturnType<typeof useWorkingTree>
