import { useId, type ComponentProps, type ReactNode } from "react"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Button } from "@/components/ui/button"
import { GitMergeIcon, GitPullRequestClosedIcon, GitPullRequestDraftIcon, GitPullRequestIcon, InformationCircleIcon, CancelCircleIcon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { MarkdownSurface } from "@/components/MarkdownSurface"
import { WebLink } from "@/components/WebLink"
import { SessionTime } from "@/features/Sessions"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"
import type { GitHubRow } from "@/shared/github"

const control = "min-w-0 rounded-lg border border-border/30 bg-muted/45 px-2.5 py-1.5 text-sm text-foreground disabled:opacity-50"

export function GitHubSelect<T extends string>({ label, value, options, disabled, onChange }: {
  label: string; value: T; options: ReadonlyArray<readonly [T, string]>; disabled?: boolean; onChange: (value: T) => void
}) {
  const id = useId()
  return <div className="flex min-w-0 flex-col gap-1">
    <label htmlFor={id} className="text-xs text-muted-foreground">{label}</label>
    <Select value={value} disabled={disabled} onValueChange={next => onChange(next as T)}>
      <SelectTrigger id={id} className="w-full border-border/30 bg-muted/45 focus-visible:bg-muted data-open:bg-muted">
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="start" className="max-w-(--radix-select-content-available-width) border border-border/30 ring-0">
        {options.map(([option, name]) => <SelectItem key={option} value={option}>{name}</SelectItem>)}
      </SelectContent>
    </Select>
  </div>
}

export function GitHubText({ label, className, ...props }: ComponentProps<"textarea"> & { label: string }) {
  return <label className={`flex min-w-0 flex-col gap-1 text-xs text-muted-foreground ${className ?? ""}`}>
    {label}<textarea className={`${control} min-h-20 resize-y`} {...props} />
  </label>
}

export function GitHubInput({ label, className, ...props }: ComponentProps<"input"> & { label: string }) {
  return <label className={`flex min-w-0 flex-col gap-1 text-xs text-muted-foreground ${className ?? ""}`}>
    {label}<input className={control} {...props} />
  </label>
}

export function GitHubErrorMessage({ children }: { children: ReactNode }) {
  return children ? <p role="alert" className="wrap-anywhere text-sm text-destructive">{children}</p> : null
}

export function GitHubMarkdown({ text }: { text: string }) {
  return <MarkdownSurface className="wrap-anywhere text-sm"><Markdown skipHtml remarkPlugins={[remarkGfm]} components={{
    a: ({ href, children }) => href && /^https?:\/\//i.test(href) ? <WebLink href={href}>{children}</WebLink> : <span>{children}</span>,
    img: ({ alt }) => <span>{alt}</span>,
  }}>{text}</Markdown></MarkdownSurface>
}

const colors: Record<string, string> = {
  open: "bg-(--success-background) text-(--success)",
  closed: "bg-(--destructive-background) text-destructive",
  merged: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
}

type ItemStatus = Pick<GitHubRow, "state" | "draft" | "kind">
const itemState = (item: ItemStatus) => item.draft && item.state === "open" ? "draft" : item.state

export function GitHubStateIcon({ item }: { item: ItemStatus }) {
  const state = itemState(item)
  const icon = item.kind === "issue" ? state === "closed" ? CancelCircleIcon : InformationCircleIcon :
    state === "merged" ? GitMergeIcon : state === "closed" ? GitPullRequestClosedIcon : state === "draft" ? GitPullRequestDraftIcon : GitPullRequestIcon
  const tone = state === "merged" ? "text-violet-700 dark:text-violet-300" :
    state === "closed" ? "text-destructive" : state === "open" ? "text-(--success)" : "text-muted-foreground"
  return <Icon icon={icon} className={`shrink-0 ${tone}`} size={14} />
}

export function GitHubStatus({ item }: { item: ItemStatus }) {
  const state = itemState(item)
  return <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs capitalize ${colors[state] ?? "bg-muted text-muted-foreground"}`}>
    <GitHubStateIcon item={item} />{state}
  </span>
}

export function GitHubTime({ value, trailing }: { value?: string; trailing?: boolean }) {
  return value ? <SessionTime timestamp={Date.parse(value)} trailing={trailing} /> : null
}

export function GitHubPages({ page, more, loading, setPage }: { page: number; more: boolean; loading: boolean; setPage: (page: number) => void }) {
  if (page === 1 && !more) return null
  return <div className="flex items-center gap-2 text-xs text-muted-foreground">
    <Button size="xs" variant="outline" className="border-border/30" disabled={page === 1 || loading} onClick={() => setPage(page - 1)}>Previous</Button>
    <span>Page {page}</span>
    <Button size="xs" variant="outline" className="border-border/30" disabled={!more || loading} onClick={() => setPage(page + 1)}>Next</Button>
  </div>
}
