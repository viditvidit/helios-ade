import { useSyncExternalStore } from "react"
import type { FileRoot } from "@/features/Sessions"
import { sameFileRoot } from "../projectRoots"

// `/pr` in a chat asks the Changes Git action on that chat's checkout to commit, push, and create a pull request once it can.
type Request = { root: FileRoot; at: number }
const requests = new Map<string, Request>()
const listeners = new Set<() => void>()
let version = 0
const expiresMs = 30_000

export function requestPullRequest(threadId: string, root: FileRoot) {
  requests.set(threadId, { root, at: Date.now() })
  version++
  for (const listener of listeners) listener()
}

/** The checkout a chat's unexpired request is for, so Changes can select it. */
export function pendingPullRequest(threadId: string) {
  const request = requests.get(threadId)
  return request && Date.now() - request.at < expiresMs ? request.root : undefined
}

/** Claims a chat's pending request only from its own checkout; a request nothing picks up soon after expires. */
export function takePullRequest(threadId: string, root: FileRoot) {
  const pending = pendingPullRequest(threadId)
  if (!pending) { requests.delete(threadId); return false }
  if (!sameFileRoot(pending, root)) return false
  requests.delete(threadId)
  return true
}

export function usePullRequestRequests() {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => listeners.delete(listener) }, () => version)
}
