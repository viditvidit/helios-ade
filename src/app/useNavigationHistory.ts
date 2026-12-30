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

type TrackpadSwipe = {
  phase: "began" | "changed" | "ended" | "cancelled"
  x: number
  y: number
  deltaX: number
}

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
 * native macOS trackpad swipes without hijacking scrollable regions,
 * editors, the scratchpad board, or terminals.
 */
export function useNavigationHistory(
  current: NavigationEntry,
  restore: (entry: NavigationEntry) => boolean,
  swipesEnabled = true,
) {
  const [stack, setStack] = useState<{ entries: NavigationEntry[]; index: number }>(() => ({
    entries: [current],
    index: 0,
  }))
  const restoring = useRef<NavigationEntry | undefined>(undefined)
  const stackRef = useRef(stack)
  stackRef.current = stack

  useEffect(() => {
    const target = restoring.current
    restoring.current = undefined
    if (target && sameNavigationEntry(target, current)) return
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
      if (!sameNavigationEntry(target, current)) {
        restoring.current = target
        if (restore(target)) {
          setStack(previous => ({ ...previous, index: nextIndex }))
          return true
        }
        restoring.current = undefined
      }
      nextIndex += direction
    }
    return false
  }, [current, restore])

  const goBack = useCallback(() => step(-1), [step])
  const goForward = useCallback(() => step(1), [step])

  const canGoBack = stack.index > 0
  const canGoForward = stack.index < stack.entries.length - 1
  const previousEntry = stack.index > 0 ? stack.entries[stack.index - 1] : undefined

  const handleSwipe = useEffectEvent((direction: -1 | 1) => {
    if (!swipesEnabled) return
    if (direction === -1 && stackRef.current.index > 0) step(-1)
    else if (direction === 1 && stackRef.current.index < stackRef.current.entries.length - 1) step(1)
  })

  useEffect(() => {
    if (!swipesEnabled) return
    let tracking = false
    let accumulatedX = 0

    function reset() {
      tracking = false
      accumulatedX = 0
      reportSwipe(null)
    }

    // AppKit reports the actual gesture end. A held gesture may send no events while still active.
    function onSwipe(event: Event) {
      const { phase, x, y, deltaX } = (event as CustomEvent<TrackpadSwipe>).detail
      if (phase === "began") {
        reset()
        const target = document.elementFromPoint(x, y)
        tracking = Boolean(target && !shouldIgnoreSwipeTarget(target))
      }
      if (!tracking) return
      if (phase === "ended" || phase === "cancelled") {
        const direction = accumulatedX < 0 ? -1 : 1
        const ready = phase === "ended" && Math.abs(accumulatedX) >= SWIPE_THRESHOLD
        reset()
        if (ready) handleSwipe(direction)
        return
      }

      // Reversing before release walks the progress back down.
      const limit = SWIPE_THRESHOLD * 1.25
      accumulatedX = Math.max(-limit, Math.min(limit, accumulatedX + deltaX))
      const direction: -1 | 1 = accumulatedX < 0 ? -1 : 1
      const { index, entries } = stackRef.current
      const canGo = direction === -1 ? index > 0 : index < entries.length - 1
      reportSwipe(accumulatedX !== 0 && canGo
        ? { direction, progress: Math.min(1, Math.abs(accumulatedX) / SWIPE_THRESHOLD) }
        : null)
    }

    window.addEventListener("helios-trackpad-swipe", onSwipe)
    window.addEventListener("blur", reset)
    return () => {
      window.removeEventListener("helios-trackpad-swipe", onSwipe)
      window.removeEventListener("blur", reset)
      reportSwipe(null)
    }
  }, [swipesEnabled])

  return { canGoBack, canGoForward, previousEntry, goBack, goForward }
}
