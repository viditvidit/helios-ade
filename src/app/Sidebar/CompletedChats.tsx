import { useEffect, useRef, useState, type ReactNode } from "react"
import type { ActivityRow } from "./activityGroups"

const pageSize = 24

export function CompletedChats({ rows, renderRow }: {
  rows: ActivityRow[]
  renderRow: (row: ActivityRow) => ReactNode
}) {
  const [limit, setLimit] = useState(pageSize)
  const end = useRef<HTMLLIElement>(null)
  const hasMore = limit < rows.length

  useEffect(() => {
    if (!end.current) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setLimit(limit + pageSize)
    })
    observer.observe(end.current)
    return () => observer.disconnect()
  }, [hasMore, limit])

  return <ul className="relative">
    {rows.slice(0, limit).map(renderRow)}
    {hasMore && <li ref={end} aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-60" />}
  </ul>
}
