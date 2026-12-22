import { useCallback, useLayoutEffect, useRef, useState } from "react"

// Preserves non-bottom scroll positions in memory when navigating away and back between chats.
const savedScrollPositions = new Map<string, { scrollTop: number; following: boolean }>()

export function useChatScroll(id: string, empty: boolean, reply?: string, expanded = false, historyLoading = false) {
  const scroller = useRef<HTMLDivElement>(null)
  const transcript = useRef<HTMLDivElement>(null)
  const footer = useRef<HTMLDivElement>(null)
  const following = useRef(true)
  const lastTop = useRef(0)
  const lastScrollHeight = useRef(0)
  const restoreTop = useRef<number | undefined>(undefined)
  const pauseAutoFollow = useCallback(() => {
    restoreTop.current = undefined
    following.current = false
  }, [])
  const pending = useRef<number | undefined>(undefined)
  const [atLatest, setAtLatest] = useState(true)
  const [atTop, setAtTop] = useState(true)
  const [unread, setUnread] = useState(false)
  const observed = useRef({ id, reply })
  function latest() {
    restoreTop.current = undefined
    following.current = true
    const scroll = scroller.current
    if (scroll) {
      scroll.scrollTop = scroll.scrollHeight
      lastTop.current = scroll.scrollTop
      lastScrollHeight.current = scroll.scrollHeight
    }
    // Settle after React updates the overlay, without moving keyboard focus.
    if (pending.current !== undefined) cancelAnimationFrame(pending.current)
    pending.current = requestAnimationFrame(() => {
      const node = scroller.current
      if (following.current && node) {
        node.scrollTop = node.scrollHeight
        lastTop.current = node.scrollTop
        lastScrollHeight.current = node.scrollHeight
      }
      pending.current = undefined
    })
    setAtLatest(true)
    setUnread(false)
  }
  useLayoutEffect(() => {
    const scroll = scroller.current, content = transcript.current, dock = footer.current
    const thread = dock?.parentElement
    if (!scroll || !content || (!expanded && (!dock || !thread))) return
    const saved = savedScrollPositions.get(id)
    following.current = saved ? saved.following : true
    setUnread(false)
    restoreTop.current = saved && !saved.following ? saved.scrollTop : undefined
    let lastFooterHeight: number | undefined
    const follow = () => {
      if (following.current && scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight > 0.5) {
        scroll.scrollTop = scroll.scrollHeight
      }
      lastTop.current = scroll.scrollTop
      lastScrollHeight.current = scroll.scrollHeight
      const bottom = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 24
      setAtLatest(current => current === bottom ? current : bottom)
      if (bottom) setUnread(false)
      const top = scroll.scrollTop <= 1
      setAtTop(current => current === top ? current : top)
    }
    const measure = () => {
      if (dock && thread && !expanded) {
        const height = dock.offsetHeight
        if (height !== lastFooterHeight) {
          lastFooterHeight = height
          thread.style.setProperty("--conversation-footer-height", `${height}px`)
        }
      }
      const top = restoreTop.current
      if (top !== undefined && (!historyLoading || scroll.scrollHeight - scroll.clientHeight >= top)) {
        restoreTop.current = undefined
        scroll.scrollTop = top
      }
      follow()
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(content); observer.observe(scroll)
    if (dock && !expanded) observer.observe(dock)
    return () => {
      savedScrollPositions.set(id, { scrollTop: restoreTop.current ?? scroll.scrollTop, following: following.current })
      observer.disconnect()
      if (pending.current !== undefined) cancelAnimationFrame(pending.current)
    }
  }, [id, empty, expanded, historyLoading])
  useLayoutEffect(() => {
    const previous = observed.current
    observed.current = { id, reply }
    const scroll = scroller.current
    if (previous.id === id && reply && reply !== previous.reply && !following.current && scroll &&
      scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight >= 24) setUnread(true)
  }, [id, reply])
  return { scroller, transcript, footer, atLatest, atTop, unread, latest, pauseAutoFollow, events: {
    onScroll: (scroll: HTMLDivElement, top: number) => {
      if (restoreTop.current !== undefined) return
      const bottom = scroll.scrollHeight - top - scroll.clientHeight < 24
      const scrolledUp = top < lastTop.current - 0.5 && scroll.scrollHeight >= lastScrollHeight.current - 0.5
      const scrolledDown = top > lastTop.current + 0.5
      lastTop.current = top
      lastScrollHeight.current = scroll.scrollHeight
      if (scrolledUp) following.current = false
      else if (bottom && scrolledDown) {
        following.current = true
        if (unread) setUnread(false)
      }
      if (atLatest !== bottom) setAtLatest(bottom)
      if (atTop !== (top <= 1)) setAtTop(top <= 1)
    },
    onWheel: (event: React.WheelEvent) => {
      if (event.deltaY < 0 || (restoreTop.current !== undefined && event.deltaY > 0)) pauseAutoFollow()
    },
    // Only real scroll gestures stop the follow. Clicks on transcript controls, and keys pressed on them, must not.
    onTouchMove: pauseAutoFollow,
    onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
      const scroll = event.currentTarget
      if (event.target === scroll && event.clientX > scroll.getBoundingClientRect().left + scroll.clientWidth) pauseAutoFollow()
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.target === event.currentTarget && ["ArrowUp", "PageUp", "Home", "ArrowDown", "PageDown", "End", " "].includes(event.key)) pauseAutoFollow()
    },
  } }
}
