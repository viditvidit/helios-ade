import { useEffect, useRef, useState } from "react"
import { ArrowRight01Icon, CheckmarkCircle02Icon, GitPullRequestIcon, Message01Icon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import type { GitHubDetail as ItemDetail } from "@/shared/github"
import { GitHubMarkdown, GitHubStateIcon, GitHubStatus, GitHubTime } from "./GitHubControls"

import { GitHubActivityActions } from "./GitHubActivityActions"
import type { SendGitHubWrite } from "./GitHubBodyEditor"

function Comment({ detail, disabled, send }: { detail: ItemDetail; disabled: boolean; send: SendGitHubWrite }) {
  const [body, setBody] = useState("")
  return <form className="flex items-end gap-2 rounded-lg border border-border/30 bg-card/30 p-2" onSubmit={event => {
    event.preventDefault()
    if (body.trim() && !disabled) void send({ kind: "comment", item: detail.kind, number: detail.number, body }).then(sent => { if (sent) setBody("") })
  }}>
    <textarea aria-label="Comment" placeholder="Leave a comment…" rows={body.includes("\n") ? 3 : 1} maxLength={32_000} value={body}
      onChange={event => setBody(event.target.value)} className="min-h-8 min-w-0 flex-1 resize-y rounded-sm bg-transparent px-2 py-1.5 text-sm" />
    <Button size="sm" variant="ghost" type="submit" disabled={!body.trim() || disabled}>Comment</Button>
  </form>
}

export function GitHubActivity({ detail, anchor, send, disabled }: { detail: ItemDetail; anchor?: string; send: SendGitHubWrite; disabled: boolean }) {
  const highlighted = useRef<HTMLLIElement>(null)
  useEffect(() => { if (anchor) highlighted.current?.scrollIntoView({ block: "nearest" }) }, [anchor])
  return <section className="space-y-3 border-t pt-5" aria-label="Activity">
    <h3 className="text-base font-semibold">Activity</h3>
    <ol className="ms-3 border-s">
      {detail.createdAt && <li className="relative ms-4 pb-3 text-sm text-muted-foreground">
        <span className="absolute -start-7 top-0 grid size-6 place-items-center rounded-full bg-muted">
          <Icon icon={detail.kind === "pull" ? GitPullRequestIcon : Message01Icon} size={13} />
        </span>
        <span className="font-medium text-foreground">{detail.author}</span> opened this {detail.kind === "pull" ? "pull request" : "issue"}{" "}<GitHubTime value={detail.createdAt} trailing />
      </li>}
      {detail.activity.map(entry => {
        const active = Boolean(anchor && entry.url?.endsWith(anchor))
        const approved = entry.state === "APPROVED"
        const event = entry.id.startsWith("review-") ? ({ APPROVED: "approved these changes", CHANGES_REQUESTED: "requested changes", COMMENTED: "reviewed", DISMISSED: "had a review dismissed" } as Record<string, string>)[entry.state ?? ""] ?? "reviewed" : entry.state || "commented"
        return <li key={entry.id} ref={active ? highlighted : undefined} className={`relative ms-4 space-y-1.5 rounded-md pb-3 ${active ? "bg-accent/75" : ""}`}>
          <span className="absolute -start-7 top-0 grid size-6 place-items-center rounded-full bg-muted text-muted-foreground">
            {["merged", "closed"].includes(entry.state ?? "") ? <GitHubStateIcon item={{ kind: detail.kind, state: entry.state! }} /> :
              <Icon icon={approved ? CheckmarkCircle02Icon : Message01Icon} size={13} />}
          </span>
          <p className="flex flex-wrap items-baseline gap-x-1.5 text-sm text-muted-foreground"><span className="font-medium text-foreground">{entry.author}</span>
            <span className={approved ? "text-(--success)" : undefined}>{event}</span><GitHubTime value={entry.at} trailing />
          </p>
          {entry.path && <p className="wrap-anywhere font-mono text-xs text-muted-foreground">{entry.path}{entry.line ? ` · ${entry.line}` : ""}</p>}
          {entry.body && <div className="rounded-md border bg-muted/45 px-3 py-2"><GitHubMarkdown text={entry.body} /></div>}
          <GitHubActivityActions detail={detail} entry={entry} send={send} disabled={disabled} controls="both" />
        </li>
      })}
    </ol>
    {detail.activity.length === 0 && !detail.createdAt && <p className="text-sm text-muted-foreground">No activity yet.</p>}
    <Comment detail={detail} disabled={disabled} send={send} />
  </section>
}

export function GitHubItemHeader({ detail }: { detail: ItemDetail }) {
  const { pull } = detail
  return <header className="space-y-2.5">
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <GitHubStatus item={detail} /><span>{detail.repo.split("/")[1]} #{detail.number}</span>
    </div>
    <h2 className="wrap-anywhere text-2xl font-semibold tracking-tight">{detail.title}</h2>
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
      {detail.author && <><span className="grid size-6 place-items-center rounded-full bg-muted text-[10px] uppercase" aria-hidden="true">{detail.author.slice(0, 2)}</span>
        <span className="font-medium text-foreground">@{detail.author}</span></>}
      {detail.createdAt && <>opened <GitHubTime value={detail.createdAt} trailing /></>}
      {pull && <><span aria-hidden="true">·</span><code className="min-w-0 wrap-anywhere" title={pull.head}>
        {pull.headRepo && pull.headRepo !== detail.repo ? `${pull.headRepo}:` : ""}{pull.headRef}
      </code><Icon icon={ArrowRight01Icon} size={12} /><code className="wrap-anywhere">{pull.baseRef}</code></>}
    </div>
  </header>
}
