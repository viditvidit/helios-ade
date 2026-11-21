import { useLayoutEffect, useRef, useState } from "react"

export function useChatScroll(id: string, empty: boolean) {
  const scroller = useRef<HTMLDivElement>(null)
  const transcript = useRef<HTMLDivElement>(null)
  const following = useRef(true)
  const pending = useRef<number | undefined>(undefined)
  const [atLatest, setAtLatest] = useState(true)
  function latest() {
    following.current = true
    const scroll = scroller.current
    if (scroll) scroll.scrollTop = scroll.scrollHeight
    // Settle after React updates the overlay, without moving keyboard focus.
    if (pending.current !== undefined) cancelAnimationFrame(pending.current)
    pending.current = requestAnimationFrame(() => {
      if (following.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight
      pending.current = undefined
    })
    setAtLatest(true)
  }
  useLayoutEffect(() => {
    const scroll = scroller.current, content = transcript.current
    if (!scroll || !content) return
    following.current = true
    const follow = () => {
      if (following.current) scroll.scrollTop = scroll.scrollHeight
      setAtLatest(scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 24)
    }
    follow()
    const observer = new ResizeObserver(follow)
    observer.observe(content); observer.observe(scroll)
    return () => {
      observer.disconnect()
      if (pending.current !== undefined) cancelAnimationFrame(pending.current)
    }
  }, [id, empty])
  return { scroller, transcript, atLatest, latest, events: {
    onScroll: () => {
      const scroll = scroller.current
      if (!scroll) return
      const bottom = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 24
      if (bottom) following.current = true
      setAtLatest(bottom)
    },
    onWheel: (event: React.WheelEvent) => { if (event.deltaY < 0) following.current = false },
    onTouchStart: () => { following.current = false },
    onPointerDown: () => { following.current = false },
    onKeyDown: (event: React.KeyboardEvent) => {
      if (["ArrowUp", "PageUp", "Home", "ArrowDown", "PageDown", "End", " "].includes(event.key)) following.current = false
    },
  } }
}
