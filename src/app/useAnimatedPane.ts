import { useCallback, useLayoutEffect, useRef } from "react"
import { usePanelRef, type PanelSize } from "react-resizable-panels"

const ANIMATION_MS = 220

/**
 * Smoothly animates a ResizablePanel between 0 and its last user-chosen pixel width
 * using a native CSS flex-basis transition so react-resizable-panels does not re-render
 * per frame and a pinned right-hand workbench/side-chat does not double-reflow.
 */
export function useAnimatedPane(visible: boolean, defaultWidth: number, minimumWidth: number, {
  enabled = true,
  onCollapse,
  onCommit,
}: {
  enabled?: boolean
  onCollapse?: () => void
  onCommit?: (pixels: number) => void
} = {}) {
  const panelRef = usePanelRef()
  const contentRef = useRef<HTMLDivElement>(null)
  const rememberedWidth = useRef(defaultWidth)
  const previousVisible = useRef(visible)
  const animating = useRef(false)

  const onResize = useCallback(({ inPixels }: PanelSize) => {
    if (animating.current || !enabled) return
    if (inPixels === 0 && visible) onCollapse?.()
    else if (visible && inPixels >= minimumWidth) rememberedWidth.current = inPixels
  }, [visible, minimumWidth, enabled, onCollapse])

  const commit = useCallback((pixels: number) => {
    if (pixels < minimumWidth) return
    rememberedWidth.current = pixels
    onCommit?.(pixels)
  }, [minimumWidth, onCommit])

  useLayoutEffect(() => {
    const toggled = previousVisible.current !== visible
    previousVisible.current = visible
    const content = contentRef.current
    const panelEl = content?.closest<HTMLElement>("[data-panel]") ?? null
    const groupEl = panelEl?.closest<HTMLElement>("[data-group]") ?? null

    const applySettledContent = (open: boolean) => {
      if (!content) return
      content.style.width = open ? "" : `${rememberedWidth.current}px`
      content.style.visibility = open ? "" : "hidden"
      content.style.opacity = open ? "1" : "0"
      content.style.pointerEvents = open ? "" : "none"
    }

    if (!enabled) {
      animating.current = false
      applySettledContent(visible)
      return
    }

    if (!toggled) {
      applySettledContent(visible)
      const frame = requestAnimationFrame(() => {
        const panel = panelRef.current
        if (!panel) return
        const from = panel.getSize().inPixels
        if (visible && from >= minimumWidth) rememberedWidth.current = from
        const target = visible ? rememberedWidth.current : 0
        if (Math.abs(from - target) > 1) panel.resize(target)
      })
      return () => cancelAnimationFrame(frame)
    }

    if (!content || !panelEl || !groupEl) return
    const from = Math.round(panelEl.getBoundingClientRect().width)
    const target = visible ? rememberedWidth.current : 0
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches

    if (reducedMotion || Math.abs(from - target) <= 1) {
      animating.current = false
      delete groupEl.dataset.sidebarAnimating
      panelEl.style.removeProperty("--sidebar-animated-width")
      applySettledContent(visible)
      panelRef.current?.resize(target)
      return
    }

    animating.current = true
    // Pin a visible right-hand workbench/side-chat at its exact pixel width when the final layout preserves it,
    // preventing react-resizable-panels from shrinking it by percentage and snapping it back on every frame.
    const contextEl = groupEl.querySelector<HTMLElement>('[data-panel][id="context"]')
    const mainEl = groupEl.querySelector<HTMLElement>('[data-panel][id="main"]')
    let pinnedContext: HTMLElement | null = null
    if (contextEl && mainEl && !contextEl.querySelector("[data-workbench-full-view]")) {
      const contextWidth = Math.round(contextEl.getBoundingClientRect().width)
      const mainWidth = Math.round(mainEl.getBoundingClientRect().width)
      const finalMainWidth = mainWidth + from - target
      if (contextWidth > 0 && (!visible || finalMainWidth - contextWidth >= 270)) {
        contextEl.style.setProperty("--pinned-context", `${contextWidth}px`)
        contextEl.dataset.pinnedContext = ""
        pinnedContext = contextEl
      }
    }

    content.style.width = `${rememberedWidth.current}px`
    content.style.visibility = "visible"
    content.style.pointerEvents = visible ? "" : "none"
    content.style.opacity = from <= 1 ? "0" : content.style.opacity || "1"

    panelEl.style.setProperty("--sidebar-animated-width", `${from}px`)
    groupEl.dataset.sidebarAnimating = "prepare"

    let finished = false
    let timer = 0
    let frame = 0

    const finish = (syncPanel: boolean) => {
      if (finished) return
      finished = true
      cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      panelEl.removeEventListener("transitionend", onTransitionEnd)
      if (syncPanel) {
        panelRef.current?.resize(target)
      }
      delete groupEl.dataset.sidebarAnimating
      panelEl.style.removeProperty("--sidebar-animated-width")
      if (pinnedContext) {
        delete pinnedContext.dataset.pinnedContext
        pinnedContext.style.removeProperty("--pinned-context")
      }
      animating.current = false
      if (syncPanel) applySettledContent(visible)
    }

    const onTransitionEnd = (event: TransitionEvent) => {
      if (event.target === panelEl && event.propertyName === "flex-basis") finish(true)
    }
    panelEl.addEventListener("transitionend", onTransitionEnd)

    frame = requestAnimationFrame(() => {
      if (finished) return
      groupEl.dataset.sidebarAnimating = "active"
      panelEl.style.setProperty("--sidebar-animated-width", `${target}px`)
      content.style.opacity = visible ? "1" : "0"
      timer = window.setTimeout(() => finish(true), ANIMATION_MS + 80)
    })

    return () => {
      // If interrupted by another toggle, capture current visual width on the next effect without snapping to the old target.
      if (!finished) {
        finished = true
        cancelAnimationFrame(frame)
        window.clearTimeout(timer)
        panelEl.removeEventListener("transitionend", onTransitionEnd)
        if (pinnedContext) {
          delete pinnedContext.dataset.pinnedContext
          pinnedContext.style.removeProperty("--pinned-context")
        }
        animating.current = false
      }
    }
  }, [visible, enabled, minimumWidth, panelRef])

  return {
    panelRef,
    contentRef,
    onResize,
    commit,
    minSize: `${minimumWidth}px`,
  }
}
