import { memo, useContext, useEffect, useRef, useState } from "react"
import { AlertCircleIcon, ArrowRight01Icon, CheckmarkCircle02Icon, File01Icon, GitBranchIcon, GitCommitIcon, Message01Icon, PencilEdit01Icon, Tag01Icon, UserAdd01Icon } from "@hugeicons/core-free-icons"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { SessionTime } from "@/features/Sessions"
import type { GitHubActivity as Entry, GitHubRef } from "@/shared/github"
import { FileTypeIcon } from "../Files/FileTypeIcon"
import { prColor, prIcons } from "../Git/pullRequestStatus"
import { GitHubMarkdown } from "./GitHubMarkdown"
import { activityLabel, GitHubActions, GitHubCommentForm, GitHubEditForm, GitHubMessageActions, useGitHubDraft, useGitHubEdit } from "./GitHubWrites"
import { ReviewDiff } from "../Git/ReviewFind"

function CommentDiff({ entry }: { entry: Entry }) {
  if (!entry.diffHunk) return null
  return <div className="min-w-0 border-b border-border/30 [&_[data-diff]]:max-h-72 [&_[data-diff]]:overflow-auto">
    <ReviewDiff directory="" path={entry.path ?? ""} revision={{ stage: "unstaged", reportedPatch: entry.diffHunk }} wrap={false} order={0} excerpt />
  </div>
}

function isReviewEvent(entry: Entry) {
  return entry.kind === "review" && (entry.state === "APPROVED" || !entry.body.trim())
}

function Message({ entry, label, active, open, reply }: { entry: Entry; label: string; active?: string; open: (ref: GitHubRef) => void; reply?: boolean }) {
  const ref = useRef<HTMLElement>(null)
  const actions = useContext(GitHubActions)
  const edit = useGitHubEdit(`${actions?.draftKey}:edit:${entry.id}`)
  const editable = Boolean(actions && entry.canEdit && entry.commentId && (entry.kind === "comment" || entry.kind === "inline" || entry.kind === "review"))
  const highlighted = Boolean(active && entry.url?.endsWith(active))
  useEffect(() => { if (highlighted) ref.current?.scrollIntoView({ block: "nearest" }) }, [highlighted])
  const review = entry.kind === "review" ? entry.state : undefined
  const author = entry.author || "Unknown author"
  const time = <SessionTime timestamp={Date.parse(entry.at)} trailing />
  const status = review === "APPROVED" ? <Badge variant="success"><Icon icon={CheckmarkCircle02Icon} />Approved</Badge>
    : review === "CHANGES_REQUESTED" ? <Badge variant="warning"><Icon icon={AlertCircleIcon} />Changes requested</Badge>
    : review === "DISMISSED" ? <Badge>Review dismissed</Badge>
    : <span>{label}</span>
  const body = entry.body.trim() && <div className="mt-2.5 max-w-[75ch]"><GitHubMarkdown text={entry.body} open={open} /></div>
  if (isReviewEvent(entry)) return <article ref={ref} className="min-w-0 px-3 py-1.5">
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      {status}
      <strong className="text-sm font-medium text-foreground wrap-anywhere">{author}</strong>
      {time}
    </div>
    {body}
  </article>

  return <article ref={ref} className="min-w-0 px-3 py-3">
    <div className={reply ? "min-w-0 ps-3" : "min-w-0"}>
      <header className="flex min-w-0 items-start gap-2 text-xs text-muted-foreground">
        <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-secondary font-medium text-secondary-foreground uppercase">{entry.author.charAt(0) || "?"}</span>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <strong className="text-sm font-semibold text-card-foreground wrap-anywhere">{author}</strong>
          {status}
          {time}
        </div>
      </header>
      {editable && edit.editing ? <div className="mt-2.5"><GitHubEditForm label="Edit comment" edit={edit} save={text => actions!.edit(entry, text)} /></div> : body}
      <GitHubMessageActions entry={entry} edit={editable && !edit.editing ? () => edit.start(entry.body) : undefined} />
    </div>
  </article>
}

function FileLocation({ path, line }: Pick<Entry, "path" | "line">) {
  return <>
    {path ? <FileTypeIcon path={path} /> : <Icon icon={File01Icon} size={13} className="shrink-0 text-muted-foreground" />}
    <span className="min-w-0 flex-1 text-start">
      {path ? <bdi dir="ltr" className="font-mono text-foreground wrap-anywhere">{path}</bdi> : "Review comment"}
      {line != null && <span className="ms-2 inline-block whitespace-nowrap tabular-nums">Line {line}</span>}
    </span>
  </>
}

/** A line comment and its replies. Resolved threads start collapsed, as on GitHub. */
function Thread({ entry, repo, number, active, open }: { entry: Entry; repo: string; number: number; active?: string; open: (ref: GitHubRef) => void }) {
  const actions = useContext(GitHubActions)
  const thread = entry.thread
  const anchored = Boolean(active && [entry, ...entry.replies ?? []].some(message => message.url?.endsWith(active)))
  const [showResolved, setShowResolved] = useState(!thread?.resolved || anchored)
  const expanded = !thread?.resolved || showResolved
  const [reply, setReply] = useGitHubDraft(`${actions?.draftKey}:reply:${entry.id}`)
  const [replying, setReplying] = useState(Boolean(reply))
  const [resolving, setResolving] = useState(false)
  const [error, setError] = useState<string>()
  const canToggle = thread && (thread.resolved ? thread.canUnresolve : thread.canResolve)
  async function toggleResolved() {
    if (!actions || !thread) return
    setResolving(true); setError(undefined)
    try { await actions.send({ kind: "resolve", threadId: thread.id, resolved: !thread.resolved }) }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) } finally { setResolving(false) }
  }
  const resolved = Boolean(thread?.resolved)
  const Header = resolved ? "button" : "header"
  const count = 1 + (entry.replies?.length ?? 0)
  return <>
    <Header className={`flex w-full min-w-0 items-center gap-2 bg-secondary px-3 py-2 text-xs text-muted-foreground ${expanded ? "border-b border-border/30" : ""} ${resolved ? "hover:bg-accent" : ""}`}
      {...(resolved ? { type: "button" as const, "aria-expanded": expanded, onClick: () => setShowResolved(value => !value) } : {})}>
      {resolved && <span className="grid size-7 shrink-0 place-items-center rounded-full border border-border/30 bg-card text-foreground">
        <Icon icon={ArrowRight01Icon} size={15} className={expanded ? "rotate-90" : "rtl:rotate-180"} />
      </span>}
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="flex min-w-0 flex-[1_1_10rem] items-center gap-2 font-medium"><FileLocation path={entry.path} line={entry.line} /></span>
        <span className="ms-auto flex shrink-0 items-center gap-2">
          <span className="inline-flex shrink-0 items-center gap-1 tabular-nums">
            <Icon icon={Message01Icon} size={13} />{count}<span className="sr-only">{count === 1 ? " comment" : " comments"}</span>
          </span>
          {resolved ? <Badge variant="success"><Icon icon={CheckmarkCircle02Icon} />Resolved</Badge>
            : thread && <Badge className="bg-card">Unresolved</Badge>}
        </span>
      </span>
    </Header>
    {expanded && <>
      <CommentDiff entry={entry} />
      <Message entry={entry} label={activityLabel(entry)} active={active} open={open} />
      {entry.replies?.map(message => <Message key={message.id} entry={message} label="replied" active={active} open={open} reply />)}
      {actions && (entry.commentId || canToggle) && <div className="space-y-1 border-t border-border/30 px-3 py-2">
        {replying ? <GitHubCommentForm label="Reply to this conversation" submitLabel="Reply" value={reply} setValue={setReply} autoFocus cancel={() => setReplying(false)}
          submit={async body => { await actions.send({ kind: "reply", repo, number, commentId: entry.commentId!, body }); setReplying(false) }} />
          : <div className="flex flex-wrap items-center gap-1">
            {entry.commentId && <Button size="xs" variant="secondary" onClick={() => setReplying(true)}>Reply</Button>}
            {canToggle && <Button size="xs" variant="ghost" disabled={resolving} onClick={() => void toggleResolved()}>{thread.resolved ? "Unresolve conversation" : "Resolve conversation"}</Button>}
          </div>}
        {error && <p role="alert" className="text-xs text-destructive wrap-anywhere">{error}</p>}
      </div>}
    </>}
  </>
}

const eventIcons: Record<string, { icon: typeof GitCommitIcon; color?: string }> = {
  merged: { icon: prIcons.merged, color: prColor("merged") },
  closed: { icon: prIcons.closed, color: prColor("closed") },
  reopened: { icon: prIcons.open, color: prColor("open") },
  ready_for_review: { icon: prIcons.open, color: prColor("open") },
  convert_to_draft: { icon: prIcons.draft },
  head_ref_force_pushed: { icon: GitCommitIcon },
  head_ref_deleted: { icon: GitBranchIcon },
  labeled: { icon: Tag01Icon },
  unlabeled: { icon: Tag01Icon },
  review_requested: { icon: UserAdd01Icon },
  renamed: { icon: PencilEdit01Icon },
}

/** A state change such as a merge, a close, or a review request, as one muted line. */
function EventRow({ entry }: { entry: Entry }) {
  const { icon, color } = eventIcons[entry.state ?? ""] ?? { icon: Message01Icon }
  return <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
    <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center rounded-full bg-secondary ${color ?? ""}`}><Icon icon={icon} size={13} /></span>
    <span className="min-w-0 flex-1 wrap-anywhere"><strong className="font-medium text-foreground">{entry.author}</strong> {entry.body}</span>
    <SessionTime timestamp={Date.parse(entry.at)} trailing />
  </div>
}

/** Consecutive commits as one group. Each opens its diff in a commit tab on the same checkout. */
function CommitGroup({ entries, repo, open }: { entries: Entry[]; repo: string; open: (ref: GitHubRef) => void }) {
  const authors = [...new Set(entries.map(entry => entry.author).filter(Boolean))]
  const who = authors.length === 1 ? authors[0] : authors.length ? `${authors[0]} and ${authors.length - 1} more` : "Commits"
  return <div className="min-w-0 space-y-1">
    <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
      <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-secondary"><Icon icon={GitCommitIcon} size={13} /></span>
      <span className="min-w-0 flex-1 wrap-anywhere"><strong className="font-medium text-foreground">{who}</strong> added {entries.length} {entries.length === 1 ? "commit" : "commits"}</span>
      <SessionTime timestamp={Date.parse(entries[0].at)} trailing />
    </div>
    <ul className="ms-3 border-s border-border/30 ps-3" aria-label="Commits">
      {entries.map(entry => <li key={entry.id}>
        <button type="button" title={entry.body} onClick={() => entry.sha && open({ repo, sha: entry.sha })}
          className="flex w-full min-w-0 items-baseline gap-2 rounded-md px-2 py-1 text-start text-xs hover:bg-muted focus-visible:bg-muted">
          <span className="min-w-0 flex-1 truncate text-sm text-foreground">{entry.body || "Commit"}</span>
          <code className="shrink-0 text-muted-foreground">{entry.sha?.slice(0, 7)}</code>
        </button>
      </li>)}
    </ul>
  </div>
}

type Block = { id: string; commits: Entry[]; entry?: never } | { id: string; entry: Entry; commits?: never }

/** Consecutive commits fold into one block, as on GitHub. */
function blocks(activity: Entry[]) {
  const result: Block[] = []
  for (const entry of activity) {
    const last = result.at(-1)
    if (entry.kind !== "commit") result.push({ id: entry.id, entry })
    else if (last?.commits) last.commits.push(entry)
    else result.push({ id: entry.id, commits: [entry] })
  }
  return result
}

/** Comments, reviews, commits, and state changes in time order. Replies stay beneath the line comment they answer. */
// Memoized: a refresh that returns the same activity, or a loading flag change in the pane, re-renders nothing here.
export const GitHubActivity = memo(function GitHubActivity({ activity, repo, number, anchor, open }: { activity: Entry[]; repo: string; number: number; anchor?: string; open: (ref: GitHubRef) => void }) {
  if (!activity.length) return <p className="text-sm text-muted-foreground">No activity yet.</p>
  return <ol className="space-y-3" aria-label="Activity">
    {blocks(activity).map(({ id, commits, entry }) => {
      if (commits) return <li key={id} className="min-w-0"><CommitGroup entries={commits} repo={repo} open={open} /></li>
      if (entry.kind === "event") return <li key={id} className="min-w-0"><EventRow entry={entry} /></li>
      return <li key={id} className={isReviewEvent(entry) ? "min-w-0" : "min-w-0 overflow-hidden rounded-lg border border-border/30 bg-card"}>
        {entry.replies ? <Thread entry={entry} repo={repo} number={number} active={anchor} open={open} />
          : <>
            {entry.path && <header className="flex min-w-0 items-center gap-2 border-b border-border/30 bg-secondary px-3 py-2 text-xs text-muted-foreground">
              <FileLocation path={entry.path} line={entry.line} />
            </header>}
            {entry.kind === "inline" && <CommentDiff entry={entry} />}
            <Message entry={entry} label={entry.kind === "inline" ? "replied" : activityLabel(entry)} active={anchor} open={open} />
          </>}
      </li>
    })}
  </ol>
})
