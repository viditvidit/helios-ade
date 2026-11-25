import { useEffect, useState } from "react"
import type { GitHubAction, GitHubRequest, GitHubScope, GitHubTarget } from "@/shared/github"
import type { WorkspaceRunner } from "@/shared/runner"

export type GitHubGateway = NonNullable<WorkspaceRunner["github"]>
export type ReadIssue = { code: string; message: string; operationId?: string }

export class GitHubFeedback extends Error {
  constructor(readonly issue: ReadIssue) { super(issue.message) }
}

export async function callGitHub<T>(gateway: GitHubGateway, target: GitHubTarget, action: GitHubAction, scope?: GitHubScope, signal?: AbortSignal) {
  const result = await gateway<T>({ target, scope, action }, signal)
  if (result.error) throw new GitHubFeedback(result.error)
  return result.data
}

export function useGitHubRead<T>(gateway: GitHubGateway, request?: GitHubRequest, revision = 0) {
  const key = request ? JSON.stringify(request) : ""
  const [result, setResult] = useState<{ key: string; revision: number; value?: T; issue?: ReadIssue }>()
  useEffect(() => {
    if (!key) return
    const { target, scope, action } = JSON.parse(key) as GitHubRequest
    const controller = new AbortController()
    void callGitHub<T>(gateway, target, action, scope, controller.signal).then(value => {
      if (!controller.signal.aborted) setResult({ key, revision, value })
    }, error => {
      if (controller.signal.aborted) return
      const issue = error instanceof GitHubFeedback ? error.issue : { code: "unavailable", message: error instanceof Error ? error.message : String(error) }
      setResult(previous => ({ key, revision, issue, value: previous?.key === key ? previous.value : undefined }))
    })
    return () => controller.abort()
  }, [gateway, key, revision])
  return { value: result?.key === key ? result.value : undefined, issue: result?.key === key ? result.issue : undefined,
    loading: Boolean(key) && (result?.key !== key || result.revision !== revision) }
}

export function localGitHubState<T>(key: string, fallback: T): T {
  try { const value = localStorage.getItem(key); return value === null ? fallback : JSON.parse(value) as T }
  catch { return fallback }
}

export function saveGitHubState(key: string, value: unknown) {
  if (value === undefined) localStorage.removeItem(key)
  else localStorage.setItem(key, JSON.stringify(value))
}
