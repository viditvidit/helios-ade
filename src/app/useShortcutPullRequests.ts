import { gitHubRefFromUrl } from "@/shared/github"
import { chatGitStatus, pullRequestsForQuery, useChatGitReads, type GitQuery, type PullRequestState } from "./Sidebar/useChatGitStatus"

export function useShortcutPullRequests(queries: GitQuery[]) {
  useChatGitReads(queries.map(query => ({ query })))
  const links = new Map<string, {
    ref: { repo?: string; number: number; anchor?: string }
    root: { computerId: string; directory: string }
    state?: PullRequestState
  }>()
  const known = new Set(queries.map(query => query.path).filter(path => path.startsWith("https://github.com/")))
  for (const query of queries) {
    if (!query.computerId) continue
    const rows = pullRequestsForQuery(query.path, chatGitStatus(query)?.data)
    const candidates = known.has(query.path)
      ? [{ url: query.path, state: rows[0]?.state }]
      : rows.filter(row => !known.has(row.url))
    for (const { url, state } of candidates) {
      const ref = gitHubRefFromUrl(url)
      if (!ref || !("number" in ref)) continue
      const key = `${ref.repo}#${ref.number}`
      const existing = links.get(key)
      if (existing) {
        existing.state ??= state
      } else {
        links.set(key, { ref, root: { computerId: query.computerId, directory: query.directory }, state })
      }
    }
  }
  return links
}
