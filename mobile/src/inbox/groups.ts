import type { Inbox, InboxChat, TileStatus } from "@/hub"

export const statusLabels: Record<TileStatus, string> = { attention: "Needs Attention", working: "Working", review: "Review", completed: "Completed" }

export type InboxSection = { id: string; title: string; count: number; data: InboxChat[] }

const newestFirst = (a: InboxChat, b: InboxChat) => b.updatedAt - a.updatedAt

export function filterChats({ chats, projects }: Inbox, computerId: string | undefined, query = "") {
  const text = query.trim().toLowerCase()
  const names = new Map(projects.map(project => [project.id, project.name]))
  return chats
    .filter(chat => !computerId || chat.computerId === computerId)
    .filter(chat => !text || [chat.title, chat.folder, names.get(chat.projectId)].some(value => value?.toLowerCase().includes(text)))
    .sort(newestFirst)
}

/** Pinned and recent chats. Completed ones are behind their tile. */
export function activitySections(chats: InboxChat[]): InboxSection[] {
  const open = chats.filter(chat => chat.status !== "completed")
  return [
    { id: "pinned", title: "Pinned", data: open.filter(chat => chat.pinned) },
    { id: "recent", title: "Recent", data: open.filter(chat => !chat.pinned) },
  ].filter(section => section.data.length).map(section => ({ ...section, count: section.data.length }))
}

/** The desktop's Activity groups. Open chats without live work count as Working there too. */
export function statusSections(chats: InboxChat[]): InboxSection[] {
  const group = (chat: InboxChat): string => chat.status === "attention" || chat.status === "completed" ? chat.status
    : chat.pinned ? "pinned" : chat.status === "review" ? "review" : "working"
  return ["pinned", "attention", "review", "working", "completed"].map(id => {
    const data = chats.filter(chat => group(chat) === id)
    return { id, title: id === "pinned" ? "Pinned" : statusLabels[id as TileStatus], count: data.length, data }
  }).filter(section => section.count)
}

/** Projects by latest activity. Pinned chats lead each project and completed ones end it. */
export function projectSections({ projects }: Inbox, chats: InboxChat[], open: (projectId: string) => boolean): InboxSection[] {
  const rank = (chat: InboxChat) => chat.status === "completed" ? 2 : chat.pinned ? 0 : 1
  const latest = (data: InboxChat[]) => Math.max(0, ...data.map(chat => chat.updatedAt))
  return projects
    .map(project => ({ project, data: chats.filter(chat => chat.projectId === project.id).sort((a, b) => rank(a) - rank(b) || newestFirst(a, b)) }))
    .filter(({ data }) => data.length)
    .sort((a, b) => latest(b.data) - latest(a.data))
    .map(({ project, data }) => ({ id: project.id, title: project.name, count: data.length, data: open(project.id) ? data : [] }))
}

export function age(at: number, now = Date.now()) {
  const minutes = Math.floor((now - at) / 60_000)
  if (minutes < 1) return "now"
  if (minutes < 60) return `${minutes}m`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`
  const days = Math.floor(minutes / (24 * 60))
  return days < 7 ? `${days}d` : `${Math.floor(days / 7)}w`
}
