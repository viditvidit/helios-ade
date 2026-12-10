import { ArrowDown01Icon, ArrowUp01Icon, Search01Icon } from "@hugeicons/core-free-icons"
import { Popover } from "radix-ui"
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import { IconButton } from "@/components/IconButton"
import type { SourceMatch } from "./CodeLines"

export function FileFind({ text, showSource, onMatch, label = "Find in file", open: controlledOpen, onOpenChange, onQueryActive, footer, shortcutOnly }: {
  label?: string
  open?: boolean
  onQueryActive?: (active: boolean) => void
  footer?: ReactNode
  shortcutOnly?: boolean
  onOpenChange?: (open: boolean) => void
  text: string
  showSource?: () => void
  onMatch: (match?: SourceMatch) => void
}) {
  const [localOpen, setOpen] = useState(false)
  const open = controlledOpen ?? localOpen
  const [query, setQuery] = useState("")
  const [index, setIndex] = useState(0)
  const returnFocus = useRef<HTMLElement>(null)

  useEffect(() => onQueryActive?.(open && !!query), [open, query, onQueryActive])
  const matches = useMemo(() => {
    if (!query || !open) return []
    const literal = query.replace(/[.*+?^{}()|[\]\\$]/g, "\\$&")
    return Array.from(text.matchAll(new RegExp(literal, "giu")), (m) => ({ start: m.index, end: m.index + m[0].length }))
  }, [open, query, text])
  const active = matches[index] ? index : 0

  useEffect(() => onMatch(matches[active]), [active, matches, onMatch])

  function step(direction: number) {
    if (matches.length) setIndex((active + direction + matches.length) % matches.length)
  }

  return <Popover.Root open={open} onOpenChange={(next) => {
    if (next && shortcutOnly && document.activeElement instanceof HTMLElement) returnFocus.current = document.activeElement
    setOpen(next)
    onOpenChange?.(next)
    if (next) showSource?.()
  }}>
    <Popover.Trigger asChild>
      <IconButton data-workspace-find label={label} size="icon-xs" title={shortcutOnly ? undefined : label}
        disabled={!text && controlledOpen === undefined} tabIndex={shortcutOnly ? -1 : undefined} aria-hidden={shortcutOnly || undefined}
        className={shortcutOnly ? "pointer-events-none opacity-0" : undefined}><Icon icon={Search01Icon} /></IconButton>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content data-slot="code-find" className="z-50 flex w-[335px] max-w-[calc(100vw-20px)] flex-col gap-1 rounded-lg border bg-popover p-1.5" align="end" sideOffset={6} aria-label={label}
        onCloseAutoFocus={shortcutOnly ? event => {
          event.preventDefault()
          returnFocus.current?.focus({ preventScroll: true })
        } : undefined}>
        <div className="flex w-full items-center gap-1">
          <Input className="h-7 flex-1 border-border shadow-none transition-none" aria-label={label} placeholder={label + "…"} value={query} onChange={(event) => {
            setQuery(event.currentTarget.value)
            setIndex(0)
          }} onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return
            event.preventDefault()
            step(event.shiftKey ? -1 : 1)
          }} />
          <span className="shrink-0 px-1 text-[length:11px] text-muted-foreground tabular-nums" role="status">{query && (matches.length ? (active + 1) + " of " + matches.length : "No matches")}</span>
          <IconButton className="rounded-md" label="Previous match" disabled={!matches.length} onClick={() => step(-1)}><Icon icon={ArrowUp01Icon} /></IconButton>
          <IconButton className="rounded-md" label="Next match" disabled={!matches.length} onClick={() => step(1)}><Icon icon={ArrowDown01Icon} /></IconButton>
        </div>
        {footer}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
}
