import { useEffect, useReducer } from "react"
import type { WorkspaceAccess } from "@/shared/hosts"

export type GitQuery = { directory: string; access?: WorkspaceAccess; path: string; computerId?: string }

type Entry = { data?: string; nextRead: number; pending?: Promise<void> }
const cache = new WeakMap<WorkspaceAccess, Map<string, Entry>>()
const interval = 60_000

function entryFor({ access, directory, path }: GitQuery) {
  if (!access) return
  let entries = cache.get(access)
  if (!entries) cache.set(access, entries = new Map())
  const key = JSON.stringify([directory, path])
  const entry = entries.get(key) ?? { nextRead: 0 }
  entries.set(key, entry)
  return entry
}

function read(entry: Entry, { access, directory, path }: GitQuery) {
  entry.pending = access!.invoke<string>("project_branch_prs", { directory, path }).then(data => {
    entry.data = data
    const states = data.trim().split("\n").map(line => line.split("\t")[1])
    const settled = states.every(state => state === "closed" || state === "merged")
    entry.nextRead = settled ? Infinity : Date.now() + interval
  }, () => { entry.nextRead = Date.now() + interval }).finally(() => { entry.pending = undefined })
}

// Reads statuses for rows that are not on screen yet, so opening a group shows its icons immediately.
export function preloadChatGitStatus(queries: GitQuery[]) {
  const waiting = queries.slice()
  let cancelled = false
  async function work() {
    for (let query = waiting.shift(); query && !cancelled; query = waiting.shift()) {
      const entry = entryFor(query)
      if (!entry || entry.pending || Date.now() < entry.nextRead) continue
      read(entry, query)
      await entry.pending
    }
  }
  const timer = window.setTimeout(() => { void work(); void work() }, 400)
  return () => { cancelled = true; window.clearTimeout(timer) }
}

export function useChatGitStatus(query: GitQuery) {
  const { access, directory, path } = query
  const entry = entryFor(query)
  const [, redraw] = useReducer(value => value + 1, 0)
  useEffect(() => {
    if (!access || !entry) return
    let mounted = true
    let timer: number
    async function refresh() {
      if (!mounted || !entry || !access || document.hidden) return
      window.clearTimeout(timer)
      if (!entry.pending && Date.now() >= entry.nextRead) {
        read(entry, { access, directory, path })
      }
      await entry.pending
      if (!mounted) return
      redraw()
      window.clearTimeout(timer)
      if (Number.isFinite(entry.nextRead)) timer = window.setTimeout(refresh, Math.max(0, entry.nextRead - Date.now()))
    }
    void refresh()
    document.addEventListener("visibilitychange", refresh)
    return () => {
      mounted = false
      window.clearTimeout(timer)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [access, directory, path, entry])
  return entry
}
