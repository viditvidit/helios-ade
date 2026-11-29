import { cn } from "@/lib/utils"
import { useCallback, useLayoutEffect, useRef, useState } from "react"
import type { ReactNode } from "react"

export function ScrollEdges({ children, label, className = "", viewportClassName = "", bottom = true, sidebar = false, fill = false, transcriptFade = false, edgeClassName, role = "region", viewportSlot, onScroll }: {
  children: ReactNode
  label: string
  className?: string
  viewportClassName?: string
  bottom?: boolean
  sidebar?: boolean
  fill?: boolean
  transcriptFade?: boolean
  /** Edge fade color for surfaces other than the page or sidebar background. */
  edgeClassName?: string
  role?: "region" | "navigation"
  viewportSlot?: string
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

  const edgeClass = cn(
    "pointer-events-none absolute inset-x-0 z-1 h-5 opacity-0 motion-safe:transition-opacity motion-safe:duration-[140ms] motion-safe:ease-out",
    transcriptFade ? "transcript-fade h-6" : "[mask-image:linear-gradient(var(--edge-direction),#000_0%,rgb(0_0_0/.92)_30%,rgb(0_0_0/.5)_60%,transparent_100%)]",
    edgeClassName ?? (sidebar ? "bg-sidebar" : "bg-background"),
  )

  return <div className={cn("relative isolate flex min-h-0 min-w-0 flex-1", className)}>
    <div ref={viewport} data-slot={viewportSlot} className={cn("min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain focus:outline-none", viewportClassName)} role={role} aria-label={label} tabIndex={0}
      onScroll={(event) => { update(event.currentTarget); onScroll?.(event.currentTarget) }}>
      <div ref={content} className={fill ? "flex min-h-full flex-col" : undefined}>{children}</div>
    </div>
    <span aria-hidden="true" className={cn(edgeClass, "top-0 [--edge-direction:to_bottom]", transcriptFade && "-scale-y-100", edges.top && "opacity-100")} />
    {bottom && <span aria-hidden="true" className={cn(edgeClass, "bottom-0 [--edge-direction:to_top]", edges.bottom && "opacity-100")} />}
  </div>
}
