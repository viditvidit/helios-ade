import { useEffect, useRef, useState } from "react"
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

type CachedRead<T> = { value?: T; pending?: Promise<T>; expires: number; forced?: boolean }
const readCaches = new WeakMap<GitHubGateway, Map<string, CachedRead<unknown>>>()

function readKey({ target, scope, action }: GitHubRequest) {
  const { projectId, hostId, directory, threadId } = target
  const selected = scope && { remote: scope.remote, repo: scope.repo, accountId: scope.accountId }
  return JSON.stringify({ target: { projectId, hostId, directory, threadId }, scope: selected, action })
}

function readCache(gateway: GitHubGateway) {
  let cache = readCaches.get(gateway)
  if (!cache) { cache = new Map(); readCaches.set(gateway, cache) }
  return cache
}

export function readGitHub<T>(gateway: GitHubGateway, request: GitHubRequest, force = false): Promise<T> {
  const cache = readCache(gateway)
  const key = readKey(request)
  const previous = cache.get(key) as CachedRead<T> | undefined
  if (previous?.pending && (!force || previous.forced)) return previous.pending
  if (!force && previous?.value !== undefined && previous.expires > Date.now()) return Promise.resolve(previous.value)
  const entry: CachedRead<T> = { value: previous?.value, expires: 0, forced: force }
  const pending = gateway<T>({ ...request, ...(force && { refresh: true }) }).then(result => {
    if (result.error) {
      if (cache.get(key) === entry && ["signed-out", "account-changed", "forbidden", "changed"].includes(result.error.code)) cache.delete(key)
      throw new GitHubFeedback(result.error)
    }
    entry.value = result.data
    entry.expires = Date.now() + 60_000
    return result.data
  }).finally(() => { entry.pending = undefined })
  entry.pending = pending
  cache.delete(key)
  cache.set(key, entry)
  if (cache.size > 128) cache.delete(cache.keys().next().value!)
  return pending
}

export function invalidateGitHubReads(gateway: GitHubGateway, scope: GitHubScope) {
  const cache = readCache(gateway)
  for (const [key, entry] of cache) {
    const request = JSON.parse(key) as GitHubRequest
    if (request.scope?.repo === scope.repo) {
      // A read started before a write may still resolve, but it must not repopulate this cache.
      cache.set(key, { value: entry.value, expires: 0 })
    }
  }
}

export function useGitHubRead<T>(gateway: GitHubGateway, request?: GitHubRequest, revision = 0) {
  const key = request ? readKey(request) : ""
  const [result, setResult] = useState<{ key: string; revision: number; value?: T; issue?: ReadIssue }>()
  const previous = useRef({ key, revision })
  useEffect(() => {
    if (!key) return
    const force = previous.current.key === key && previous.current.revision !== revision
    previous.current = { key, revision }
    let active = true
    void readGitHub<T>(gateway, JSON.parse(key), force).then(value => {
      if (active) setResult({ key, revision, value })
    }, error => {
      if (!active) return
      const issue = error instanceof GitHubFeedback ? error.issue : { code: "unavailable", message: error instanceof Error ? error.message : String(error) }
      setResult({ key, revision, issue })
    })
    return () => { active = false }
  }, [gateway, key, revision])
  const current = result?.key === key ? result : undefined
  const cached = readCache(gateway).get(key) as CachedRead<T> | undefined
  const value = current?.value ?? cached?.value
  const force = previous.current.key === key && previous.current.revision !== revision
  const refreshing = Boolean(key) && current?.revision !== revision && (force || !cached || cached.expires <= Date.now())
  return { value, issue: current?.issue, loading: refreshing && value === undefined, refreshing }
}

export function localGitHubState<T>(key: string, fallback: T): T {
  try { const value = localStorage.getItem(key); return value === null ? fallback : JSON.parse(value) as T }
  catch { return fallback }
}

export function saveGitHubState(key: string, value: unknown) {
  if (value === undefined) localStorage.removeItem(key)
  else localStorage.setItem(key, JSON.stringify(value))
}
