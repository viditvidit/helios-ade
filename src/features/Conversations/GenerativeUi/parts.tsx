import type { CSSProperties, ReactNode } from "react"
import { cn } from "cn"
import { FileMention } from "../Transcript/MessageText"
import { accents } from "./schemas"

// Surfaces sit on the settings surface in the reply, and on the page background inside a card for a visible step.
export const surface = "rounded-lg border border-border/30 bg-(--settings-surface) in-data-gui-card:bg-background"
// The shared Button has no focus style of its own, so controls here draw the ring token.
export const focusRing = "outline-none focus-visible:ring-2 focus-visible:ring-ring"
export const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })

// Categorical colors come from --chart-* tokens. A component sets --gui-accent and its parts tint from it.
export type Accent = typeof accents[number]
export const accent = (color: Accent | undefined, index = 0) => ({ "--gui-accent": `var(--chart-${color ?? accents[index % accents.length]})` }) as CSSProperties

const pathPattern = String.raw`(?:\.{0,2}\/)?(?:(?:[\w@.[\]-]+|\([\w-]+\))\/)+[\w@.[\]-]+\.[a-z][a-z0-9]{0,7}(?::\d+(?:[:-]\d+)?)?`
// A slash is required, so product names such as "Node.js" stay text. A leading domain is a web address, not a file.
const inline = new RegExp(String.raw`${"`"}([^${"`"}\n]+)${"`"}|(?<![\w/:.@~-])(?![\w.-]+\.(?:com|org|net|io|dev|ai|app)\/)(${pathPattern})(?![\w/])`, "gi")
const onlyPath = new RegExp(`^${pathPattern}$`, "i")

/** Component text with its backticks drawn as code and its project paths opening the file, as in the prose around it. */
export function Inline({ text }: { text: string }) {
  if (typeof text !== "string") return text
  const parts: ReactNode[] = []
  let offset = 0
  for (const match of text.matchAll(inline)) {
    const [token, code, path] = match
    if (match.index > offset) parts.push(text.slice(offset, match.index))
    parts.push(path || onlyPath.test(code) ? <FileMention key={match.index} path={path || code} />
      : <code key={match.index} className="rounded-sm bg-muted px-1 py-px font-mono text-[0.92em]">{code}</code>)
    offset = match.index + token.length
  }
  return offset ? <>{parts}{text.slice(offset)}</> : text
}

/** A titled surface whose rows are separated by hairlines. Its list is a grid, so rows can share columns. */
export function Panel({ title, summary, className, children }: { title: string; summary?: ReactNode; className?: string; children: ReactNode }) {
  return <section aria-label={title} className={cn(surface, "min-w-0 text-[length:13px]/5")}>
    <header className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 px-3 py-2.5">
      <h3 className="min-w-0 font-medium text-pretty">{title}</h3>
      {summary && <p className="text-xs text-muted-foreground tabular-nums">{summary}</p>}
    </header>
    <ul className={cn("grid min-w-0", className)}>{children}</ul>
  </section>
}
/** One row of a Panel, on the panel's columns. The outer columns include its 12px side padding. */
export const panelRow = "col-span-full grid min-w-0 grid-cols-subgrid gap-y-1 border-t border-border/30 px-3 py-2.5"
