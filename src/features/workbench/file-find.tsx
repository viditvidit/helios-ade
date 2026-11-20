import { ArrowDown01Icon, ArrowUp01Icon, Search01Icon } from "@hugeicons/core-free-icons"
import { Popover } from "radix-ui"
import { useEffect, useMemo, useState } from "react"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import { IconButton } from "@/components/icon-button"
import type { SourceMatch } from "./file-source"

export function FileFind({ text, showSource, onMatch }: {
  text: string
  showSource: () => void
  onMatch: (match?: SourceMatch) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [index, setIndex] = useState(0)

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
    setOpen(next)
    if (next) showSource()
  }}>
    <Popover.Trigger asChild>
      <IconButton label="Find in file" size="icon-xs" tooltip={false} disabled={!text}><Icon icon={Search01Icon} /></IconButton>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content data-slot="code-find" className="code-find" align="end" sideOffset={6} aria-label="Find in file">
        <Input aria-label="Search file contents" placeholder="Find in file…" value={query} onChange={(event) => {
          setQuery(event.currentTarget.value)
          setIndex(0)
        }} onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return
          event.preventDefault()
          step(event.shiftKey ? -1 : 1)
        }} />
        <span role="status">{query && (matches.length ? (active + 1) + " of " + matches.length : "No matches")}</span>
        <IconButton label="Previous match" tooltip={false} disabled={!matches.length} onClick={() => step(-1)}><Icon icon={ArrowUp01Icon} /></IconButton>
        <IconButton label="Next match" tooltip={false} disabled={!matches.length} onClick={() => step(1)}><Icon icon={ArrowDown01Icon} /></IconButton>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
}
