import { cn } from "@/lib/utils"
import syntax from "@/shared/highlightCode.module.css"
import { useFileScroll } from "../useWorkbenchViewState"
import { memo, useLayoutEffect, useRef } from "react"
import type { CSSProperties, ReactNode } from "react"

/** The scrolling review pane in Last turn, commit, and Changes reviews. */
export const reviewScroll = '[data-review-scroll], [data-slot="review-scroll"]'

export type SourceMatch = { start: number; end: number }
export type CodeLine = { text: string; number?: number; kind?: "hunk" | "gap" | "insert" | "delete" | "meta" }

export function markMatch(text: string, match?: SourceMatch, offset = 0) {
  if (!match || match.end <= offset || match.start >= offset + text.length) return text
  const start = Math.max(0, match.start - offset)
  const end = Math.min(text.length, match.end - offset)
  return <>{text.slice(0, start)}<mark>{text.slice(start, end)}</mark>{text.slice(end)}</>
}

export const CodeLines = memo(function CodeLines({ lines, view = "source", viewer = false, label, wrap, match, renderLine }: {
  lines: CodeLine[]
  view?: "source" | "diff"
  viewer?: boolean
  label: string
  wrap: boolean
  match?: SourceMatch
  renderLine?: (index: number, match?: SourceMatch) => ReactNode
}) {
  const viewport = useRef<HTMLDivElement>(null)
  useFileScroll(viewport, view === "diff" ? "patch" : "file-source")

  useLayoutEffect(() => {
    const scroller = viewport.current
    const mark = scroller?.querySelector("mark")
    if (!scroller || !mark) return
    const bounds = scroller.getBoundingClientRect()
    const target = mark.getBoundingClientRect()
    const gutter = mark.closest('[data-slot="code-row"]')?.firstElementChild?.getBoundingClientRect().width ?? 0
    if (target.top < bounds.top || target.bottom > bounds.bottom) {
      scroller.scrollTop += target.top - bounds.top - scroller.clientHeight / 3
    }
    if (!wrap && (target.left < bounds.left + gutter || target.right > bounds.right)) {
      scroller.scrollLeft += target.left - bounds.left - gutter - 10
    }
  }, [lines, match, wrap])

  // WebKit latches a wheel gesture to the diff's horizontal scroller and drops its vertical part,
  // so the review only scrolled over file headers. Hand vertical movement to the scrolling pane.
  const horizontal = !wrap && view === "diff"
  useLayoutEffect(() => {
    const node = viewport.current
    const pane = node?.parentElement?.closest<HTMLElement>(reviewScroll)
    const code = node?.firstElementChild
    if (!node || !horizontal || !pane || !code) return
    const forward = (event: WheelEvent) => {
      if (event.ctrlKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return
      event.preventDefault()
      pane.scrollBy({ top: event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY })
    }
    // Leave vertical scrolling native whenever the lines fit the review pane.
    const update = () => {
      if (node.scrollWidth > node.clientWidth) node.addEventListener("wheel", forward, { passive: false })
      else node.removeEventListener("wheel", forward)
    }
    const observer = new ResizeObserver(update)
    observer.observe(node)
    observer.observe(code)
    return () => { observer.disconnect(); node.removeEventListener("wheel", forward) }
  }, [horizontal])

  const largest = lines.reduce((highest, line) => Math.max(highest, line.number ?? 0), 0)
  const gutter = Math.max(2, String(largest).length)
  let offset = 0
  return <div ref={viewport} className={`select-text font-mono text-[length:12px]/[1.65] [tab-size:4] data-viewer:min-h-0 data-viewer:flex-auto data-viewer:overflow-auto data-viewer:overscroll-contain data-viewer:bg-background data-viewer:py-2 data-viewer:[contain:layout_style_paint] data-diff:max-w-full data-diff:bg-card! [&_mark]:rounded-[2px] [&_mark]:bg-accent [&_mark]:text-inherit ${!wrap && view === "diff" ? "overflow-x-auto overflow-y-hidden" : ""} ${syntax.syntax}`} data-viewer={viewer || undefined} data-diff={view === "diff" || undefined} style={{ "--code-gutter": `calc(${gutter}ch + 18px)` } as CSSProperties}
    data-wrap={wrap || undefined} tabIndex={0} role="region" aria-label={label}>
    <code className={cn("block bg-inherit [font:inherit]", wrap ? "w-full min-w-0" : "min-w-max")}>{lines.map((line, index) => {
      const start = offset
      offset += line.text.length + 1
      const hit = match && match.end > start && match.start < offset - 1
        ? { start: match.start - start, end: match.end - start }
        : undefined
      if (line.kind === "gap") return <span key={index} className="block border-y border-border/25 bg-muted/20 py-0.5 font-sans text-[11px] text-muted-foreground/75 select-none first:border-t-0 last:border-b-0"><span className={cn("inline-block px-3", !wrap && "sticky start-0")}>{markMatch(line.text, hit)}</span></span>
      return <span key={index} className={cn("grid min-h-[1lh] grid-cols-[var(--code-gutter)_minmax(0,1fr)] bg-inherit",
        view === "diff" && line.kind === "insert" && "bg-(--success-background)",
        view === "diff" && line.kind === "delete" && "bg-(--destructive-background)",
        view === "diff" && line.kind === "meta" && "text-muted-foreground",
        view === "diff" && line.kind === "hunk" && "bg-muted text-muted-foreground")} data-slot="code-row" data-kind={line.kind}>
        <span className={cn("border-s-2 border-transparent bg-inherit ps-1.5 pe-2 text-end text-muted-foreground select-none",
          !wrap && "sticky start-0",
          line.kind === "insert" && "border-(--diff-additions) text-(--diff-additions)",
          line.kind === "delete" && "border-(--diff-deletions) text-(--diff-deletions)",
          line.kind === "hunk" && "hidden")} aria-hidden="true">{line.number}</span>
        <span className={cn("px-2", wrap ? "min-w-0 whitespace-pre-wrap wrap-anywhere" : "whitespace-pre", line.kind === "hunk" && "col-span-full")}>{renderLine?.(index, hit) ?? markMatch(line.text, hit)}</span>
      </span>
    })}</code>
  </div>
})
