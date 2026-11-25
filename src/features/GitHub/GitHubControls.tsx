import type { ComponentProps, ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { MarkdownSurface } from "@/components/MarkdownSurface"
import { WebLink } from "@/components/WebLink"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"
import type { GitHubRow } from "@/shared/github"

const control = "min-w-0 rounded-md border bg-background px-2.5 py-1.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"

export function GitHubSelect({ label, children, className, ...props }: ComponentProps<"select"> & { label: string }) {
  return <label className={`flex min-w-0 flex-col gap-1 text-xs text-muted-foreground ${className ?? ""}`}>
    {label}<select className={control} {...props}>{children}</select>
  </label>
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
  merged: "bg-muted text-(--syntax-keyword)",
}

export function GitHubStatus({ item }: { item: Pick<GitHubRow, "state" | "draft"> }) {
  const state = item.draft && item.state === "open" ? "draft" : item.state
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs capitalize ${colors[state] ?? "bg-muted text-muted-foreground"}`}>{state}</span>
}

export function GitHubPages({ page, more, loading, setPage }: { page: number; more: boolean; loading: boolean; setPage: (page: number) => void }) {
  if (page === 1 && !more) return null
  return <div className="flex items-center gap-2 text-xs text-muted-foreground">
    <Button size="xs" variant="outline" disabled={page === 1 || loading} onClick={() => setPage(page - 1)}>Previous</Button>
    <span>Page {page}</span>
    <Button size="xs" variant="outline" disabled={!more || loading} onClick={() => setPage(page + 1)}>Next</Button>
  </div>
}
