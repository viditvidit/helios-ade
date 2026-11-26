import { useState } from "react"
import type { GitHubScope, GitHubTarget, GitHubWrite } from "@/shared/github"
import { callGitHub, GitHubFeedback, invalidateGitHubReads, localGitHubState, saveGitHubState, type GitHubGateway } from "./githubClient"

export function useGitHubWrite(gateway: GitHubGateway, target: GitHubTarget, scope: GitHubScope, key: string, refresh: () => void) {
  const storage = `helios.github.pending.${JSON.stringify([target.projectId, target.hostId, scope.accountId, scope.repo, key])}`
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [pending, setPending] = useState(() => localGitHubState<string | undefined>(storage, undefined))

  function retain(id?: string) {
    setPending(id)
    try { saveGitHubState(storage, id) } catch { /* The owning hub still retains the operation receipt. */ }
  }

  async function write<T = object>(change: GitHubWrite, onError?: (message: string) => void) {
    if (busy || pending) return
    setBusy(true); setError("")
    const id = crypto.randomUUID()
    retain(id)
    try {
      const result = await callGitHub<T>(gateway, target, { kind: "write", id, change }, scope)
      invalidateGitHubReads(gateway, scope)
      retain()
      refresh()
      return result
    } catch (error) {
      if (error instanceof GitHubFeedback && error.issue.code !== "uncertain") {
        retain()
        if (error.issue.code === "changed") refresh()
      }
      else retain(error instanceof GitHubFeedback ? error.issue.operationId ?? id : id)
      const message = error instanceof Error ? error.message : String(error)
      setError(message)
      onError?.(message)
      return undefined
    } finally { setBusy(false) }
  }

  async function reconcile() {
    if (!pending || busy) return
    setBusy(true); setError("")
    try {
      await callGitHub(gateway, target, { kind: "reconcile", id: pending }, scope)
      retain()
      refresh()
    } catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setBusy(false) }
  }
  return { write, reconcile, pending, busy, error }
}
