import { useCallback, useLayoutEffect, useRef, useState } from "react"

// Preserves non-bottom scroll positions in memory when navigating away and back between chats.
const savedScrollPositions = new Map<string, { scrollTop: number; following: boolean }>()

export function useChatScroll(id: string, empty: boolean, reply?: string, expanded = false, historyLoading = false) {
  const scroller = useRef<HTMLDivElement>(null)
  const transcript = useRef<HTMLDivElement>(null)
  const footer = useRef<HTMLDivElement>(null)
  const container = useRef<HTMLDivElement>(null)
  const following = useRef(true)
  const lastTop = useRef(0)
  const lastScrollHeight = useRef(0)
  const restoreTop = useRef<number | undefined>(undefined)
  const pauseAutoFollow = useCallback(() => {
    restoreTop.current = undefined
    following.current = false
  }, [])
  const pending = useRef<number | undefined>(undefined)
  const scrollFrame = useRef<number | undefined>(undefined)
  const [atLatest, setAtLatest] = useState(true)
  const [unread, setUnread] = useState(false)
  const observed = useRef({ id, reply })
  const syncTopFade = (top: boolean) => {
    const node = container.current
    if (!node) return
    if (top) delete node.dataset.fadeTop
    else if (!node.hasAttribute("data-fade-top")) node.dataset.fadeTop = ""
  }
  const latest = useCallback(() => {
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
  }, [])
  useLayoutEffect(() => {
    const scroll = scroller.current, content = transcript.current, dock = footer.current
    if (!scroll || !content || (!expanded && !dock)) return
    const saved = savedScrollPositions.get(id)
    following.current = saved ? saved.following : true
    setUnread(false)
    restoreTop.current = saved && !saved.following ? saved.scrollTop : undefined
    let lastFooterHeight: number | undefined
    const applyFooterHeight = (height: number) => {
      const px = `${height}px`
      if (height !== lastFooterHeight) {
        lastFooterHeight = height
        scroll.style.setProperty("--conversation-footer-height", px)
        content.style.setProperty("--conversation-footer-height", px)
      }
      const outline = container.current?.querySelector<HTMLElement>("[data-message-outline]")
      if (outline && outline.style.getPropertyValue("--conversation-footer-height") !== px) {
        outline.style.setProperty("--conversation-footer-height", px)
      }
    }
    const measure = (entries?: ResizeObserverEntry[]) => {
      if (dock && !expanded) {
        const dockEntry = entries?.find(entry => entry.target === dock)
        if (!entries || dockEntry) {
          applyFooterHeight(Math.round(dockEntry?.borderBoxSize?.[0]?.blockSize ?? dock.offsetHeight))
        } else if (lastFooterHeight !== undefined) {
          applyFooterHeight(lastFooterHeight)
        }
      }
      const height = scroll.scrollHeight
      const client = scroll.clientHeight
      let top = scroll.scrollTop
      const pendingTop = restoreTop.current
      if (pendingTop !== undefined && (!historyLoading || height - client >= pendingTop)) {
        restoreTop.current = undefined
        top = Math.min(pendingTop, Math.max(0, height - client))
        scroll.scrollTop = top
      } else if (following.current && height - top - client > 0.5) {
        scroll.scrollTop = height
        top = Math.max(0, height - client)
      }
      lastTop.current = top
      lastScrollHeight.current = height
      const bottom = height - top - client < 24
      setAtLatest(current => current === bottom ? current : bottom)
      if (bottom) setUnread(false)
      syncTopFade(top <= 1)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(content); observer.observe(scroll)
    if (dock && !expanded) observer.observe(dock)
    return () => {
      savedScrollPositions.set(id, { scrollTop: restoreTop.current ?? scroll.scrollTop, following: following.current })
      observer.disconnect()
      if (pending.current !== undefined) cancelAnimationFrame(pending.current)
      if (scrollFrame.current !== undefined) cancelAnimationFrame(scrollFrame.current)
      scrollFrame.current = undefined
    }
  }, [id, empty, expanded, historyLoading])
  useLayoutEffect(() => {
    const previous = observed.current
    observed.current = { id, reply }
    const scroll = scroller.current
    if (previous.id === id && reply && reply !== previous.reply && !following.current && scroll &&
      scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight >= 24) setUnread(true)
  }, [id, reply])
  return { scroller, transcript, footer, container, atLatest, unread, latest, pauseAutoFollow, events: {
    onScroll: (scroll: HTMLDivElement, _top: number) => {
      if (restoreTop.current !== undefined) return
      if (scrollFrame.current !== undefined) return
      scrollFrame.current = requestAnimationFrame(() => {
        scrollFrame.current = undefined
        if (!scroll.isConnected || restoreTop.current !== undefined) return
        const currentTop = scroll.scrollTop
        const height = scroll.scrollHeight
        const gap = height - currentTop - scroll.clientHeight
        const bottom = gap < 24
        const up = currentTop < lastTop.current - 0.5 && height >= lastScrollHeight.current - 0.5
        const down = currentTop > lastTop.current + 0.5
        lastTop.current = currentTop
        lastScrollHeight.current = height
        if (up) following.current = false
        // A nudge up and back within one frame shows no movement, so resting at the very bottom also resumes following.
        else if (bottom && down || gap < 1) {
          following.current = true
          setUnread(false)
        }
        setAtLatest(current => current === bottom ? current : bottom)
        syncTopFade(currentTop <= 1)
      })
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
