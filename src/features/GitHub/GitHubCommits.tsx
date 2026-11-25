import { useState } from "react"
import { GitCommitIcon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { WebLink } from "@/components/WebLink"
import type { GitHubCommit, GitHubCommitDetail, GitHubDetail, GitHubPage, GitHubScope, GitHubTarget } from "@/shared/github"
import { GitHubErrorMessage, GitHubPages, GitHubTime } from "./GitHubControls"
import { GitHubFileBrowser } from "./GitHubFiles"
import { useGitHubRead, type GitHubGateway } from "./githubClient"

type Props = { gateway: GitHubGateway; target: GitHubTarget; scope: GitHubScope; detail: GitHubDetail; revision: number }

export function GitHubCommits({ gateway, target, scope, detail, revision }: Props) {
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<string>()
  const pull = detail.pull!
  const commits = useGitHubRead<GitHubPage<GitHubCommit>>(gateway, {
    target, scope, action: { kind: "commits", number: detail.number, page, head: pull.head, base: pull.base },
  }, revision)
  const rows = commits.value?.rows ?? []
  const commit = rows.find(row => row.sha === selected) ?? rows[0]

  return <div className="min-w-0 space-y-3">
    <GitHubErrorMessage>{commits.issue?.message}</GitHubErrorMessage>
    {commits.loading && <p role="status" className="text-sm text-muted-foreground">Loading commits…</p>}
    <GitHubPages page={page} more={Boolean(commits.value?.more)} loading={commits.loading} setPage={setPage} />
    {commits.value && !rows.length && <p className="text-sm text-muted-foreground">No commits on this page.</p>}
    {commit && <div className="grid min-w-0 items-start gap-4 @min-[660px]:grid-cols-[minmax(165px,24%)_minmax(0,1fr)]">
      <ul aria-label="Pull request commits" className="max-h-48 space-y-0.5 overflow-auto @min-[660px]:max-h-[65vh]">
        {rows.map(row => <li key={row.sha}>
          <button type="button" aria-current={commit.sha === row.sha ? "true" : undefined} title={row.title} onClick={() => setSelected(row.sha)}
            className="flex w-full min-w-0 items-start gap-2 rounded-lg px-2 py-2 text-start hover:bg-muted focus-visible:bg-muted aria-[current=true]:bg-accent">
            <Icon icon={GitCommitIcon} size={15} className="mt-0.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{row.title}</span>
              <span className="flex flex-wrap gap-x-1.5 text-xs text-muted-foreground"><code>{row.sha.slice(0, 8)}</code><span>{row.author}</span></span>
            </span>
          </button>
        </li>)}
      </ul>
      <CommitDetail key={commit.sha} gateway={gateway} target={target} scope={scope} detail={detail} revision={revision} commit={commit} />
    </div>}
  </div>
}

function CommitDetail({ gateway, target, scope, detail, revision, commit }: Props & { commit: GitHubCommit }) {
  const [page, setPage] = useState(1)
  const resource = useGitHubRead<GitHubCommitDetail>(gateway, { target, scope, action: { kind: "commit", number: detail.number, sha: commit.sha, page } }, revision)
  const info = resource.value
  return <section aria-label="Commit detail" className="@container min-w-0 space-y-3 rounded-xl border p-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <h3 className="min-w-0 flex-1 wrap-anywhere text-base font-semibold">{commit.title}</h3>
      <span className="text-xs"><WebLink href={`https://github.com/${detail.repo}/commit/${commit.sha}`} external>Open on GitHub</WebLink></span>
    </div>
    <p className="flex flex-wrap items-baseline gap-2 text-xs text-muted-foreground"><code>{commit.sha.slice(0, 8)}</code><span>{commit.author}</span><GitHubTime value={commit.at} trailing />
      {info?.additions !== undefined && <span className="text-(--success)">+{info.additions}</span>}
      {info?.deletions !== undefined && <span className="text-destructive">−{info.deletions}</span>}
    </p>
    {info?.body && <p className="wrap-anywhere whitespace-pre-wrap text-sm text-muted-foreground">{info.body}</p>}
    <GitHubErrorMessage>{resource.issue?.message}</GitHubErrorMessage>
    {resource.loading && <p role="status" className="text-xs text-muted-foreground">Loading commit diff…</p>}
    {info && <div className="space-y-3 border-t pt-3">
      <GitHubPages page={page} more={info.files.more} loading={resource.loading} setPage={setPage} />
      <GitHubFileBrowser key={page} files={info.files.rows} revision={commit.sha} />
    </div>}
  </section>
}
