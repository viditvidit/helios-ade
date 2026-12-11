import { useSyncExternalStore } from "react"

/** Pages visited in one browser profile on this desktop. Private tabs keep no history. */
export type BrowserVisit = { url: string; title: string; at: number }

const limit = 300
const key = (profile: string) => `helios.browserHistory.${profile}`
const listeners = new Set<() => void>()
const cache = new Map<string, BrowserVisit[]>()
const empty: BrowserVisit[] = []

function read(profile: string): BrowserVisit[] {
  const cached = cache.get(profile)
  if (cached) return cached
  let visits = empty
  try {
    const saved = JSON.parse(localStorage.getItem(key(profile)) ?? "[]")
    if (Array.isArray(saved)) visits = saved.filter((visit): visit is BrowserVisit =>
      typeof visit?.url === "string" && typeof visit.title === "string" && typeof visit.at === "number")
  } catch { /* History is optional; a damaged entry starts empty. */ }
  cache.set(profile, visits)
  return visits
}

function write(profile: string, visits: BrowserVisit[]) {
  cache.set(profile, visits)
  try {
    if (visits.length) localStorage.setItem(key(profile), JSON.stringify(visits))
    else localStorage.removeItem(key(profile))
  } catch { /* Keep this session's history in memory when storage is full. */ }
  for (const listener of listeners) listener()
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", event => {
    if (!event.key?.startsWith("helios.browserHistory.")) return
    cache.delete(event.key.slice("helios.browserHistory.".length))
    for (const listener of listeners) listener()
  })
}

export function recordVisit(profile: string, url: string, title: string) {
  if (profile === "private" || !/^https?:/i.test(url)) return
  const visits = read(profile)
  const previous = visits.find(visit => visit.url === url)
  // Title reports repeat while a page is open; only a new title or a later visit changes the entry.
  if (previous && previous.title === (title || previous.title) && visits[0] === previous) return
  write(profile, [{ url, title: title || previous?.title || "", at: Date.now() }, ...visits.filter(visit => visit.url !== url)].slice(0, limit))
}

export function clearHistory(profile: string) {
  write(profile, empty)
}

/** Most recent visits whose address or title contains the query. */
export function matchingVisits(visits: readonly BrowserVisit[], query: string, count = 8) {
  const text = query.trim().toLowerCase()
  if (!text) return []
  return visits.filter(visit => visit.url.toLowerCase().includes(text) || visit.title.toLowerCase().includes(text)).slice(0, count)
}

export function useBrowserHistory(profile: string) {
  return useSyncExternalStore(listener => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }, () => profile === "private" ? empty : read(profile))
}
