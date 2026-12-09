import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring } from "motion/react"
import { useEffect, useRef, useState, type PointerEvent } from "react"
import { createPortal } from "react-dom"
import { AgentIcon } from "@/components/AgentIcon"
import { summaryOf, type Project, type Session } from "@/features/Sessions"
import { CHAT_PANE_MIN, SPLIT_WORKBENCH_BREAKPOINT, type SplitSide } from "./useSplitView"

type DropZone = SplitSide | "center"
type Preview = { zone: DropZone; bounds: DOMRect }
const revealCurve = [0.23, 1, 0.32, 1] as const

export type StartChatDrag = (event: PointerEvent<HTMLButtonElement>, chat: Session, project: Project, onDrag: () => void) => void

function dropPreview(x: number, y: number): Preview | undefined {
  const area = document.querySelector("[data-split-area]")?.getBoundingClientRect()
  const workbench = document.querySelector('[data-panel][id="context"]')?.getBoundingClientRect()
  if (!area || y < area.top || y >= area.bottom) return
  const right = workbench && workbench.left > area.left ? workbench.left : area.right
  if (x < area.left || x >= right) return
  const width = right - area.left
  const edge = Math.max(width * 0.3, 120)
  const zone = x < area.left + edge ? "left" : x > right - edge ? "right" : "center"
  const alreadySplit = document.querySelector('[data-chat-pane="secondary"]')
  const availableWidth = zone === "center" || alreadySplit ? width :
    area.width < SPLIT_WORKBENCH_BREAKPOINT ? area.width : Math.max(width, CHAT_PANE_MIN * 2 + 1)
  if (zone !== "center" && availableWidth < CHAT_PANE_MIN * 2 + 1) return { zone, bounds: new DOMRect() }
  return { zone, bounds: new DOMRect(area.left, area.top, availableWidth, area.height) }
}

export function useSplitChatDrag(drop: (chat: Session, project: Project, zone: DropZone) => Promise<void>) {
  const cleanup = useRef<() => void>(undefined)
  const [dragged, setDragged] = useState<Session>()
  const [preview, setPreview] = useState<Preview>()
  const [dropping, setDropping] = useState(false)
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const springX = useSpring(x, { stiffness: 600, damping: 40 })
  const springY = useSpring(y, { stiffness: 600, damping: 40 })
  const reduceMotion = useReducedMotion()

  useEffect(() => () => cleanup.current?.(), [])

  const startDrag: StartChatDrag = (event, chat, project, onDrag) => {
    if (event.button !== 0 || !event.isPrimary || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || cleanup.current || dropping) return
    const button = event.currentTarget
    const { pointerId, clientX: startX, clientY: startY } = event
    let started = false
    let timer: number | undefined
    let candidate: DropZone | undefined
    let active: Preview | undefined
    let next: Preview | undefined
    const listeners = new AbortController()
    const options = { capture: true, signal: listeners.signal }

    function finish() {
      listeners.abort()
      window.clearTimeout(timer)
      if (button.hasPointerCapture(pointerId)) button.releasePointerCapture(pointerId)
      button.closest("[data-chat-row-id]")?.removeAttribute("data-chat-dragging")
      cleanup.current = undefined
    }

    function cancel() {
      if (started) {
        x.set(startX + 12)
        y.set(startY + 12)
        setDragged(undefined)
        setPreview(undefined)
      }
      finish()
    }

    function move(event: globalThis.PointerEvent) {
      if (event.pointerId !== pointerId) return
      if (!started) {
        if (Math.hypot(event.clientX - startX, event.clientY - startY) < 4) return
        if (!button.isConnected) return cancel()
        started = true
        button.setPointerCapture(pointerId)
        onDrag()
        button.closest("[data-chat-row-id]")?.setAttribute("data-chat-dragging", "")
        x.jump(event.clientX + 12)
        y.jump(event.clientY + 12)
        springX.jump(x.get())
        springY.jump(y.get())
        setDragged(chat)
      }
      event.preventDefault()
      x.set(event.clientX + 12)
      y.set(event.clientY + 12)
      next = dropPreview(event.clientX, event.clientY)
      if (candidate === next?.zone) return
      candidate = next?.zone
      window.clearTimeout(timer)
      if (active) {
        active = undefined
        setPreview(undefined)
      }
      if (next) timer = window.setTimeout(() => {
        active = next
        setPreview(active?.bounds.width ? active : undefined)
      }, 60)
    }

    function end(event: globalThis.PointerEvent) {
      if (event.pointerId !== pointerId) return
      if (!started) return finish()
      // A captured pointer still dispatches a click to the row after pointerup.
      const suppressClick = (click: MouseEvent) => {
        click.preventDefault()
        click.stopPropagation()
      }
      button.addEventListener("click", suppressClick, { capture: true, once: true })
      window.setTimeout(() => button.removeEventListener("click", suppressClick, true), 0)
      const zone = active?.zone
      if (!zone || zone !== dropPreview(event.clientX, event.clientY)?.zone) return cancel()
      finish()
      setDragged(undefined)
      setDropping(true)
      void drop(chat, project, zone).finally(() => requestAnimationFrame(() => {
        setPreview(undefined)
        setDropping(false)
      }))
    }

    cleanup.current = cancel
    window.addEventListener("pointermove", move, options)
    window.addEventListener("pointerup", end, options)
    window.addEventListener("pointercancel", event => { if (event.pointerId === pointerId) cancel() }, options)
    window.addEventListener("lostpointercapture", event => { if (event.pointerId === pointerId) cancel() }, options)
    window.addEventListener("blur", cancel, options)
    window.addEventListener("keydown", event => {
      if (!started || event.key !== "Escape") return
      event.preventDefault()
      event.stopPropagation()
      // Keep capture until pointerup so Escape cannot turn the drag into a row click.
      button.closest("[data-chat-row-id]")?.removeAttribute("data-chat-dragging")
      next = active = undefined
      candidate = undefined
      window.clearTimeout(timer)
      x.set(startX + 12)
      y.set(startY + 12)
      setDragged(undefined)
      setPreview(undefined)
      window.removeEventListener("pointermove", move, true)
    }, options)
  }

  const agent = dragged && (summaryOf(dragged).lastTurn?.providerKind ?? dragged.importInfo?.providerKind)
  const overlay = createPortal(<div aria-hidden className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
    <AnimatePresence>
      {preview && <motion.div key={preview.zone} className="absolute rounded-xl border border-border/30 bg-card/90 shadow-lg"
        style={{
          top: preview.bounds.top + 6,
          height: preview.bounds.height - 12,
          width: preview.bounds.width * (preview.zone === "center" ? 1 : 0.5) - 12,
          left: preview.bounds.left + 6 + (preview.zone === "right" ? preview.bounds.width / 2 : 0),
          transformOrigin: preview.zone === "center" ? "center" : preview.zone,
        }}
        initial={{ opacity: 0, scaleX: reduceMotion || preview.zone === "center" ? 1 : 0.92 }}
        animate={{ opacity: 1, scaleX: 1, transition: { duration: 0.18, ease: revealCurve } }}
        exit={{ opacity: 0, scaleX: reduceMotion || dropping || preview.zone === "center" ? 1 : 0.97,
          transition: { duration: dropping ? 0.15 : 0.12 } }}>
        {!dropping && <span className="absolute inset-0 grid place-content-center text-xs font-medium text-muted-foreground">
          {preview.zone === "center" ? "Open here" : preview.zone === "left" ? "Split left" : "Split right"}
        </span>}
      </motion.div>}
    </AnimatePresence>
    <AnimatePresence>
      {dragged && <motion.div key={dragged.id}
        className="absolute start-0 top-0 flex max-w-64 items-center gap-2 rounded-full border border-border/30 bg-card px-3 py-1.5 text-xs font-medium shadow-md"
        style={{ x: reduceMotion ? x : springX, y: reduceMotion ? y : springY }}
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: reduceMotion ? 0.12 : 0.22 } }}>
        {agent && <AgentIcon agent={agent} size={14} compact />}
        <span className="truncate">{dragged.title}</span>
      </motion.div>}
    </AnimatePresence>
  </div>, document.body)
  return { startDrag, overlay }
}
