import { useSyncExternalStore } from "react"

/** Pages visited in one browser profile on this desktop. Private tabs keep no history. */
export type BrowserVisit = { url: string; title: string; at: number; count?: number }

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

export function recordVisit(profile: string, url: string, title: string, favicon?: string | null) {
  if (profile === "private" || !/^https?:/i.test(url)) return
  if (favicon) rememberIcon(profile, url, favicon)
  const visits = read(profile)
  const previous = visits.find(visit => visit.url === url)
  // Title reports repeat while a page is open; only a new title or a later visit changes the entry.
  if (previous && previous.title === (title || previous.title) && visits[0] === previous) return
  // A repeated title report for the newest page is not another visit.
  const count = (previous?.count ?? 0) + (visits[0] === previous ? 0 : 1)
  write(profile, [{ url, title: title || previous?.title || "", at: Date.now(), count: Math.max(count, 1) },
    ...visits.filter(visit => visit.url !== url)].slice(0, limit))
}

export function clearHistory(profile: string) {
  write(profile, empty)
  icons.delete(profile)
  try { localStorage.removeItem(iconKey(profile)) } catch { /* Nothing saved to remove. */ }
}

/** One small PNG favicon per site, so suggestions can show it. The page reports at most 8 KB. */
const iconLimit = 150
const iconKey = (profile: string) => `helios.browserIcons.${profile}`
const icons = new Map<string, Record<string, string>>()

function readIcons(profile: string) {
  let saved = icons.get(profile)
  if (saved) return saved
  try {
    const parsed = JSON.parse(localStorage.getItem(iconKey(profile)) ?? "{}")
    saved = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, string> : {}
  } catch { saved = {} }
  icons.set(profile, saved)
  return saved
}

function rememberIcon(profile: string, url: string, favicon: string) {
  if (!favicon.startsWith("data:image/png;base64,")) return
  let host: string
  try { host = new URL(url).host } catch { return }
  const saved = readIcons(profile)
  if (saved[host] === favicon) return
  // Newest last; drop the oldest sites beyond the limit.
  const next = Object.fromEntries([...Object.entries(saved).filter(([key]) => key !== host), [host, favicon]].slice(-iconLimit))
  icons.set(profile, next)
  try { localStorage.setItem(iconKey(profile), JSON.stringify(next)) } catch { /* Icons are optional. */ }
}

export function siteIcon(profile: string, url: string) {
  try { return readIcons(profile)[new URL(url).host] } catch { return undefined }
}

const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)

/**
 * Visits matching the query, best first. A word of the title or host that starts with the query ranks
 * above a match inside the address; more visits rank higher, then recency. Pages on one site that share
 * a title, such as the steps of a sign-in, collapse to the shortest address.
 */
export type BrowserSuggestion = { kind: "site" | "page"; url: string; title: string }

/**
 * Up to two sites whose name starts with the query, each opening its most-visited page, then matching
 * pages from other sites.
 */
export function addressSuggestions(visits: readonly BrowserVisit[], query: string): BrowserSuggestion[] {
  const text = query.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, "")
  if (!text) return []
  const sites = new Map<string, { best: BrowserVisit; total: number }>()
  for (const visit of visits) {
    let page: URL
    try { page = new URL(visit.url) } catch { continue }
    const host = page.host.replace(/^www\./, "")
    if (!host.startsWith(text) && !host.split(".").slice(0, -1).some(label => label.startsWith(text))) continue
    const site = sites.get(page.origin)
    const visitCount = visit.count ?? 1
    if (!site) sites.set(page.origin, { best: visit, total: visitCount })
    else {
      site.total += visitCount
      if (visitCount > (site.best.count ?? 1) || (visitCount === (site.best.count ?? 1) && visit.url.length < site.best.url.length)) site.best = visit
    }
  }
  const topSites = [...sites.values()].sort((a, b) => b.total - a.total || b.best.at - a.best.at).slice(0, 2)
  const siteOrigins = new Set(topSites.map(site => new URL(site.best.url).origin))
  const pages = matchingVisits(visits, query).filter(visit => !siteOrigins.has(new URL(visit.url).origin))
  return [
    ...topSites.map(site => ({ kind: "site" as const, url: site.best.url, title: new URL(site.best.url).host.replace(/^www\./, "") })),
    ...pages.slice(0, 6 - topSites.length).map(visit => ({ kind: "page" as const, url: visit.url, title: visit.title })),
  ]
}

export function matchingVisits(visits: readonly BrowserVisit[], query: string, count = 6) {
  const text = query.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, "")
  if (!text) return []
  const best = new Map<string, { visit: BrowserVisit; score: number }>()
  for (const visit of visits) {
    let page: URL
    try { page = new URL(visit.url) } catch { continue }
    const host = page.host.replace(/^www\./, "")
    const prefix = [...words(visit.title), ...host.split(".")].some(word => word.startsWith(text)) || host.startsWith(text)
    if (!prefix && !visit.url.toLowerCase().includes(text) && !visit.title.toLowerCase().includes(text)) continue
    const score = (prefix ? 1000 : 0) + Math.min(visit.count ?? 1, 50) * 10
    const key = `${page.origin}\n${visit.title || page.pathname}`
    const current = best.get(key)
    if (!current || score > current.score || (score === current.score && visit.url.length < current.visit.url.length)) {
      best.set(key, { visit: current && current.visit.at > visit.at ? { ...visit, at: current.visit.at } : visit, score })
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score || b.visit.at - a.visit.at).slice(0, count).map(entry => entry.visit)
}

/** The address without scheme, `www.`, query, or fragment, for a compact suggestion row. */
export function shortAddress(url: string) {
  try {
    const page = new URL(url)
    return `${page.host.replace(/^www\./, "")}${page.pathname === "/" ? "" : page.pathname}`
  } catch { return url }
}

export function useBrowserHistory(profile: string) {
  return useSyncExternalStore(listener => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }, () => profile === "private" ? empty : read(profile))
}
