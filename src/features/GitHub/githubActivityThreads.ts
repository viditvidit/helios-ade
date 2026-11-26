import type { GitHubActivity } from "@/shared/github"

type ThreadMessage = { entry: GitHubActivity; parent?: GitHubActivity; body: string }
export type ActivityThread = { id: string; messages: ThreadMessage[]; missingRoot?: number }

// Helios conversation replies carry the original permalink in their editable Markdown.
const replyLink = /^In reply to \[[^\r\n]*\]\((https:\/\/github\.com\/[^\s)]+)\):\r?\n\r?\n/i

export function githubActivityThreads(entries: GitHubActivity[], anchor?: string) {
  const byUrl = new Map(entries.flatMap(entry => entry.url ? [[entry.url, entry] as const] : []))
  const inline = new Map(entries.flatMap(entry => entry.comment?.kind === "inline" ? [[entry.comment.id, entry] as const] : []))
  const representedReviews = new Set(entries.map(entry => entry.reviewId))
  const threads = new Map<string, ActivityThread>()
  const threadOf = new Map<string, string>()

  for (const entry of entries) {
    const link = entry.comment?.kind === "comment" && entry.body.match(replyLink)
    const parent = entry.replyTo ? inline.get(entry.replyTo) : link ? byUrl.get(link[1]) : undefined
    const linked = parent && parent !== entry && threadOf.has(parent.id)

    const id = entry.replyTo ? `inline-${entry.replyTo}` : linked ? threadOf.get(parent.id)! : entry.id
    let thread = threads.get(id)
    if (!thread) {
      thread = { id, messages: [], missingRoot: entry.replyTo && !parent ? entry.replyTo : undefined }
      threads.set(id, thread)
    }
    threadOf.set(entry.id, id)
    const message = { entry, parent: linked || entry.replyTo ? parent : undefined, body: linked && link ? entry.body.slice(link[0].length) : entry.body }
    if (entry.id === id) thread.messages.unshift(message)
    else thread.messages.push(message)
  }
  return [...threads.values()].filter(thread => {
    const entry = thread.messages[0].entry
    const emptyReview = entry.comment?.kind === "review" && entry.state === "COMMENTED" && !entry.body.trim() && representedReviews.has(entry.comment.id)
    return !emptyReview || thread.messages.length > 1 || Boolean(anchor && entry.url?.endsWith(anchor))
  })
}
