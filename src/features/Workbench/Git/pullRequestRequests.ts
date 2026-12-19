import { useSyncExternalStore } from "react"

// `/pr` in a chat asks that chat's Changes Git action to commit, push, and create a pull request once it can.
const requests = new Map<string, number>()
const listeners = new Set<() => void>()
let version = 0
const expiresMs = 30_000

export function requestPullRequest(threadId: string) {
  requests.set(threadId, Date.now())
  version++
  for (const listener of listeners) listener()
}

/** Claims a chat's pending request; a request that no Changes view picked up soon after expires. */
export function takePullRequest(threadId: string) {
  const at = requests.get(threadId)
  requests.delete(threadId)
  return at !== undefined && Date.now() - at < expiresMs
}

export function usePullRequestRequests() {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => listeners.delete(listener) }, () => version)
}
