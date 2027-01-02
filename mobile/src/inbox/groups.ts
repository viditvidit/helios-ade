import type { Inbox, InboxChat, TileStatus } from "@/hub"
import type { ChatSort } from "./use-grouping"

export const statusLabels: Record<TileStatus, string> = { attention: "Needs Attention", working: "Working", review: "Review", completed: "Completed" }

export type InboxSection = { id: string; title: string; count: number; data: InboxChat[] }

function compare(sort: ChatSort, a: string, b: string, timeA: number, timeB: number) {
  if (sort === "title") return a.localeCompare(b) || timeB - timeA
  return sort === "oldest" ? timeA - timeB : timeB - timeA
}

export function filterChats({ chats, projects }: Inbox, computerId: string | undefined, query: string, sort: ChatSort) {
  const text = query.trim().toLowerCase()
  const names = new Map(projects.map(project => [project.id, project.name]))
  return chats
    .filter(chat => !computerId || chat.computerId === computerId)
    .filter(chat => !text || [chat.title, chat.folder, names.get(chat.projectId)].some(value => value?.toLowerCase().includes(text)))
    .sort((a, b) => compare(sort, a.title, b.title, a.updatedAt, b.updatedAt))
}

/** Match the desktop sidebar, where open chats without live work also belong to Working. */
export function activityGroup(chat: InboxChat) {
  if (chat.status === "attention" || chat.status === "completed") return chat.status
  if (chat.pinned) return "pinned"
  return chat.status === "review" ? "review" : "working"
}

export const activityGroups = ["pinned", "attention", "review", "working"] as const

export function statusSections(chats: InboxChat[]): InboxSection[] {
  const labels = { pinned: "Pinned", ...statusLabels }
  return ([...activityGroups, "completed"] as const).map(id => {
    const data = chats.filter(chat => activityGroup(chat) === id)
    return { id, title: labels[id], count: data.length, data }
  }).filter(section => section.count)
}

/** Stable ranks keep the chosen order within pinned, open and completed chats. */
export function projectSections({ projects }: Inbox, chats: InboxChat[], sort: ChatSort): InboxSection[] {
  const rank = (chat: InboxChat) => chat.status === "completed" ? 2 : chat.pinned ? 0 : 1
  const groups = new Map<string, InboxChat[]>()
  for (const chat of chats) {
    const data = groups.get(chat.projectId)
    if (data) data.push(chat)
    else groups.set(chat.projectId, [chat])
  }
  return projects.flatMap(({ id, name }) => {
    const data = groups.get(id)
    if (!data) return []
    const latest = data.reduce((time, chat) => Math.max(time, chat.updatedAt), 0)
    data.sort((a, b) => rank(a) - rank(b))
    return [{ id, title: name, count: data.length, data, latest }]
  }).sort((a, b) => compare(sort, a.title, b.title, a.latest, b.latest))
}

export function age(at: number, now = Date.now()) {
  const minutes = Math.floor((now - at) / 60_000)
  if (minutes < 1) return "now"
  if (minutes < 60) return `${minutes}m`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`
  const days = Math.floor(minutes / (24 * 60))
  return days < 7 ? `${days}d` : `${Math.floor(days / 7)}w`
}
