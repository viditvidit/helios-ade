import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react"
import type { SettingsSection } from "@/features/Settings"

export type Destination = "home" | "scratchpads" | "apps" | "settings"

export type NavigationEntry =
  | { destination: "home"; projectId?: string; sessionId?: string; drafting?: boolean }
  | { destination: "scratchpads"; projectId?: string; scratchpadId?: string; draftId?: string }
  | { destination: "apps" }
  | { destination: "settings"; section: SettingsSection; projectId?: string }

const HISTORY_LIMIT = 50
const SWIPE_THRESHOLD = 90
const SWIPE_IDLE_MS = 180
const SWIPE_COOLDOWN_MS = 600

/** Swipe progress for the on-screen chevron: direction and 0–1 toward the commit threshold, or null when idle. */
export type SwipeProgress = { direction: -1 | 1; progress: number } | null
export const SWIPE_PROGRESS_EVENT = "helios-navigation-swipe"

let swipeShown = false
function reportSwipe(detail: SwipeProgress) {
  // Vertical scrolling resets constantly; only announce a change from a visible chevron.
  if (!detail && !swipeShown) return
  swipeShown = Boolean(detail)
  window.dispatchEvent(new CustomEvent<SwipeProgress>(SWIPE_PROGRESS_EVENT, { detail }))
}

export function sameNavigationEntry(a: NavigationEntry, b: NavigationEntry): boolean {
  if (a.destination !== b.destination) return false
  if (a.destination === "home" && b.destination === "home") {
    return a.projectId === b.projectId && a.sessionId === b.sessionId && Boolean(a.drafting) === Boolean(b.drafting)
  }
  if (a.destination === "scratchpads" && b.destination === "scratchpads") {
    return a.projectId === b.projectId && a.scratchpadId === b.scratchpadId && a.draftId === b.draftId
  }
  if (a.destination === "settings" && b.destination === "settings") {
    return a.section === b.section && a.projectId === b.projectId
  }
  return true
}

const SWIPE_IGNORED_SELECTORS = [
  ".react-flow",
  "[data-scratchpad-board]",
  '[data-slot="session-bottom-pane"]',
  ".xterm",
  ".cm-editor",
  ".cm-scroller",
  "textarea",
  "input",
  '[contenteditable="true"]',
  '[role="dialog"]',
  '[role="menu"]',
  '[role="listbox"]',
].join(", ")

function shouldIgnoreSwipeTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  if (target.closest(SWIPE_IGNORED_SELECTORS)) return true
  let node: Element | null = target
  while (node && node !== document.documentElement) {
    const style = getComputedStyle(node)
    if ((style.overflowX === "auto" || style.overflowX === "scroll") && node.scrollWidth > node.clientWidth + 1) {
      return true
    }
    node = node.parentElement
  }
  return false
}

/**
 * Tracks visited destinations and chats for Back/Forward navigation, and binds
 * two-finger horizontal trackpad swipes without hijacking scrollable regions,
 * editors, the scratchpad board, or terminals.
 */
export function useNavigationHistory(
  current: NavigationEntry,
  restore: (entry: NavigationEntry) => boolean,
  enabled = true,
) {
  const [stack, setStack] = useState<{ entries: NavigationEntry[]; index: number }>(() => ({
    entries: [current],
    index: 0,
  }))
  const restoring = useRef(false)
  const stackRef = useRef(stack)
  stackRef.current = stack

  useEffect(() => {
    if (restoring.current) {
      restoring.current = false
      return
    }
    setStack(previous => {
      const head = previous.entries[previous.index]
      if (head && sameNavigationEntry(head, current)) return previous
      const trimmed = previous.entries.slice(0, previous.index + 1)
      trimmed.push(current)
      const entries = trimmed.length > HISTORY_LIMIT ? trimmed.slice(trimmed.length - HISTORY_LIMIT) : trimmed
      return { entries, index: entries.length - 1 }
    })
  }, [current])

  const step = useCallback((direction: -1 | 1): boolean => {
    const { entries, index } = stackRef.current
    let nextIndex = index + direction
    while (nextIndex >= 0 && nextIndex < entries.length) {
      const target = entries[nextIndex]
      restoring.current = true
      if (restore(target)) {
        setStack(previous => ({ ...previous, index: nextIndex }))
        return true
      }
      restoring.current = false
      nextIndex += direction
    }
    return false
  }, [restore])

  const goBack = useCallback(() => step(-1), [step])
  const goForward = useCallback(() => step(1), [step])

  const canGoBack = stack.index > 0
  const canGoForward = stack.index < stack.entries.length - 1
  const previousEntry = stack.index > 0 ? stack.entries[stack.index - 1] : undefined

  const handleSwipe = useEffectEvent((direction: -1 | 1) => {
    if (!enabled) return
    if (direction === -1 && stackRef.current.index > 0) step(-1)
    else if (direction === 1 && stackRef.current.index < stackRef.current.entries.length - 1) step(1)
  })

  useEffect(() => {
    if (!enabled) return
    let accumulatedX = 0
    let lastEventAt = 0
    let lockedUntil = 0
    let idle: number | undefined

    function reset() {
      accumulatedX = 0
      reportSwipe(null)
    }

    function onWheel(event: WheelEvent) {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
      const now = performance.now()
      const gap = now - lastEventAt
      lastEventAt = now

      // Wait out trackpad momentum after a navigation until a quiet gap or cooldown expires.
      if (now < lockedUntil) {
        if (gap > 140) lockedUntil = 0
        else return
      }

      if (gap > SWIPE_IDLE_MS) accumulatedX = 0
      window.clearTimeout(idle)
      idle = window.setTimeout(reset, SWIPE_IDLE_MS)
      const absX = Math.abs(event.deltaX)
      const absY = Math.abs(event.deltaY)
      if (absX < 1 || absX <= absY * 1.5) {
        if (absY > absX) reset()
        return
      }
      if (shouldIgnoreSwipeTarget(event.target)) {
        reset()
        return
      }
      if (accumulatedX !== 0 && Math.sign(event.deltaX) !== Math.sign(accumulatedX)) {
        accumulatedX = 0
      }
      accumulatedX += event.deltaX
      const { index, entries } = stackRef.current
      const toward: -1 | 1 = accumulatedX < 0 ? -1 : 1
      if (toward === -1 ? index <= 0 : index >= entries.length - 1) {
        reset()
        return
      }
      reportSwipe({ direction: toward, progress: Math.min(1, Math.abs(accumulatedX) / SWIPE_THRESHOLD) })
      if (Math.abs(accumulatedX) >= SWIPE_THRESHOLD) {
        // Natural scrolling: swipe right yields negative deltaX (Back); swipe left yields positive deltaX (Forward).
        const direction: -1 | 1 = accumulatedX < 0 ? -1 : 1
        accumulatedX = 0
        lockedUntil = now + SWIPE_COOLDOWN_MS
        handleSwipe(direction)
        window.clearTimeout(idle)
        idle = window.setTimeout(reset, 220)
      }
    }

    window.addEventListener("wheel", onWheel, { passive: true })
    return () => {
      window.removeEventListener("wheel", onWheel)
      window.clearTimeout(idle)
      reportSwipe(null)
    }
  }, [enabled])

  return { canGoBack, canGoForward, previousEntry, goBack, goForward }
}
