import { useRef, useState } from "react"

export function useChatSelection(currentId: string | undefined) {
  const sidebar = useRef<HTMLElement>(null)
  const anchor = useRef<string>(undefined)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())

  function clear() {
    anchor.current = undefined
    setSelected(new Set())
  }

  function visibleRows() {
    return Array.from(sidebar.current?.querySelectorAll<HTMLElement>("[data-chat-row-id]") ?? [])
      .filter(row => row.offsetParent !== null)
      .map(row => row.dataset.chatRowId!)
  }

  function selectRange(id: string) {
    const rows = visibleRows()
    const end = rows.indexOf(id)
    if (end === -1) return
    const start = rows.indexOf(anchor.current ?? currentId ?? id)
    const first = start === -1 ? end : start
    anchor.current = rows[first]
    setSelected(new Set(rows.slice(Math.min(first, end), Math.max(first, end) + 1)))
  }

  function toggle(id: string) {
    anchor.current = id
    setSelected(current => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function open(id: string) {
    clear()
    anchor.current = id
  }

  return { sidebar, selected, selectRange, toggle, clear, open, visibleRows }
}
