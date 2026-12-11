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
    // Another window saved or cleared; reread so this window never writes back stale entries.
    if (event.key?.startsWith("helios.browserIcons.")) icons.delete(event.key.slice("helios.browserIcons.".length))
    if (!event.key?.startsWith("helios.browserHistory.")) return
    cache.delete(event.key.slice("helios.browserHistory.".length))
    for (const listener of listeners) listener()
  })
}

/** Records a navigation (`arrived`) or a later title for a page already open in the same view. */
export function recordVisit(profile: string, url: string, title: string, arrived: boolean) {
  if (profile === "private" || !/^https?:/i.test(url)) return
  const visits = read(profile)
  const previous = visits.find(visit => visit.url === url)
  if (!arrived && previous && (!title || previous.title === title)) return
  const entry = { url, title: title || previous?.title || "", at: arrived || !previous ? Date.now() : previous.at,
    count: (previous?.count ?? 0) + (arrived || !previous ? 1 : 0) }
  write(profile, arrived || !previous
    ? [entry, ...visits.filter(visit => visit.url !== url)].slice(0, limit)
    : visits.map(visit => visit === previous ? entry : visit))
}

export function clearHistory(profile: string) {
  write(profile, empty)
  icons.delete(profile)
  try { localStorage.removeItem(iconKey(profile)) } catch { /* Nothing saved to remove. */ }
}

/** One small PNG favicon per site, so suggestions can show it. The page reports at most 8 KB. */
// Icons can be up to 8 KB of base64 each; keep the per-profile total well under the storage quota.
const iconLimit = 60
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

export function rememberIcon(profile: string, url: string, favicon: string) {
  if (profile === "private" || !/^https?:/i.test(url) || !favicon.startsWith("data:image/png;base64,")) return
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
  const pages = matchingVisits(visits, query, 6 - topSites.length, siteOrigins)
  return [
    ...topSites.map(site => ({ kind: "site" as const, url: site.best.url, title: new URL(site.best.url).host.replace(/^www\./, "") })),
    ...pages.map(visit => ({ kind: "page" as const, url: visit.url, title: visit.title })),
  ]
}

export function matchingVisits(visits: readonly BrowserVisit[], query: string, count = 6, skipOrigins?: ReadonlySet<string>) {
  const text = query.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, "")
  if (!text) return []
  const groups = new Map<string, { visit: BrowserVisit; prefix: boolean; total: number; at: number }>()
  for (const visit of visits) {
    let page: URL
    try { page = new URL(visit.url) } catch { continue }
    if (skipOrigins?.has(page.origin)) continue
    const host = page.host.replace(/^www\./, "")
    const prefix = [...words(visit.title), ...host.split(".")].some(word => word.startsWith(text)) || host.startsWith(text)
    if (!prefix && !visit.url.toLowerCase().includes(text) && !visit.title.toLowerCase().includes(text)) continue
    const key = `${page.origin}\n${visit.title || page.pathname}`
    const group = groups.get(key)
    if (!group) { groups.set(key, { visit, prefix, total: visit.count ?? 1, at: visit.at }); continue }
    group.prefix ||= prefix
    group.total += visit.count ?? 1
    group.at = Math.max(group.at, visit.at)
    if (visit.url.length < group.visit.url.length) group.visit = visit
  }
  return [...groups.values()]
    .sort((a, b) => Number(b.prefix) - Number(a.prefix) || b.total - a.total || b.at - a.at)
    .slice(0, count).map(group => group.visit)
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
