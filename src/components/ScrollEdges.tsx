import { useCallback, useLayoutEffect, useRef, useState } from "react"
import type { ReactNode } from "react"

export function ScrollEdges({ children, label, className = "", viewportClassName = "", bottom = true, onScroll }: {
  children: ReactNode
  label: string
  className?: string
  viewportClassName?: string
  bottom?: boolean
  onScroll?: (viewport: HTMLDivElement) => void
}) {
  const viewport = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ top: false, bottom: false })

  const update = useCallback((node: HTMLDivElement) => {
    const top = node.scrollTop > 1
    const bottom = node.scrollHeight - node.clientHeight - node.scrollTop > 1
    setEdges((current) => current.top === top && current.bottom === bottom ? current : { top, bottom })
  }, [])

  useLayoutEffect(() => {
    const node = viewport.current
    if (!node || !content.current) return
    const observer = new ResizeObserver(() => update(node))
    observer.observe(node)
    observer.observe(content.current)
    update(node)
    return () => observer.disconnect()
  }, [update])

  return <div className={"scroll-edges " + className} data-fade-top={edges.top || undefined}
    data-fade-bottom={bottom && edges.bottom || undefined}>
    <div ref={viewport} className={"scroll-edges-viewport " + viewportClassName} role="region" aria-label={label} tabIndex={0}
      onScroll={(event) => { update(event.currentTarget); onScroll?.(event.currentTarget) }}>
      <div ref={content} className="scroll-edges-content">{children}</div>
    </div>
  </div>
}
