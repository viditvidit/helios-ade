import { useState } from "react"
import { Button } from "@/components/ui/button"
import { WebLink } from "@/components/WebLink"
import { gitHubItemUrl, type GitHubCheck, type GitHubCommit, type GitHubDetail as ItemDetail, type GitHubDiffLine, type GitHubItem, type GitHubLink, type GitHubMergeMethod, type GitHubPage, type GitHubScope, type GitHubTarget, type GitHubWrite } from "@/shared/github"
import { GitHubErrorMessage, GitHubInput, GitHubMarkdown, GitHubPages, GitHubSelect, GitHubStatus, GitHubText } from "./GitHubControls"
import { GitHubFiles } from "./GitHubFiles"
import { GitHubReview, useGitHubReview } from "./GitHubReview"
import { GitHubWatch, type GitHubWatchControl } from "./GitHubWatch"
import { useGitHubRead, type GitHubGateway } from "./githubClient"
import { useGitHubWrite } from "./useGitHubWrite"

export type GitHubItemActions = {
  work: (link: GitHubLink, item: ItemDetail, scope: GitHubScope, options: { worktree: boolean; line?: GitHubDiffLine }) => void
  link?: (link: GitHubLink) => void
  watch?: GitHubWatchControl
}

type Props = {
  gateway: GitHubGateway; target: GitHubTarget; scope: GitHubScope; item: GitHubItem
  actions: GitHubItemActions; select: (item: GitHubItem) => void; refreshList: () => void
}

type Send = (change: GitHubWrite) => Promise<unknown>

function Comment({ detail, disabled, send }: { detail: ItemDetail; disabled: boolean; send: Send }) {
  const [body, setBody] = useState("")
  return <form className="space-y-2" onSubmit={event => {
    event.preventDefault()
    if (body.trim() && !disabled) void send({ kind: "comment", item: detail.kind, number: detail.number, body }).then(sent => { if (sent) setBody("") })
  }}>
    <GitHubText label="Comment" maxLength={32_000} value={body} onChange={event => setBody(event.target.value)} />
    <Button size="xs" type="submit" disabled={!body.trim() || disabled}>Post comment</Button>
  </form>
}

function IssueFields({ detail, disabled, send }: { detail: ItemDetail; disabled: boolean; send: Send }) {
  const [people, setPeople] = useState(detail.assignees.join(", "))
  const [labels, setLabels] = useState(detail.labels)
  const choices = [...new Set([...detail.labelsAvailable, ...detail.labels])]
  const number = detail.number
  const assignees = people.split(",").map(value => value.trim().replace(/^@/, "")).filter(Boolean)
  return <section className="space-y-3 rounded-md border p-3">
    <GitHubInput label="Assignees · GitHub usernames separated by commas" value={people} maxLength={1_500} onChange={event => setPeople(event.target.value)} />
    {choices.length > 0 && <fieldset className="space-y-1"><legend className="text-xs text-muted-foreground">Labels</legend>
      <div className="flex max-h-32 flex-wrap gap-x-3 gap-y-1 overflow-auto">{choices.map(label => <label key={label} className="flex items-center gap-1.5 text-xs">
        <input type="checkbox" checked={labels.includes(label)} onChange={event => setLabels(event.target.checked ? [...labels, label] : labels.filter(value => value !== label))} />{label}
      </label>)}</div></fieldset>}
    <div className="flex flex-wrap gap-2">
      <Button size="xs" variant="outline" disabled={disabled || people === detail.assignees.join(", ") && JSON.stringify(labels) === JSON.stringify(detail.labels)}
        onClick={() => void send({ kind: "issue", number, labels, assignees })}>Save assignment and labels</Button>
      <Button size="xs" variant="ghost" disabled={disabled} onClick={() => void send({ kind: "issue", number, state: detail.state === "open" ? "closed" : "open" })}>
        {detail.state === "open" ? "Close issue" : "Reopen issue"}
      </Button>
    </div>
  </section>
}

function Activity({ detail, anchor, send, disabled }: { detail: ItemDetail; anchor?: string; send: Send; disabled: boolean }) {
  return <div className="space-y-4">
    {detail.activity.length > 0 ? <ul className="space-y-3">{detail.activity.map(entry => <li key={entry.id} className={`space-y-1 rounded-md border p-3 ${anchor && entry.url?.endsWith(anchor) ? "border-ring" : ""}`}>
      <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><strong className="text-foreground">{entry.author}</strong>
        {entry.state && <span className="capitalize">{entry.state.toLowerCase().replaceAll("_", " ")}</span>}
        {entry.at && <time dateTime={entry.at}>{new Date(entry.at).toLocaleString()}</time>}
        {entry.url && /^https:\/\/github\.com\//.test(entry.url) && <WebLink href={entry.url} external>Link</WebLink>}
      </p>
      {entry.path && <p className="wrap-anywhere font-mono text-xs text-muted-foreground">{entry.path}{entry.line ? ` · ${entry.line}` : ""}</p>}
      {entry.body && <GitHubMarkdown text={entry.body} />}
    </li>)}</ul> : <p className="text-sm text-muted-foreground">No activity yet.</p>}
    <Comment detail={detail} disabled={disabled} send={send} />
  </div>
}

type PullTab = "summary" | "activity" | "checks" | "commits" | "files"
const pullTabs = ["summary", "activity", "checks", "commits", "files"] as const

function CheckList({ gateway, target, scope, detail, revision }: { gateway: GitHubGateway; target: GitHubTarget; scope: GitHubScope; detail: ItemDetail; revision: number }) {
  const checks = useGitHubRead<GitHubCheck[]>(gateway, { target, scope, action: { kind: "checks", number: detail.number, head: detail.pull!.head } }, revision)
  return <div className="space-y-2">
    <GitHubErrorMessage>{checks.issue?.message}</GitHubErrorMessage>
    {checks.loading && <p role="status" className="text-xs text-muted-foreground">Loading checks…</p>}
    {checks.value?.length ? <ul className="divide-y rounded-md border">{checks.value.map(check => <li key={check.id} className="flex flex-wrap items-center justify-between gap-2 p-2 text-sm">
      {check.url && /^https?:\/\//i.test(check.url) ? <WebLink href={check.url} external>{check.name}</WebLink> : <span>{check.name}</span>}
      <span className={`text-xs capitalize ${check.state === "success" ? "text-(--success)" : check.state === "failure" ? "text-destructive" : "text-muted-foreground"}`}>{check.state.replaceAll("_", " ")}</span>
    </li>)}</ul> : checks.value && <p className="text-sm text-muted-foreground">GitHub reports no checks for this commit.</p>}
  </div>
}

function CommitList({ gateway, target, scope, detail, revision }: { gateway: GitHubGateway; target: GitHubTarget; scope: GitHubScope; detail: ItemDetail; revision: number }) {
  const [page, setPage] = useState(1)
  const pull = detail.pull!
  const commits = useGitHubRead<GitHubPage<GitHubCommit>>(gateway, { target, scope, action: { kind: "commits", number: detail.number, page, head: pull.head, base: pull.base } }, revision)
  return <div className="space-y-2">
    <GitHubPages page={page} more={Boolean(commits.value?.more)} loading={commits.loading} setPage={setPage} />
    <GitHubErrorMessage>{commits.issue?.message}</GitHubErrorMessage>
    {commits.loading && <p role="status" className="text-xs text-muted-foreground">Loading commits…</p>}
    {commits.value && <ul className="divide-y rounded-md border">{commits.value.rows.map(commit => <li key={commit.sha} className="flex min-w-0 items-start justify-between gap-2 p-2 text-sm">
      <span className="min-w-0 wrap-anywhere">{commit.title}<span className="block text-xs text-muted-foreground">{commit.author}</span></span>
      <WebLink href={`https://github.com/${detail.repo}/commit/${commit.sha}`} external>{commit.sha.slice(0, 8)}</WebLink>
    </li>)}</ul>}
  </div>
}

function PullReview({ gateway, target, scope, detail, anchor, send, disabled, revision, ask }: {
  gateway: GitHubGateway; target: GitHubTarget; scope: GitHubScope; detail: ItemDetail; anchor?: string
  send: Send; disabled: boolean; revision: number; ask?: (line: GitHubDiffLine) => void
}) {
  const [tab, setTab] = useState<PullTab>(() => anchor?.startsWith("/files") || anchor?.startsWith("#diff-") ? "files" : anchor?.startsWith("/checks") ? "checks" : anchor?.startsWith("/commits") ? "commits" : anchor ? "activity" : "summary")
  const [reviewer, setReviewer] = useState("")
  const [method, setMethod] = useState<GitHubMergeMethod>()
  const [confirm, setConfirm] = useState<{ head: string; baseRef: string; method: GitHubMergeMethod }>()
  const pull = detail.pull!
  const changed = confirm && (confirm.head !== pull.head || confirm.baseRef !== pull.baseRef)
  const review = useGitHubReview(JSON.stringify([target.projectId, target.hostId, scope.accountId, detail.repo, detail.number]), pull)
  const choice = method && pull.mergeMethods.includes(method) ? method : pull.mergeMethods[0]
  return <>
    <nav aria-label="Pull request sections" className="flex flex-wrap gap-1 border-b py-1.5">
      {pullTabs.map(section => <Button key={section} variant={tab === section ? "secondary" : "ghost"} size="xs" aria-pressed={tab === section}
        className="capitalize" onClick={() => { setTab(section); if (section !== "files") review.setMoving(undefined) }}>{section}</Button>)}
    </nav>
    {tab === "summary" && <div className="space-y-4">
      <p className="wrap-anywhere text-xs text-muted-foreground">{pull.headRepo && `${pull.headRepo}:`}{pull.headRef} → {pull.baseRef} · <code>{pull.head.slice(0, 8)}</code></p>
      {detail.body ? <GitHubMarkdown text={detail.body} /> : <p className="text-sm text-muted-foreground">No description.</p>}
      <form className="space-y-2 rounded-md border p-3" onSubmit={event => {
        event.preventDefault()
        if (!disabled && reviewer.trim()) void send({ kind: "reviewers", number: detail.number, reviewers: reviewer.split(",").map(value => value.trim().replace(/^@/, "")).filter(Boolean) }).then(sent => { if (sent) setReviewer("") })
      }}>
        {pull.reviewers.length > 0 && <p className="text-xs text-muted-foreground">Requested · {pull.reviewers.join(", ")}</p>}
        <GitHubInput label="Reviewers · GitHub usernames separated by commas" value={reviewer} maxLength={1_500} onChange={event => setReviewer(event.target.value)} />
        <Button type="submit" size="xs" variant="outline" disabled={disabled || detail.state !== "open" || !reviewer.trim()}>Request review</Button>
      </form>
      {detail.state === "open" && <section className="space-y-2 rounded-md border p-3" aria-label="Merge pull request">
        <p className="text-xs text-muted-foreground">GitHub merge status · {pull.mergeState.replaceAll("_", " ")}</p>
        {pull.mergeQueue && <p className="text-sm text-muted-foreground">This branch uses GitHub’s merge queue.</p>}
        {choice && !pull.mergeQueue && <GitHubSelect label="Merge method" value={choice} disabled={Boolean(confirm)} onChange={event => setMethod(event.target.value as GitHubMergeMethod)}>
          {pull.mergeMethods.map(method => <option value={method} key={method}>{method === "merge" ? "Merge commit" : method === "squash" ? "Squash and merge" : "Rebase and merge"}</option>)}
        </GitHubSelect>}
        {confirm ? <div className="space-y-2">
          <p className="wrap-anywhere text-sm">Confirm {confirm.method} of {confirm.head.slice(0, 8)} into <strong>{confirm.baseRef}</strong>.</p>
          {changed && <p role="alert" className="text-xs text-destructive">The pull request changed. Review the latest revision and target, then confirm again.</p>}
          <div className="flex gap-2">
            <Button size="xs" disabled={disabled || changed || pull.mergeQueue} onClick={() => void send({ kind: "merge", number: detail.number, ...confirm }).then(() => setConfirm(undefined))}>Confirm merge</Button>
            <Button size="xs" variant="ghost" onClick={() => setConfirm(undefined)}>Cancel</Button>
          </div>
        </div> : <div className="flex flex-wrap items-center gap-2">
          {!pull.mergeQueue && <Button size="xs" disabled={disabled || !detail.canPush || pull.mergeable !== true || pull.mergeState === "blocked" || detail.draft || !choice} onClick={() => { if (choice) setConfirm({ head: pull.head, baseRef: pull.baseRef, method: choice }) }}>Merge pull request</Button>}
          <WebLink href={gitHubItemUrl(detail)} external>{pull.mergeQueue ? "Continue on GitHub" : "Open on GitHub"}</WebLink>
        </div>}
      </section>}
    </div>}
    {tab === "activity" && <Activity detail={detail} anchor={anchor} send={send} disabled={disabled} />}
    {tab === "checks" && <CheckList gateway={gateway} target={target} scope={scope} detail={detail} revision={revision} />}
    {tab === "commits" && <CommitList gateway={gateway} target={target} scope={scope} detail={detail} revision={revision} />}
    {tab === "files" && <GitHubFiles gateway={gateway} target={target} scope={scope} detail={detail} revision={revision} available={!disabled && !review.stale && detail.state === "open"}
      moving={review.moving !== undefined} onComment={review.comment} ask={line => ask?.(line)} canAsk={Boolean(ask)}
      markViewed={file => send({ kind: "viewed", number: detail.number, path: file.path, viewed: file.viewed !== "VIEWED", head: pull.head, base: pull.base })} />}
    {detail.state === "open" && (tab === "files" || review.draft.comments.length > 0 || review.draft.body || review.draft.event !== "COMMENT") && <GitHubReview item={detail} model={review} available={!disabled}
      submit={review => send({ kind: "review", number: detail.number, review })} move={index => { review.setMoving(index); setTab("files") }} />}
  </>
}

export function GitHubDetail({ gateway, target, scope, item, actions, select, refreshList }: Props) {
  const [revision, setRevision] = useState(0)
  const [inspected, setInspected] = useState(false)
  const [worktree, setWorktree] = useState(item.kind === "pull")
  const [actionError, setActionError] = useState("")
  const resource = useGitHubRead<ItemDetail>(gateway, { target, scope, action: { kind: "detail", item: item.kind, number: item.number } }, revision)
  const feedback = useGitHubWrite(gateway, target, scope, `${item.kind}:${item.number}`, () => { setRevision(value => value + 1); refreshList() })
  const detail = resource.value
  const disabled = feedback.busy || Boolean(feedback.pending || resource.issue) || resource.loading
  function refresh() { setRevision(value => value + 1); setInspected(Boolean(feedback.pending)) }
  function act(fn: () => void) {
    try { setActionError(""); fn() } catch (error) { setActionError(error instanceof Error ? error.message : String(error)) }
  }
  if (!detail) return <section className="space-y-3 p-5">
    <GitHubErrorMessage>{resource.issue?.message}</GitHubErrorMessage>
    {resource.loading && <p role="status" className="text-sm text-muted-foreground">Loading GitHub item…</p>}
    {resource.issue && <Button size="xs" variant="outline" onClick={refresh}>Retry</Button>}
    {actions.watch && item.kind === "pull" && <GitHubWatch control={actions.watch} target={target} repo={item.repo} number={item.number} open={false} />}
    <WebLink href={gitHubItemUrl(item)} external>Open on GitHub</WebLink>
  </section>
  const link: GitHubLink = { kind: detail.kind, repo: detail.repo, number: detail.number, title: detail.title, hostId: target.hostId, directory: target.directory }
  return <section className="min-w-0 space-y-4 p-4" aria-label={`GitHub item ${detail.number}`}>
    <header className="space-y-2">
      <div className="flex flex-wrap items-center gap-2"><GitHubStatus item={detail} /><span className="text-xs text-muted-foreground">{detail.repo} #{detail.number} · @{detail.author}</span>
        <Button size="xs" variant="ghost" className="ms-auto" onClick={refresh} disabled={resource.loading}>Refresh</Button></div>
      <h2 className="wrap-anywhere text-lg font-semibold">{detail.title}</h2>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="xs" variant="outline" disabled={disabled} onClick={() => act(() => actions.work(link, detail, scope, { worktree }))}>{item.kind === "issue" ? "Work on issue" : "Work on PR"}</Button>
        <label className="flex items-center gap-1 text-xs text-muted-foreground"><input type="checkbox" checked={worktree} onChange={event => setWorktree(event.target.checked)} />New worktree</label>
        {actions.link && <Button size="xs" variant="ghost" disabled={disabled} onClick={() => act(() => actions.link!(link))}>Link to chat</Button>}
        <span className="text-xs"><WebLink href={gitHubItemUrl(item)} external>Open on GitHub</WebLink></span>
      </div>
    </header>
    {actions.watch && detail.pull && <GitHubWatch key={actions.watch.chatId} control={actions.watch} target={target} scope={scope} repo={detail.repo} number={detail.number}
      open={detail.state === "open"} link={actions.link ? () => actions.link!(link) : undefined} />}
    <GitHubErrorMessage>{actionError || feedback.error || resource.issue?.message}</GitHubErrorMessage>
    {feedback.pending && !feedback.busy && <div className="space-y-2 rounded-md border p-3 text-xs text-muted-foreground" role="status">
      <p>Refresh and inspect the last action before clearing its receipt.</p>
      <Button size="xs" variant="outline" disabled={!inspected || resource.loading || Boolean(resource.issue)} onClick={() => void feedback.reconcile()}>I checked the result</Button>
    </div>}
    {detail.pull ? <PullReview gateway={gateway} target={target} scope={scope} detail={detail} anchor={item.anchor} revision={revision} send={feedback.write} disabled={disabled}
      ask={line => act(() => actions.work(link, detail, scope, { worktree: false, line }))} /> : <>
      {detail.body ? <GitHubMarkdown text={detail.body} /> : <p className="text-sm text-muted-foreground">No description.</p>}
      <IssueFields key={JSON.stringify([detail.assignees, detail.labels])} detail={detail} disabled={disabled} send={feedback.write} />
      {detail.linked.length > 0 && <div className="space-y-1 text-sm"><h3 className="font-medium">Linked pull requests</h3>
        {detail.linked.map(pr => <Button key={pr.number} className="block h-auto max-w-full wrap-anywhere whitespace-normal text-start" size="xs" variant="link" onClick={() => select(pr)}>#{pr.number} {pr.title}</Button>)}</div>}
      <Activity detail={detail} anchor={item.anchor} send={feedback.write} disabled={disabled} />
    </>}
  </section>
}
