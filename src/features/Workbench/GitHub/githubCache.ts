import { useEffect, useMemo, useState } from "react"
import { type GitHubImage, type GitHubRef, type GitHubRequest, type GitHubRoute, type GitHubView } from "@/shared/github"
import type { WorkspaceRunner } from "@/shared/runner"
import { summaryOf, type FileRoot, type Session } from "@/features/Sessions"

export type ReadGitHub = NonNullable<WorkspaceRunner["readGitHub"]>
type Entry = { promise: Promise<unknown>; value?: unknown; at: number }

// Shared by prefetching and GitHub tabs, so a tab opened from a reply shows its item immediately.
const entries = new Map<string, Entry>()
const cacheLimit = 200
const fresh = 30_000
// The hub ignores a reference's anchor, so one item is cached once however it was linked.
const key = ({ hostId, directory, read }: GitHubRequest) => JSON.stringify([hostId, directory,
  read?.kind === "item" ? { ...read, ref: { ...read.ref, anchor: undefined } } : read])

/** Reads through the cache. A fresh or in-flight read is shared; `refresh` asks GitHub again. */
export function readGitHubCached<T>(read: ReadGitHub, request: GitHubRequest & { read: object }, refresh = false): Promise<T> {
  const id = key(request)
  const saved = entries.get(id)
  if (saved && !refresh && (saved.value === undefined || Date.now() - saved.at < fresh)) {
    entries.delete(id)
    entries.set(id, saved)
    return saved.promise as Promise<T>
  }
  const previous = saved?.value
  // An unchanged revalidation keeps the cached object, so an open tab doesn't re-render (and jolt) mid-scroll.
  const promise = read({ ...request, refresh }).then(value =>
    previous !== undefined && JSON.stringify(previous) === JSON.stringify(value) ? previous : value)
  const entry: Entry = { promise, at: Date.now(), value: previous }
  entries.delete(id)
  entries.set(id, entry)
  while (entries.size > cacheLimit) {
    const oldest = entries.keys().next().value
    if (oldest === undefined || oldest === id) break
    entries.delete(oldest)
  }
  entry.promise.then(value => { entry.value = value; entry.at = Date.now() }, () => { if (entries.get(id) === entry) entries.delete(id) })
  return entry.promise as Promise<T>
}

/**
 * Shows the last known value at once and revalidates it. `revision` forces a fresh read after Refresh or a write.
 * `pollMs` re-reads quietly while the window is visible: it never sets `loading`, ignores errors, and keeps the
 * same value object when GitHub returned the same data, so an unchanged poll renders nothing.
 * A dynamic interval can stop polling on terminal states. These readers receive poll errors to show their fallback.
 */
export function useGitHubRead<T>(read: ReadGitHub, request: GitHubRequest & { read: object }, revision = 0, poll?: number | ((value?: T) => number | undefined)) {
  const id = key(request)
  const [state, setState] = useState<{ id: string; value?: T; error?: string; loading: boolean }>(() =>
    ({ id, value: entries.get(id)?.value as T | undefined, loading: true }))
  const current = state.id === id ? state : { id, value: entries.get(id)?.value as T | undefined, loading: true }
  useEffect(() => {
    let live = true
    setState(previous => ({ ...(previous.id === id ? previous : { id, value: entries.get(id)?.value as T | undefined }), loading: true }))
    readGitHubCached<T>(read, request, revision > 0).then(value => { if (live) setState({ id, value, loading: false }) },
      error => { if (live) setState(previous => ({ id, value: previous.id === id ? previous.value : undefined, loading: false, error: error instanceof Error ? error.message : String(error) })) })
    return () => { live = false }
  }, [id, revision]) // eslint-disable-line react-hooks/exhaustive-deps
  const dynamic = typeof poll === "function"
  const pollMs = dynamic ? poll(current.value) : poll
  useEffect(() => {
    if (!pollMs) return
    let live = true
    const timer = window.setInterval(() => {
      if (document.hidden) return
      readGitHubCached<T>(read, request, true).then(value => {
        if (live) setState(previous => previous.id === id && previous.value === value && !previous.error ? previous : { id, value, loading: false })
      }, error => {
        if (live && dynamic) setState(previous => previous.id === id ? { ...previous, error: String(error) } : previous)
      })
    }, pollMs)
    return () => { live = false; window.clearInterval(timer) }
  }, [id, pollMs, dynamic]) // eslint-disable-line react-hooks/exhaustive-deps
  return current
}

// Images keep their own small cache with a byte budget, so large screenshots can't push items out above or bloat memory.
const images = new Map<string, { promise: Promise<string>; chars: number }>()
const maxGitHubImageChars = 32_000_000
let gitHubImageChars = 0

function evictGitHubImages(keep?: string) {
  for (const [key, entry] of images) {
    if (key === keep) continue
    if (images.size <= 48 && gitHubImageChars <= maxGitHubImageChars) break
    images.delete(key)
    gitHubImageChars -= entry.chars
  }
}

/** Reads an image GitHub hosts through the checkout's GitHub login and resolves to a data URL. A failed read is forgotten. */
export function readGitHubImage(read: ReadGitHub, route: GitHubRoute, url: string) {
  const id = JSON.stringify([route.hostId, route.directory, url])
  const saved = images.get(id)
  if (saved) {
    images.delete(id)
    images.set(id, saved)
    return saved.promise
  }
  const entry = {
    chars: 0,
    promise: read({ ...route, read: { kind: "image", url } }).then(result => {
      const data = (result as GitHubImage).data
      if (images.get(id) === entry) {
        entry.chars = data.length
        gitHubImageChars += entry.chars
        evictGitHubImages(id)
      }
      return data
    }),
  }
  entry.promise.catch(() => {
    if (images.get(id) === entry) {
      images.delete(id)
      gitHubImageChars -= entry.chars
    }
  })
  images.set(id, entry)
  evictGitHubImages(id)
  return entry.promise
}

/** Prefetches items, and the first page of files for pull requests, a few at a time. */
export function prefetchGitHub(read: ReadGitHub, items: { route: GitHubRoute; ref: GitHubRef }[]) {
  let cancelled = false
  const queue = [...items]
  const next = async (): Promise<void> => {
    const item = queue.shift()
    if (!item || cancelled) return
    const view = await readGitHubCached<GitHubView>(read, { ...item.route, read: { kind: "item", ref: item.ref } }).catch(() => undefined)
    if (view?.kind === "pull" && !cancelled) {
      await readGitHubCached(read, { ...item.route, read: { kind: "files", repo: view.repo, number: view.number, page: 1 } }).catch(() => undefined)
    }
    return next()
  }
  for (let i = 0; i < 3; i++) void next()
  return () => { cancelled = true }
}

const prefetchLimit = 12

/** Preloads GitHub items linked from a chat and its side chats, newest first, on each reply's recorded checkout. */
export function useGitHubPrefetch(read: ReadGitHub | undefined, projectId: string, chats: readonly Session[],
  rootFor: (chatId: string, runId: string) => FileRoot | undefined, fallback?: FileRoot) {
  const items = useMemo(() => {
    const seen = new Set<string>()
    const found: { route: GitHubRoute; ref: GitHubRef }[] = []
    for (const chat of chats) for (const { runId, ref } of summaryOf(chat).githubRefs) {
      const root = rootFor(chat.id, runId) ?? fallback
      if (!root) continue
      const route = { projectId, threadId: chat.id, hostId: root.computerId, directory: root.directory }
      const id = JSON.stringify([route.hostId, route.directory, ref])
      if (seen.has(id) || found.length >= prefetchLimit) continue
      seen.add(id)
      found.push({ route, ref })
    }
    return found
  }, [chats, projectId, fallback?.computerId, fallback?.directory]) // eslint-disable-line react-hooks/exhaustive-deps
  const signature = JSON.stringify(items)
  useEffect(() => read && items.length ? prefetchGitHub(read, items) : undefined, [read, signature]) // eslint-disable-line react-hooks/exhaustive-deps
}
