import { startTransition, useEffect, useEffectEvent, useReducer } from "react"
import type { GitChanges } from "@/features/Workbench"
import type { WorkspaceAccess } from "@/shared/hosts"

/** `changes` reads the checkout's uncommitted files instead of a branch or pull request. */
export type GitQuery = { changes?: true; directory: string; access?: WorkspaceAccess; path: string; computerId?: string }
export type PullRequestState = "open" | "draft" | "closed" | "merged"

export function pullRequestsForQuery(path: string, data?: string) {
  const explicit = path.startsWith("https://github.com/")
  return (data?.split("\n") ?? []).flatMap<{ url: string; state: PullRequestState }>(line => {
    const [branch, state, url] = line.split("\t")
    if (!(explicit ? url === path : branch === path) || !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(url)) return []
    if (state !== "open" && state !== "closed" && state !== "merged" && state !== "draft") return []
    return [{ url, state }]
  })
}

/** The state a chat shows for its branch or link: an open pull request before a finished one. */
export function pullRequestState(path: string, data?: string) {
  const rows = pullRequestsForQuery(path, data)
  return (rows.find(row => row.state === "open" || row.state === "draft") ?? rows[0])?.state
}

type Read = { query: GitQuery; after?: number }
type Entry = {
  id: number
  data?: string
  changes?: GitChanges
  nextRead: number
  checkedAt: number
  pending?: boolean
  listeners: Set<() => void>
}

// Keyed by computer and checkout: each remote chat has its own access object, even for a checkout they share.
const cache = new Map<string, Entry>()
const interval = 60_000
const changesInterval = 15_000
type Lane = { active: number; waiting: (() => Promise<void>)[] }
// Separate lanes keep a slow computer or GitHub from holding up local line counts.
const lanes: Record<"local" | "github" | "remote", Lane> = {
  local: { active: 0, waiting: [] }, github: { active: 0, waiting: [] }, remote: { active: 0, waiting: [] },
}
let nextId = 0

export function chatGitStatus({ access, computerId, directory, path, changes }: GitQuery) {
  if (!access) return
  const key = JSON.stringify([computerId ?? access.id ?? "local", directory, path, changes])
  let entry = cache.get(key)
  if (!entry) cache.set(key, entry = { id: nextId++, nextRead: 0, checkedAt: 0, listeners: new Set() })
  return entry
}

function drain(lane: Lane) {
  while (lane.active < 2 && lane.waiting.length) {
    const run = lane.waiting.shift()!
    lane.active++
    void run().finally(() => {
      lane.active--
      drain(lane)
    })
  }
}

function refresh({ query, after = 0 }: Read, entry: Entry) {
  const { access, directory, path } = query
  if (!access || entry.pending || (Date.now() < entry.nextRead && entry.checkedAt >= after)) return
  const explicit = path.startsWith("https://github.com/")
  const lane = lanes[access.remote(directory) ? "remote" : query.changes ? "local" : "github"]
  entry.pending = true
  lane.waiting.push(async () => {
    if (!entry.listeners.size || document.hidden) {
      entry.pending = false
      return
    }
    const checkedAt = Date.now()
    let data: string | undefined
    let changes: GitChanges | undefined
    try {
      if (query.changes) changes = await access.invoke<GitChanges>("project_changes", { directory })
      else data = await access.invoke<string>("project_branch_prs", { directory, path, mergeStatus: !explicit })
    } catch {
      // Leave the status unknown until the owning computer can answer.
    }
    const same = entry.checkedAt > 0 && data === entry.data && JSON.stringify(changes) === JSON.stringify(entry.changes)
    entry.data = data
    entry.changes = changes
    entry.checkedAt = checkedAt
    entry.nextRead = explicit && data?.split("\t")[1] === "merged" ? Infinity : checkedAt + (query.changes && !access.remote(directory) ? changesInterval : interval)
    entry.pending = false
    if (!same) for (const notify of entry.listeners) notify()
  })
  drain(lane)
}

export function useChatGitReads(reads: Read[]) {
  const [, redraw] = useReducer(value => value + 1, 0)
  const entries = new Map<Entry, Read>()
  for (const read of reads) {
    const entry = chatGitStatus(read.query)
    if (entry && (!entries.has(entry) || (read.after ?? 0) > (entries.get(entry)?.after ?? 0))) entries.set(entry, read)
  }
  const key = [...entries].sort(([a], [b]) => a.id - b.id).map(([entry, read]) => `${entry.id}:${read.after ?? 0}`).join(",")
  const observe = useEffectEvent(() => {
    if (!entries.size) return
    let redrawTimer: number | undefined
    const notify = () => { redrawTimer ??= window.setTimeout(() => { redrawTimer = undefined; startTransition(redraw) }, 50) }
    const poll = () => {
      if (!document.hidden) for (const [entry, read] of entries) refresh(read, entry)
    }
    for (const entry of entries.keys()) entry.listeners.add(notify)
    poll()
    const timer = window.setInterval(poll, [...entries.values()].some(read => read.query.changes) ? changesInterval : interval)
    document.addEventListener("visibilitychange", poll)
    return () => {
      window.clearTimeout(redrawTimer)
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", poll)
      for (const entry of entries.keys()) entry.listeners.delete(notify)
    }
  })
  useEffect(() => observe(), [key])
}

export function useChatGitStatus(query: GitQuery) {
  useChatGitReads([{ query }])
  return chatGitStatus(query)
}
