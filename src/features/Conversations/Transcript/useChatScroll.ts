import { useLayoutEffect, useRef, useState } from "react"

let returnPosition: { id: string; top: number } | undefined

export function useChatScroll(id: string, empty: boolean, reply?: string) {
  const scroller = useRef<HTMLDivElement>(null)
  const transcript = useRef<HTMLDivElement>(null)
  const footer = useRef<HTMLDivElement>(null)
  const following = useRef(true)
  const pending = useRef<number | undefined>(undefined)
  const [atLatest, setAtLatest] = useState(true)
  const [atTop, setAtTop] = useState(true)
  const [unread, setUnread] = useState(false)
  const restoring = useRef<number | undefined>(undefined)
  const observed = useRef({ id, reply })
  function latest() {
    restoring.current = undefined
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
    setUnread(false)
  }
  useLayoutEffect(() => {
    const scroll = scroller.current, content = transcript.current, dock = footer.current
    const thread = dock?.parentElement
    if (!scroll || !content || !dock || !thread) return
    const saved = returnPosition?.id === id ? returnPosition : undefined
    following.current = !saved
    restoring.current = saved?.top
    if (saved) returnPosition = undefined
    setUnread(false)
    const follow = () => {
      if (restoring.current !== undefined) {
        scroll.scrollTop = restoring.current
        if (Math.abs(scroll.scrollTop - restoring.current) < 1) restoring.current = undefined
      } else if (following.current) scroll.scrollTop = scroll.scrollHeight
      const bottom = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 24
      setAtLatest(bottom)
      if (bottom) setUnread(false)
      setAtTop(scroll.scrollTop <= 1)
    }
    const measure = () => {
      thread.style.setProperty("--conversation-footer-height", `${dock.offsetHeight}px`)
      follow()
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(content); observer.observe(scroll)
    observer.observe(dock)
    return () => {
      observer.disconnect()
      if (pending.current !== undefined) cancelAnimationFrame(pending.current)
    }
  }, [id, empty])
  useLayoutEffect(() => {
    const previous = observed.current
    observed.current = { id, reply }
    const scroll = scroller.current
    if (previous.id === id && reply && reply !== previous.reply && !following.current && scroll &&
      scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight >= 24) setUnread(true)
  }, [id, reply])
  function stopFollowing() { restoring.current = undefined; following.current = false }
  function rememberPosition() {
    if (scroller.current) returnPosition = { id, top: scroller.current.scrollTop }
  }
  return { rememberPosition, scroller, transcript, footer, atLatest, atTop, unread, latest, events: {
    onScroll: () => {
      const scroll = scroller.current
      if (!scroll) return
      const bottom = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 24
      if (bottom && restoring.current === undefined) {
        following.current = true
        setUnread(false)
      }
      setAtLatest(bottom)
      setAtTop(scroll.scrollTop <= 1)
    },
    onWheel: (event: React.WheelEvent) => { if (event.deltaY < 0) stopFollowing() },
    onTouchStart: stopFollowing,
    onPointerDown: stopFollowing,
    onKeyDown: (event: React.KeyboardEvent) => {
      if (["ArrowUp", "PageUp", "Home", "ArrowDown", "PageDown", "End", " "].includes(event.key)) stopFollowing()
    },
  } }
}
