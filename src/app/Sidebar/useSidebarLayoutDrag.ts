import { animate, useMotionValue, useReducedMotion } from "motion/react"
import { useEffect, useRef, useState, type PointerEvent } from "react"
import {
  acceptsElement, isFixedElement, moveElement, moveRow, sameSidebarRowLayout, sidebarRows,
  type SidebarElement, type SidebarRow, type SidebarRowLayout, type SidebarSlot,
} from "@/shared/sidebarLayout"

export type SidebarDragItem = { element: SidebarElement; row?: undefined } | { row: SidebarRow; element?: undefined }

export const isSidebarRow = (slot: string | undefined): slot is SidebarRow => sidebarRows.includes(slot as SidebarRow)

export function acceptsItem(slot: SidebarSlot, item: SidebarDragItem) {
  return item.element ? acceptsElement(slot, item.element) : isSidebarRow(slot)
}

/** Finds the position under the pointer among the slot's other elements, on the nearest line when they wrap. */
function dropIndex(zone: Element, others: SidebarElement[], x: number, y: number) {
  const boxes = others.flatMap((element, index) => {
    const rect = zone.querySelector(`[data-sidebar-element="${element}"]`)?.getBoundingClientRect()
    return rect ? [{ index, middle: rect.left + rect.width / 2, line: rect.top + rect.height / 2 }] : []
  })
  if (!boxes.length) return others.length
  const nearest = boxes.reduce((best, box) => Math.abs(box.line - y) < Math.abs(best.line - y) ? box : best)
  const line = boxes.filter(box => Math.abs(box.line - nearest.line) < 8)
  const rtl = getComputedStyle(zone).direction === "rtl"
  const next = line.find(box => rtl ? x > box.middle : x < box.middle)
  return next?.index ?? line[line.length - 1].index + 1
}

/**
 * Drags elements and rows marked with `data-sidebar-element` and `data-sidebar-slot` inside the editor that owns the handler.
 * The layout reorders live in `drag.layout` and is committed on release.
 */
export function useSidebarLayoutDrag(layout: SidebarRowLayout, commit: (layout: SidebarRowLayout, item: SidebarDragItem) => void) {
  const cleanup = useRef<() => void>(undefined)
  const [drag, setDrag] = useState<{ item: SidebarDragItem; layout: SidebarRowLayout }>()
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const reduceMotion = useReducedMotion()

  useEffect(() => () => cleanup.current?.(), [])

  function startDrag(event: PointerEvent<HTMLElement>) {
    if (event.button !== 0 || !event.isPrimary || cleanup.current) return
    const editor = event.currentTarget
    const target = event.target as Element
    const element = target.closest<HTMLElement>("[data-sidebar-element]")?.dataset.sidebarElement as SidebarElement | undefined
    const row = target.closest<HTMLElement>("[data-sidebar-slot]")?.dataset.sidebarSlot
    const item: SidebarDragItem | undefined = element ? { element } : isSidebarRow(row) ? { row } : undefined
    if (!item || item.element && isFixedElement(item.element)) return
    const { pointerId, clientX: startX, clientY: startY } = event
    let surface = target.closest("[data-sidebar-surface]")
    let next = layout
    let place = ""
    let started = false
    let cancelled = false
    const listeners = new AbortController()
    const options = { capture: true, signal: listeners.signal }

    function finish() {
      listeners.abort()
      cleanup.current = undefined
    }

    function show(at: string, moved: SidebarRowLayout) {
      if (at === place) return
      place = at
      next = moved
      setDrag({ item: item!, layout: moved })
    }

    function move(event: globalThis.PointerEvent) {
      if (event.pointerId !== pointerId || cancelled) return
      const { clientX, clientY } = event
      if (!started) {
        if (Math.hypot(clientX - startX, clientY - startY) < 4) return
        started = true
        show("start", layout)
      }
      event.preventDefault()
      x.jump(clientX)
      y.jump(clientY)
      const hit = document.elementFromPoint(clientX, clientY)
      if (!hit || !editor.contains(hit)) return show("start", layout)
      const zone = hit.closest<HTMLElement>("[data-sidebar-slot]")
      const slot = zone?.dataset.sidebarSlot as SidebarSlot | undefined
      // Gaps and slots that refuse the item keep its last position.
      if (!zone || !slot || !acceptsItem(slot, item!)) return
      surface = zone.closest("[data-sidebar-surface]")
      if (item!.element) {
        const index = dropIndex(zone, layout[slot].filter(other => other !== item!.element), clientX, clientY)
        show(`${slot}:${index}`, moveElement(layout, item!.element, slot, index))
      } else if (isSidebarRow(slot)) show(slot, moveRow(layout, item!.row, slot))
    }

    function end(event: globalThis.PointerEvent) {
      if (event.pointerId !== pointerId) return
      finish()
      if (!started) return
      // The click that follows a drag would toggle whatever is under the pointer.
      const suppressClick = (click: MouseEvent) => { click.preventDefault(); click.stopPropagation() }
      window.addEventListener("click", suppressClick, { capture: true, once: true })
      window.setTimeout(() => window.removeEventListener("click", suppressClick, true), 0)
      if (cancelled) return
      const landing = surface?.querySelector(item!.element ? `[data-sidebar-element="${item!.element}"]` : `[data-sidebar-slot="${isSidebarRow(place) ? place : item!.row}"]`)
      if (landing && !reduceMotion) {
        const rect = landing.getBoundingClientRect()
        animate(x, rect.left + rect.width / 2, { duration: 0.16, ease: "easeOut" })
        animate(y, rect.top + rect.height / 2, { duration: 0.16, ease: "easeOut" })
      }
      setDrag(undefined)
      if (!sameSidebarRowLayout(next, layout)) commit(next, item!)
    }

    function cancel() {
      finish()
      setDrag(undefined)
    }

    cleanup.current = cancel
    window.addEventListener("pointermove", move, options)
    window.addEventListener("pointerup", end, options)
    window.addEventListener("pointercancel", event => { if (event.pointerId === pointerId) cancel() }, options)
    window.addEventListener("blur", cancel, options)
    window.addEventListener("keydown", event => {
      if (!started || cancelled || event.key !== "Escape") return
      event.preventDefault()
      event.stopPropagation()
      // Listening continues until release so Escape cannot turn the drag into a click.
      cancelled = true
      setDrag(undefined)
    }, options)
  }

  return { drag, startDrag, x, y }
}
