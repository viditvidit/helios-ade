import type { WorkspaceAccess } from "@/shared/hosts"
import { useWorkspaceAccess } from "@/features/Hub/workspaceAccess"
import { useEffect, useRef, useState } from "react"
import type { Change } from "@/shared/runner"
import { useProjectRead } from "./useProjectRead"

export type Counts = { additions?: number | null; deletions?: number | null }
export type GitChange = { path: string; previous_path?: string | null; index: string; worktree: string; deleted: boolean; staged_counts: Counts | null; unstaged_counts: Counts | null }
export type GitChanges = { repository: boolean; branch: string | null; detached: boolean; has_staged: boolean; entries: GitChange[]; total_files: number; truncated: boolean; totals: Counts | null }
export type GitBranches = { local: string[]; remote: string[]; protected_branches: string[]; has_remote: boolean }
type GitAction =
  | { kind: "switchBranch"; name: string; remote: boolean }
  | { kind: "createBranch"; name: string }
  | { kind: "renameBranch"; name: string; newName: string }
  | { kind: "deleteBranch"; name: string }
  | { kind: "stage" | "unstage"; path: string; previousPath?: string }
  | { kind: "commit"; message: string }
  | { kind: "fetch" | "pull" | "push" }

export function workingTreeChangeCount(data: GitChanges | undefined, reported: Change[]) {
  return data?.repository ? data.total_files : reported.length
}

export function useWorkingTree(directory: string | undefined, access?: WorkspaceAccess) {
  const inherited = useWorkspaceAccess()
  const { invoke } = access ?? inherited
  const result = useProjectRead<GitChanges>("project_changes", directory, "", undefined, undefined, access)
  const { refresh } = result
  const actionInProgress = useRef(false)
  const [pending, setPending] = useState<{ directory: string; updatesFiles: boolean }>()
  const scope = (access ?? inherited).id
  const [failure, setFailure] = useState<{ directory: string; scope?: string; message: string }>()
  const [filesRevision, setFilesRevision] = useState(0)

  useEffect(() => {
    if (!directory) return
    window.addEventListener("focus", refresh)
    return () => window.removeEventListener("focus", refresh)
  }, [directory, refresh])

  async function act(action: GitAction) {
    if (!directory || actionInProgress.current) return false
    const updatesFiles = action.kind === "switchBranch" || action.kind === "createBranch" || action.kind === "pull"
    actionInProgress.current = true
    setPending({ directory, updatesFiles })
    setFailure(undefined)
    try {
      await invoke("project_git_action", { directory, action })
      if (updatesFiles) setFilesRevision((value) => value + 1)
      return true
    } catch (error) {
      setFailure({ directory, scope, message: String(error) })
      return false
    } finally {
      refresh()
      setPending(undefined)
      actionInProgress.current = false
    }
  }

  return {
    ...result, act, filesRevision,
    busy: Boolean(pending),
    updatingFiles: pending?.directory === directory && !!pending?.updatesFiles,
    actionError: failure?.directory === directory && failure?.scope === scope ? failure?.message : undefined,
    dismissError: () => setFailure(undefined),
  }
}

export type WorkingTree = ReturnType<typeof useWorkingTree>
