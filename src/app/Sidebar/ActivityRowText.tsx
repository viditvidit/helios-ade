import { Fragment, useMemo, type ReactNode } from "react"
import { FadingText } from "@/components/FadingText"
import { useLiveTurns } from "@/features/Conversations"
import { summaryOf, type Session } from "@/features/Sessions"
import { cn } from "@/lib/utils"
import { previewText } from "@/shared/previewText"
import { sidebarRows, type SidebarElement } from "@/shared/sidebarLayout"

export const sidebarRowLineClass = "flex min-h-4 min-w-0 items-center gap-1.5 text-[length:11px] font-normal text-muted-foreground"
/** The right column sits beside every line and stays centered against the whole row. */
export const sidebarTrailingClass = "flex shrink-0 flex-col items-end justify-center gap-0.5 self-center text-[length:11px] font-normal text-muted-foreground"
export const sidebarTrailingLineClass = "flex min-h-4 items-center justify-end gap-1.5"

/** Subscribes to streamed text here so only the preview re-renders while a reply streams. */
export function ChatPreview({ message, source, className }: { message?: string; source: Session; className?: string }) {
  const turns = useLiveTurns(message === undefined ? source.turns : undefined)
  message ??= summaryOf({ ...source, turns }).preview
  return <span className={className}>{useMemo(() => previewText(message).slice(0, 240), [message])}</span>
}

export type SidebarRowItem = { element: SidebarElement; node: ReactNode }

function RowItems({ items, className }: { items: SidebarRowItem[]; className?: string }) {
  return <FadingText className={className}>
    <span className="flex min-h-4 items-center gap-1.5">
      {items.map(({ element, node }, index) => <Fragment key={element}>
        {node}
        {element === "project" && index < items.length - 1 && <span aria-hidden="true" className="-mx-0.5">·</span>}
      </Fragment>)}
    </span>
  </FadingText>
}

/**
 * Rows without items take no space. The title keeps its own size and fades before the items beside it.
 * `dropRows` marks rows as drop targets for the layout editor, which shows empty ones while dragging.
 */
export function ActivityRowText({ rows, dropRows }: { rows: SidebarRowItem[][]; dropRows?: boolean }) {
  return <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-start">
    {rows.map((items, row) => {
      const slot = dropRows ? sidebarRows[row] : undefined
      if (!items.length) return slot ? <span key={row} data-sidebar-slot={slot} className="hidden min-h-4 rounded-sm border border-dashed border-primary/50 in-data-sidebar-dragging:block" /> : null
      const at = items.findIndex(item => item.element === "title")
      if (at < 0) return <small key={row} data-sidebar-slot={slot} className={sidebarRowLineClass}><RowItems items={items} className="flex-1" /></small>
      const before = items.slice(0, at), after = items.slice(at + 1)
      return <span key={row} data-sidebar-slot={slot} className="flex min-w-0 items-center gap-1.5">
        {before.length > 0 && <small className={cn(sidebarRowLineClass, "max-w-[40%] shrink-0")}><RowItems items={before} /></small>}
        <FadingText>{items[at].node}</FadingText>
        {after.length > 0 && <small className={cn(sidebarRowLineClass, "max-w-[40%] shrink-0")}><RowItems items={after} /></small>}
      </span>
    })}
  </span>
}
