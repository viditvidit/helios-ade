import { useEffect, useId, useRef } from "react"
import { CheckmarkCircle02Icon, File01Icon, Message01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { WebLink } from "@/components/WebLink"
import { gitHubItemUrl, type GitHubActivity, type GitHubDetail } from "@/shared/github"
import { GitHubActivityActions } from "./GitHubActivityActions"
import type { SendGitHubWrite } from "./GitHubBodyEditor"
import { GitHubMarkdown, GitHubStateIcon, GitHubTime } from "./GitHubControls"
import type { ActivityThread } from "./githubActivityThreads"

function replyExcerpt(parent: GitHubActivity) {
  // Review bots often put a Markdown badge before the finding's title.
  return parent.body.replace(/!\[[^\]]*\]\([^)]*\)|<\/?[a-z][^>]*>/gi, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").split(/\r?\n/).map(line => line.trim()).find(Boolean)
    ?.replace(/^#{1,6}\s+|\*\*|`/g, "") || "Original comment"
}

function actionLabel(entry: GitHubActivity) {
  if (entry.id.startsWith("review-")) {
    switch (entry.state) {
      case "APPROVED": return "approved these changes"
      case "CHANGES_REQUESTED": return "requested changes"
      case "DISMISSED": return "had a review dismissed"
      default: return "reviewed"
    }
  }
  return entry.state || "commented"
}

export function GitHubActivityThread({ thread, detail, anchor, send, disabled }: {
  thread: ActivityThread; detail: GitHubDetail; anchor?: string; send: SendGitHubWrite; disabled: boolean
}) {
  const prefix = useId()
  const highlighted = useRef<HTMLDivElement>(null)
  const { messages, missingRoot } = thread
  const first = messages[0].entry
  const inline = first.id.startsWith("inline-")
  const card = Boolean(first.body || first.path || messages.length > 1)
  const line = first.line ?? first.originalLine
  const activeId = anchor && messages.find(({ entry }) => entry.url?.endsWith(anchor))?.entry.id
  useEffect(() => { if (activeId) highlighted.current?.scrollIntoView({ block: "nearest" }) }, [activeId])
  return <li className="relative ms-4 min-w-0 pb-3">
    <span aria-hidden="true" className="absolute -start-7 top-0.5 grid size-6 place-items-center rounded-full bg-background text-muted-foreground">
      {first.state === "merged" || first.state === "closed" ? <GitHubStateIcon item={{ kind: detail.kind, state: first.state }} /> :
        <Icon icon={first.state === "APPROVED" ? CheckmarkCircle02Icon : Message01Icon} size={14} />}
    </span>
    <div className={card ? "overflow-hidden rounded-lg border border-border/30 bg-card" : undefined}>
      {inline && first.path && <header className="flex flex-wrap items-baseline gap-x-2 gap-y-1 border-b border-border/30 bg-muted/45 px-3 py-2 text-xs">
        <Icon icon={File01Icon} size={14} className="shrink-0 self-center text-muted-foreground" />
        <code className="min-w-0 wrap-anywhere">{first.path}</code>
        {line != null && <span className="text-muted-foreground">{first.line == null ? "Original line" : "Line"} {line}</span>}
      </header>}
      {missingRoot && <p className="px-3 pt-2 text-xs"><WebLink external href={gitHubItemUrl({ ...detail, anchor: `#discussion_r${missingRoot}` })}>View original review comment on GitHub</WebLink></p>}
      {messages.map(({ entry, parent, body }, index) => {
        const active = entry.id === activeId
        return <div key={entry.id} id={`${prefix}-${entry.id}`} tabIndex={-1} ref={active ? highlighted : undefined}
          className={`min-w-0 scroll-m-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-current ${card ? "px-3 py-2.5" : ""} ${index ? "border-t border-border/30 bg-muted/15" : ""} ${active ? "bg-accent/60" : ""}`}>
          <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
            <strong className="text-sm font-medium text-foreground">{entry.author}</strong>
            <span className={entry.state === "APPROVED" ? "text-(--success)" : undefined}>
              {parent ? `replied to @${parent.author}` : entry.replyTo ? "replied" : actionLabel(entry)}
            </span>
            <GitHubTime value={entry.at} trailing />
          </div>
          {parent && <button type="button" aria-label={`Go to the original comment by ${parent.author}`}
            className="mt-1.5 block max-w-full truncate border-s-2 border-border ps-2 text-start text-xs text-muted-foreground hover:text-foreground focus-visible:underline"
            onClick={() => document.getElementById(`${prefix}-${parent.id}`)?.focus()}>{replyExcerpt(parent)}</button>}
          {body && <div className="mt-1.5"><GitHubMarkdown text={body} /></div>}
          <GitHubActivityActions detail={detail} entry={entry} disabled={disabled} send={send} controls={inline ? "edit" : "both"} />
        </div>
      })}
      {inline && first.comment && <div className="border-t border-border/30 px-3 py-1.5">
        <GitHubActivityActions detail={detail} entry={first} disabled={disabled} send={send} controls="reply" />
      </div>}
    </div>
  </li>
}
