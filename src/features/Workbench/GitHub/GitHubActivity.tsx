import { useContext, useEffect, useRef, useState } from "react"
import { ArrowRight01Icon, CheckmarkCircle02Icon, File01Icon, Message01Icon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { SessionTime } from "@/features/Sessions"
import type { GitHubActivity as Entry, GitHubRef } from "@/shared/github"
import { GitHubMarkdown } from "./GitHubMarkdown"
import { activityLabel, GitHubActions, GitHubCommentForm, GitHubMessageActions } from "./GitHubWrites"

function Message({ entry, label, active, open, reply }: { entry: Entry; label: string; active?: string; open: (ref: GitHubRef) => void; reply?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const highlighted = Boolean(active && entry.url?.endsWith(active))
  useEffect(() => { if (highlighted) ref.current?.scrollIntoView({ block: "nearest" }) }, [highlighted])
  return <div ref={ref} className={`min-w-0 ${highlighted ? "bg-accent/60" : ""}`}>
    <header className={`flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-2 text-xs text-muted-foreground ${reply ? "bg-muted/25" : "bg-muted/45"}`}>
      <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center rounded-full bg-accent text-[10px] font-semibold text-foreground uppercase">{entry.author.charAt(0)}</span>
      <strong className="text-sm font-semibold text-foreground">{entry.author}</strong>
      <span className={entry.state === "APPROVED" ? "text-(--success)" : undefined}>{label}</span>
      <SessionTime timestamp={Date.parse(entry.at)} trailing />
    </header>
    <div className="px-3 pt-2.5 pb-2">
      {entry.body.trim() && <GitHubMarkdown text={entry.body} open={open} />}
      <GitHubMessageActions entry={entry} />
    </div>
  </div>
}

/** A line comment and its replies. Resolved threads start collapsed, as on GitHub. */
function Thread({ entry, repo, number, active, open }: { entry: Entry; repo: string; number: number; active?: string; open: (ref: GitHubRef) => void }) {
  const actions = useContext(GitHubActions)
  const thread = entry.thread
  const anchored = Boolean(active && [entry, ...entry.replies ?? []].some(message => message.url?.endsWith(active)))
  const [expanded, setExpanded] = useState(!thread?.resolved || anchored)
  const [replying, setReplying] = useState(false)
  const [reply, setReply] = useState("")
  const [resolving, setResolving] = useState(false)
  const [error, setError] = useState<string>()
  const canToggle = thread && (thread.resolved ? thread.canUnresolve : thread.canResolve)
  async function toggleResolved() {
    if (!actions || !thread) return
    setResolving(true); setError(undefined)
    try { await actions.send({ kind: "resolve", threadId: thread.id, resolved: !thread.resolved }); if (!thread.resolved) setExpanded(false) }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) } finally { setResolving(false) }
  }
  return <>
    {entry.path && <header className="flex min-w-0 items-center gap-2 border-b border-border/30 bg-muted/45 px-2 py-1 text-xs">
      {thread?.resolved && <Button size="icon-xs" variant="ghost" aria-expanded={expanded} aria-label={expanded ? "Collapse resolved conversation" : "Expand resolved conversation"}
        onClick={() => setExpanded(value => !value)}><Icon icon={ArrowRight01Icon} size={12} className={expanded ? "rotate-90" : undefined} /></Button>}
      <Icon icon={File01Icon} size={13} className="shrink-0 text-muted-foreground" />
      <code className="min-w-0 flex-1 wrap-anywhere">{entry.path}{entry.line != null && <span className="text-muted-foreground"> · Line {entry.line}</span>}</code>
      {thread?.resolved && <span className="shrink-0 text-muted-foreground">Resolved</span>}
    </header>}
    {expanded && <>
      <Message entry={entry} label={activityLabel(entry)} active={active} open={open} />
      {entry.replies?.map(message => <div key={message.id} className="border-t border-border/50">
        <Message entry={message} label="replied" active={active} open={open} reply />
      </div>)}
      {actions && <div className="border-t border-border/30 px-3 py-2">
        {replying ? <GitHubCommentForm label="Reply to this conversation" value={reply} setValue={setReply} autoFocus cancel={() => setReplying(false)}
          submit={async body => { await actions.send({ kind: "reply", repo, number, commentId: entry.commentId!, body }); setReplying(false) }} />
          : <div className="flex items-center gap-1">
            {entry.commentId && <Button size="xs" variant="ghost" onClick={() => setReplying(true)}>Reply</Button>}
            {canToggle && <Button size="xs" variant="ghost" disabled={resolving} onClick={() => void toggleResolved()}>{thread.resolved ? "Unresolve conversation" : "Resolve conversation"}</Button>}
            {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
          </div>}
      </div>}
    </>}
  </>
}

/** Comments, reviews, and review threads in time order. Replies stay beneath the line comment they answer. */
export function GitHubActivity({ activity, repo, number, anchor, open }: { activity: Entry[]; repo: string; number: number; anchor?: string; open: (ref: GitHubRef) => void }) {
  if (!activity.length) return <p className="text-sm text-muted-foreground">No comments yet.</p>
  return <ol className="space-y-3" aria-label="Activity">
    {activity.map(entry => <li key={entry.id} className="flex min-w-0 gap-2">
      <Icon icon={entry.state === "APPROVED" ? CheckmarkCircle02Icon : Message01Icon} size={14} className="mt-3 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1 overflow-hidden rounded-lg border border-border/60 bg-card">
        {entry.replies ? <Thread entry={entry} repo={repo} number={number} active={anchor} open={open} />
          : <>
            {entry.path && <header className="flex min-w-0 items-center gap-2 border-b border-border/30 bg-muted/45 px-3 py-1.5 text-xs">
              <Icon icon={File01Icon} size={13} className="shrink-0 text-muted-foreground" />
              <code className="min-w-0 wrap-anywhere">{entry.path}{entry.line != null && <span className="text-muted-foreground"> · Line {entry.line}</span>}</code>
            </header>}
            <Message entry={entry} label={entry.kind === "inline" ? "replied" : activityLabel(entry)} active={anchor} open={open} />
          </>}
      </div>
    </li>)}
  </ol>
}
