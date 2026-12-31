import type { SimulatorGesture, SimulatorInputAction, SimulatorPlatform, SimulatorScreen } from "@/shared/simulator"

type Point = { x: number; y: number }
type Rotation = SimulatorScreen["rotation"]

function clamp(value: number, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value))
}

// Rotate points about the center of the screen and wheel deltas about the origin.
function toFrame(x: number, y: number, rotation: Rotation, extent: 0 | 1): Point {
  switch (rotation) {
    case 90: return { x: y, y: extent - x }
    case -90: return { x: extent - y, y: x }
    case 180: return { x: extent - x, y: extent - y }
    default: return { x, y }
  }
}

export function simulatorGestures(
  element: HTMLDivElement,
  platform: SimulatorPlatform,
  rotation: Rotation,
  live: boolean,
  send: (action: SimulatorGesture | SimulatorInputAction) => Promise<void>,
) {
  let drag: { id: number; point: Point; start: PointerEvent; moving?: boolean } | undefined
  let scroll: Point | undefined
  let scrollEnd: number | undefined
  let frame: number | undefined
  let wheel: { point: Point; dx: number; dy: number } | undefined
  let sendingSwipe = false

  function point(event: MouseEvent, rect = element.getBoundingClientRect()) {
    return toFrame(clamp((event.clientX - rect.left) / rect.width), clamp((event.clientY - rect.top) / rect.height), rotation, 1)
  }

  function endScroll() {
    window.clearTimeout(scrollEnd)
    if (scroll) void send({ kind: "touch", phase: "end", ...scroll })
    scroll = undefined
  }

  function stop() {
    if (frame !== undefined) cancelAnimationFrame(frame)
    frame = undefined
    wheel = undefined
    endScroll()
    if (live && drag) void send({ kind: "touch", phase: "end", ...drag.point })
    drag = undefined
  }

  function flushWheel() {
    frame = undefined
    if (!wheel || sendingSwipe) return
    const { point, dx, dy } = wheel
    wheel = undefined
    if (!dx && !dy) return
    if (platform === "ios") {
      const delta = toFrame(clamp(dx, -1), clamp(dy, -1), rotation, 0)
      void send({ kind: "scroll", ...point, dx: delta.x, dy: delta.y })
      return
    }

    // Android takes touches. Keep a finger down across the entire trackpad gesture.
    const start = scroll ?? point
    const end = { x: clamp(start.x - dx), y: clamp(start.y - dy) }
    if (!live) {
      // Coalesce while ADB is busy so a slow computer never queues a tail of swipes.
      sendingSwipe = true
      void send({ kind: "swipe", ...start, endX: end.x, endY: end.y, durationMs: 80 }).finally(() => {
        sendingSwipe = false
        if (wheel && frame === undefined) frame = requestAnimationFrame(flushWheel)
      })
      return
    }
    if (!scroll) void send({ kind: "touch", phase: "begin", ...start })
    void send({ kind: "touch", phase: "move", ...end })
    scroll = end
    window.clearTimeout(scrollEnd)
    if (end.x === 0 || end.x === 1 || end.y === 0 || end.y === 1) endScroll()
    else scrollEnd = window.setTimeout(endScroll, 90)
  }

  const controller = new AbortController()
  const { signal } = controller
  element.addEventListener("wheel", event => {
    if (event.ctrlKey || event.metaKey || drag || (!event.deltaX && !event.deltaY)) return
    const rect = element.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    event.preventDefault()
    event.stopPropagation()
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1
    const page = event.deltaMode === WheelEvent.DOM_DELTA_PAGE
    wheel = {
      point: point(event, rect),
      dx: (wheel?.dx ?? 0) + event.deltaX * (page ? 1 : unit / rect.width),
      dy: (wheel?.dy ?? 0) + event.deltaY * (page ? 1 : unit / rect.height),
    }
    if (sendingSwipe || frame !== undefined) return
    // Send the first wheel delta immediately. Combine any more that arrive before paint.
    if (live) flushWheel()
    frame = requestAnimationFrame(flushWheel)
  }, { passive: false, signal })

  element.addEventListener("pointerdown", event => {
    if (event.button !== 0 || drag) return
    stop()
    element.setPointerCapture(event.pointerId)
    element.focus({ preventScroll: true })
    drag = { id: event.pointerId, point: point(event), start: event }
    if (live) void send({ kind: "touch", phase: "begin", ...drag.point })
  }, { signal })
  element.addEventListener("pointermove", event => {
    if (!live || drag?.id !== event.pointerId) return
    if (!drag.moving && Math.hypot(event.clientX - drag.start.clientX, event.clientY - drag.start.clientY) < 3) return
    drag.moving = true
    drag.point = point(event)
    void send({ kind: "touch", phase: "move", ...drag.point })
  }, { signal })
  element.addEventListener("pointerup", event => {
    if (drag?.id !== event.pointerId) return
    const { point: origin, start, moving } = drag
    drag = undefined
    const distance = Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY)
    const end = !moving && distance < 3 ? origin : point(event)
    if (live) void send({ kind: "touch", phase: "end", ...end })
    else if (distance > 10) {
      void send({ kind: "swipe", ...origin, endX: end.x, endY: end.y, durationMs: event.timeStamp - start.timeStamp })
    } else void send({ kind: "tap", ...end })
  }, { signal })
  const cancel = (event: PointerEvent) => { if (drag?.id === event.pointerId) stop() }
  element.addEventListener("pointercancel", cancel, { signal })
  element.addEventListener("lostpointercapture", cancel, { signal })
  element.addEventListener("blur", stop, { signal })
  window.addEventListener("blur", stop, { signal })
  return () => {
    controller.abort()
    stop()
  }
}
