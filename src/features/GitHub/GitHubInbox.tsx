import { sameGitHubItem, type GitHubFilter, type GitHubInboxView, type GitHubItem, type GitHubKind } from "@/shared/github"
import type { GitHubInboxRow } from "./githubInboxData"
import { GitHubStateIcon, GitHubTime } from "./GitHubControls"

const reviewGroups = [
  ["attention", "Needs attention"], ["ready", "Ready to merge"], ["progress", "In progress"],
  ["draft", "Drafts"], ["closed", "Closed or merged"], ["unknown", "Status unavailable"],
] as const
const workGroups = [
  ["mine", "Opened by me"], ["review", "Needs my review"], ["draft", "Drafts"], ["other", "Other pull requests"],
] as const

function inboxGroups(rows: GitHubInboxRow[], kind: GitHubKind, view: GitHubInboxView, sort: GitHubFilter["sort"]) {
  if (kind === "issue" || view === "recent") return [{ title: sort === "updated" ? "Recently updated" : "Recently created", rows }]
  const groups = new Map<string, GitHubInboxRow[]>()
  for (const row of rows) {
    const draft = row.draft && row.state === "open"
    const group = view === "my-work"
      ? draft ? "draft" : row.author.toLowerCase() === row.route.context.account.login.toLowerCase() ? "mine" : row.reviewRequested ? "review" : "other"
      : row.state !== "open" ? "closed" : draft ? "draft" : row.reviewRequested ? "attention" : row.reviewStatus ?? "unknown"
    const items = groups.get(group) ?? []
    items.push(row)
    groups.set(group, items)
  }
  return (view === "my-work" ? workGroups : reviewGroups).flatMap(([key, title]) => {
    const items = groups.get(key)
    return items ? [{ title, rows: items }] : []
  })
}

export function GitHubInbox({ rows, kind, view, sort, selected, open }: {
  rows: GitHubInboxRow[]; kind: GitHubKind; view: GitHubInboxView; sort: GitHubFilter["sort"]
  selected?: GitHubItem; open: (item: GitHubInboxRow) => void
}) {
  return inboxGroups(rows, kind, view, sort).map(group => <section key={group.title} className="mb-3">
    <h2 className="flex items-center justify-between gap-2 px-2.5 pb-1 text-xs font-normal text-muted-foreground">
      {group.title}<span className="tabular-nums">{group.rows.length}</span>
    </h2>
    <ul>{group.rows.map(row => {
      const active = Boolean(selected && sameGitHubItem(selected, row))
      const state = row.draft && row.state === "open" ? "Draft" : row.state
      return <li key={`${row.repo}:${row.number}`}>
        <button type="button" aria-current={active ? "true" : undefined} onClick={() => open(row)}
          className="flex w-full items-center gap-2 rounded-lg border border-transparent px-2.5 py-1.5 text-start outline-none hover:bg-muted focus-visible:bg-muted aria-[current=true]:border-border/30 aria-[current=true]:bg-accent">
          <GitHubStateIcon item={row} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm leading-5" title={row.title}>{row.title}</span>
            <span className="flex min-w-0 items-center gap-1 truncate text-xs text-muted-foreground">
              <span className="sr-only">{state}, </span><span className="truncate">{row.repo.split("/")[1]} #{row.number}</span>
              {row.author && <><span>·</span><span className="truncate">@{row.author}</span></>}
              {(sort === "created" ? row.createdAt : row.updatedAt) && <><span>·</span><GitHubTime value={sort === "created" ? row.createdAt : row.updatedAt} /></>}
            </span>
          </span>
        </button>
      </li>
    })}</ul>
  </section>)
}
