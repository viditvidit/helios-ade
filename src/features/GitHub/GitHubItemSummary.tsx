import { useState } from "react"
import { ArrowRight01Icon, GitPullRequestIcon, Message01Icon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import type { GitHubDetail as ItemDetail } from "@/shared/github"
import { GitHubStatus, GitHubTime } from "./GitHubControls"
import type { SendGitHubWrite } from "./GitHubBodyEditor"
import { GitHubActivityThread } from "./GitHubActivityThread"
import { githubActivityThreads } from "./githubActivityThreads"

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

export function GitHubActivity({ detail, anchor, send, disabled, file }: { detail: ItemDetail; anchor?: string; file?: string; send: SendGitHubWrite; disabled: boolean }) {
  const threads = githubActivityThreads(detail.activity, anchor).filter(thread => !file ||
    thread.messages.some(({ entry }) => entry.id.startsWith("inline-") && entry.path === file))
  if (file && !threads.length) return null
  const heading = file ? "Review comments" : "Activity"
  return <section className={file ? "space-y-3 border-t border-border/30 p-3" : "space-y-3 border-t border-border/30 pt-5"} aria-label={heading}>
    <h3 className="text-base font-semibold">{heading}</h3>
    <ol className="ms-3 border-s border-border/30">
      {!file && detail.createdAt && <li className="relative ms-4 pb-3 text-sm text-muted-foreground">
        <span className="absolute -start-7 top-0 grid size-6 place-items-center rounded-full bg-muted">
          <Icon icon={detail.kind === "pull" ? GitPullRequestIcon : Message01Icon} size={13} />
        </span>
        <span className="font-medium text-foreground">{detail.author}</span> opened this {detail.kind === "pull" ? "pull request" : "issue"}{" "}<GitHubTime value={detail.createdAt} trailing />
      </li>}
      {threads.map(thread => <GitHubActivityThread key={thread.id} thread={thread} detail={detail} anchor={anchor} send={send} disabled={disabled} />)}
    </ol>
    {detail.activity.length === 0 && !detail.createdAt && <p className="text-sm text-muted-foreground">No activity yet.</p>}
    {!file && <Comment detail={detail} disabled={disabled} send={send} />}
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
