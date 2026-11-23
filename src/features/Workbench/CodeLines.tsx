import { useFileScroll } from "./useWorkbenchViewState"
import { useLayoutEffect, useRef } from "react"
import type { CSSProperties, ReactNode } from "react"

export type SourceMatch = { start: number; end: number }
export type CodeLine = { text: string; number?: number; kind?: "hunk" | "insert" | "delete" | "meta" }

export function markMatch(text: string, match?: SourceMatch, offset = 0) {
  if (!match || match.end <= offset || match.start >= offset + text.length) return text
  const start = Math.max(0, match.start - offset)
  const end = Math.min(text.length, match.end - offset)
  return <>{text.slice(0, start)}<mark>{text.slice(start, end)}</mark>{text.slice(end)}</>
}

export function CodeLines({ lines, className, label, wrap, match, renderLine }: {
  lines: CodeLine[]
  className: string
  label: string
  wrap: boolean
  match?: SourceMatch
  renderLine?: (index: number, match?: SourceMatch) => ReactNode
}) {
  const viewport = useRef<HTMLDivElement>(null)
  useFileScroll(viewport, className)

  useLayoutEffect(() => {
    const scroller = viewport.current
    const mark = scroller?.querySelector("mark")
    if (!scroller || !mark) return
    const bounds = scroller.getBoundingClientRect()
    const target = mark.getBoundingClientRect()
    const gutter = mark.closest(".code-row")?.firstElementChild?.getBoundingClientRect().width ?? 0
    if (target.top < bounds.top || target.bottom > bounds.bottom) {
      scroller.scrollTop += target.top - bounds.top - scroller.clientHeight / 3
    }
    if (!wrap && (target.left < bounds.left + gutter || target.right > bounds.right)) {
      scroller.scrollLeft += target.left - bounds.left - gutter - 10
    }
  }, [lines, match, wrap])

  const largest = lines.reduce((highest, line) => Math.max(highest, line.number ?? 0), 0)
  const gutter = Math.max(2, String(largest).length)
  let offset = 0
  return <div ref={viewport} className={"code-lines " + className} style={{ "--code-gutter": `calc(${gutter}ch + 18px)` } as CSSProperties}
    data-wrap={wrap || undefined} tabIndex={0} role="region" aria-label={label}>
    <code>{lines.map((line, index) => {
      const start = offset
      offset += line.text.length + 1
      const hit = match && match.end > start && match.start < offset - 1
        ? { start: match.start - start, end: match.end - start }
        : undefined
      return <span key={index} className={line.kind ? "code-row " + line.kind : "code-row"}>
        <span className="code-line-number" aria-hidden="true">{line.number}</span>
        <span className="code-line-content">{renderLine?.(index, hit) ?? markMatch(line.text, hit)}</span>
      </span>
    })}</code>
  </div>
}
