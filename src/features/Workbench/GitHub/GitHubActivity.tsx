import { useContext, useEffect, useRef, useState } from "react"
import { AlertCircleIcon, ArrowRight01Icon, CheckmarkCircle02Icon, File01Icon, Message01Icon } from "@hugeicons/core-free-icons"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { SessionTime } from "@/features/Sessions"
import type { GitHubActivity as Entry, GitHubRef } from "@/shared/github"
import { FileTypeIcon } from "../Files/FileTypeIcon"
import { GitHubMarkdown } from "./GitHubMarkdown"
import { activityLabel, GitHubActions, GitHubCommentForm, GitHubMessageActions } from "./GitHubWrites"

function isReviewEvent(entry: Entry) {
  return entry.kind === "review" && (entry.state === "APPROVED" || !entry.body.trim())
}

function Message({ entry, label, active, open, reply }: { entry: Entry; label: string; active?: string; open: (ref: GitHubRef) => void; reply?: boolean }) {
  const ref = useRef<HTMLElement>(null)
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
      {body}
      <GitHubMessageActions entry={entry} />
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
  const [replying, setReplying] = useState(false)
  const [reply, setReply] = useState("")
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

/** Comments, reviews, and review threads in time order. Replies stay beneath the line comment they answer. */
export function GitHubActivity({ activity, repo, number, anchor, open }: { activity: Entry[]; repo: string; number: number; anchor?: string; open: (ref: GitHubRef) => void }) {
  if (!activity.length) return <p className="text-sm text-muted-foreground">No comments yet.</p>
  return <ol className="space-y-3" aria-label="Activity">
    {activity.map(entry => <li key={entry.id} className={isReviewEvent(entry) ? "min-w-0" : "min-w-0 overflow-hidden rounded-lg border border-border/30 bg-card"}>
      {entry.replies ? <Thread entry={entry} repo={repo} number={number} active={anchor} open={open} />
        : <>
          {entry.path && <header className="flex min-w-0 items-center gap-2 border-b border-border/30 bg-secondary px-3 py-2 text-xs text-muted-foreground">
            <FileLocation path={entry.path} line={entry.line} />
          </header>}
          <Message entry={entry} label={entry.kind === "inline" ? "replied" : activityLabel(entry)} active={anchor} open={open} />
        </>}
    </li>)}
  </ol>
}
