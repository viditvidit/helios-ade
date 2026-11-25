import { invoke } from "@tauri-apps/api/core"
import { nativeViewOverlays } from "@/shared/nativeView"

export const htmlOutputBackdrop = "html-output-backdrop"
export type Bounds = { left: number; top: number; width: number; height: number }
type Layout = { frame: Bounds; visible: Bounds }
type Action = { kind: "open"; html: string; frame: Bounds } | ({ kind: "layout" } & Layout) | { kind: "hide" | "close" | "focus" }

let nativeQueue = Promise.resolve()

export function htmlOutputControl(id: string, action: Action) {
  const result = nativeQueue.then(() => invoke<void>("html_output_control", { id, action }))
  nativeQueue = result.catch(() => {})
  return result
}

function layoutFor(element: HTMLElement): Layout | undefined {
  if (document.hidden || !element.getClientRects().length) return
  const expanded = element.closest("[data-html-output-dialog]")
  if (Array.from(document.querySelectorAll(nativeViewOverlays)).some(overlay =>
    !expanded || !overlay.classList.contains(htmlOutputBackdrop))) return

  const rect = element.getBoundingClientRect()
  const frame = { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
  let left = Math.max(rect.left, 0), top = Math.max(rect.top, 0)
  let right = Math.min(rect.right, window.innerWidth), bottom = Math.min(rect.bottom, window.innerHeight)
  const footer = !expanded && element.closest("[data-conversation]")?.querySelector("[data-conversation-footer]")
  if (footer) bottom = Math.min(bottom, footer.getBoundingClientRect().top)
  for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(ancestor)
    if (overflowX === "visible" && overflowY === "visible") continue
    const area = ancestor.getBoundingClientRect()
    if (overflowX !== "visible") {
      left = Math.max(left, area.left + ancestor.clientLeft)
      right = Math.min(right, area.left + ancestor.clientLeft + ancestor.clientWidth)
    }
    if (overflowY !== "visible") {
      top = Math.max(top, area.top + ancestor.clientTop)
      bottom = Math.min(bottom, area.top + ancestor.clientTop + ancestor.clientHeight)
    }
  }
  const visible = { left, top, width: right - left, height: bottom - top }
  if (visible.width >= 1 && visible.height >= 1) return { frame, visible }
}

export function trackHtmlOutput(id: string, element: HTMLElement, onError: (error: unknown) => void) {
  let animation = 0
  let previous = ""
  let closed = false
  const schedule = () => {
    if (animation || closed) return
    animation = requestAnimationFrame(() => {
      animation = 0
      const layout = layoutFor(element)
      const position = JSON.stringify(layout ?? null)
      if (position === previous) return
      previous = position
      void htmlOutputControl(id, layout ? { kind: "layout", ...layout } : { kind: "hide" }).catch(error => {
        if (!closed) onError(error)
      })
    })
  }
  const resize = new ResizeObserver(schedule)
  resize.observe(element)
  const footer = element.closest("[data-conversation]")?.querySelector("[data-conversation-footer]")
  if (footer) resize.observe(footer)
  const overlays = new MutationObserver(schedule)
  overlays.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open", "data-state", "data-separator"] })
  window.addEventListener("resize", schedule)
  window.addEventListener("scroll", schedule, true)
  document.addEventListener("visibilitychange", schedule)
  document.addEventListener("animationend", schedule)
  schedule()
  return () => {
    closed = true
    cancelAnimationFrame(animation)
    resize.disconnect()
    overlays.disconnect()
    window.removeEventListener("resize", schedule)
    window.removeEventListener("scroll", schedule, true)
    document.removeEventListener("visibilitychange", schedule)
    document.removeEventListener("animationend", schedule)
    void htmlOutputControl(id, { kind: "hide" }).catch(() => {})
  }
}
