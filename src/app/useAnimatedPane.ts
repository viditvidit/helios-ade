import { useCallback, useLayoutEffect, useRef, useState } from "react"
import { animate, useReducedMotion } from "motion/react"
import { usePanelRef, type PanelSize } from "react-resizable-panels"

/**
 * Smoothly animates a ResizablePanel between 0 and its last user-chosen pixel width
 * while keeping inner content clipped at a fixed width during transitions.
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
  const reducedMotion = useReducedMotion()
  const rememberedWidth = useRef(defaultWidth)
  const previousVisible = useRef(visible)
  const animating = useRef(false)
  const [settled, setSettled] = useState(visible)
  const [clipWidth, setClipWidth] = useState(defaultWidth)

  const onResize = useCallback(({ inPixels }: PanelSize) => {
    if (animating.current || !enabled) return
    if (inPixels === 0 && visible) onCollapse?.()
    else if (visible && inPixels >= minimumWidth) rememberedWidth.current = inPixels
  }, [visible, minimumWidth, enabled, onCollapse])

  const commit = useCallback((pixels: number) => {
    if (pixels < minimumWidth) return
    rememberedWidth.current = pixels
    setClipWidth(pixels)
    onCommit?.(pixels)
  }, [minimumWidth, onCommit])

  useLayoutEffect(() => {
    const toggled = previousVisible.current !== visible
    previousVisible.current = visible
    if (!enabled) {
      animating.current = false
      setSettled(visible)
      return
    }
    if (!toggled) {
      setSettled(visible)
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

    setClipWidth(rememberedWidth.current)
    setSettled(false)
    animating.current = true
    let stop: (() => void) | undefined
    const frame = requestAnimationFrame(() => {
      const panel = panelRef.current
      if (!panel) { animating.current = false; setSettled(visible); return }
      const from = panel.getSize().inPixels
      const target = visible ? rememberedWidth.current : 0
      if (reducedMotion || Math.abs(from - target) <= 1) {
        panel.resize(target)
        animating.current = false
        setSettled(visible)
        return
      }
      const controls = animate(from, target, {
        duration: 0.26,
        ease: [0.22, 1, 0.36, 1],
        onUpdate: width => panel.resize(width),
        onComplete: () => {
          animating.current = false
          setSettled(visible)
        },
      })
      stop = () => {
        controls.stop()
        animating.current = false
      }
    })
    return () => {
      cancelAnimationFrame(frame)
      stop?.()
    }
  }, [visible, enabled, reducedMotion, minimumWidth, panelRef])

  return {
    panelRef,
    onResize,
    commit,
    clipWidth,
    settled,
    minSize: settled && visible ? `${minimumWidth}px` : 0,
  }
}
