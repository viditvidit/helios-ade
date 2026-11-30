import { ArrowUp02Icon, BubbleChatAddIcon, BubbleChatQuestionIcon } from "@hugeicons/core-free-icons"
import { createContext, useContext, useEffect, useRef, useState } from "react"
import type { KeyboardEvent, PointerEvent, ReactNode, SyntheticEvent } from "react"
import { createPortal } from "react-dom"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"

/** Adds text to the draft of the chat that owns the surrounding content. */
export const AddToChat = createContext<((text: string, separator?: string) => void) | undefined>(undefined)

const quoteLimit = 6000
// The composer shows this token as a pill and the prompt carries the quoted text.
const quoteToken = (text: string) => `@quote:${JSON.stringify(text)}`

type Pick = { text: string; range: Range }

/**
 * Lets people drag-select text in a reply or plan and send it to the composer as a quote,
 * either alone or with a question of its own. Each addition joins the draft, so several selections can share one question.
 */
export function SelectableText({ children, className }: { children: ReactNode; className?: string }) {
  const add = useContext(AddToChat)
  const root = useRef<HTMLDivElement>(null)
  const [pick, setPick] = useState<Pick>()
  if (!add) return <div className={className}>{children}</div>

  function read() {
    const selection = window.getSelection()
    const container = root.current
    let range = selection && !selection.isCollapsed && selection.rangeCount ? selection.getRangeAt(0) : undefined
    if (!range || !container || !range.intersectsNode(container) || !container.contains(range.startContainer) && !container.contains(range.endContainer)) return setPick(undefined)
    // A triple click ends at the start of the next block, which can sit outside this text. Keep the selection to what belongs here.
    const bounds = document.createRange()
    bounds.selectNodeContents(container)
    if (range.compareBoundaryPoints(Range.START_TO_START, bounds) < 0 || range.compareBoundaryPoints(Range.END_TO_END, bounds) > 0) {
      range = range.cloneRange()
      if (range.compareBoundaryPoints(Range.START_TO_START, bounds) < 0) range.setStart(bounds.startContainer, bounds.startOffset)
      if (range.compareBoundaryPoints(Range.END_TO_END, bounds) > 0) range.setEnd(bounds.endContainer, bounds.endOffset)
      selection!.removeAllRanges()
      selection!.addRange(range)
    }
    const text = selection!.toString().trim()
    setPick(text ? { text: text.length > quoteLimit ? `${text.slice(0, quoteLimit)}…` : text, range: range.cloneRange() } : undefined)
  }

  // The actions render in a portal, but React still bubbles their events here.
  const fromActions = (event: SyntheticEvent) => event.target instanceof Element && Boolean(event.target.closest("[data-selection-actions]"))

  // A drag can end outside the text, so wait for the pointer release anywhere before reading the selection.
  function begin(event: PointerEvent) {
    if (fromActions(event)) return
    document.addEventListener("pointerup", () => window.setTimeout(read, 0), { once: true })
  }

  return <div ref={root} className={className} onPointerDown={begin} onKeyUp={event => { if (!fromActions(event) && (event.shiftKey || event.key.startsWith("Arrow"))) read() }}>
    {children}
    {pick && <SelectionActions pick={pick} close={() => setPick(undefined)} add={(question) => {
      add(`${quoteToken(pick.text)} ${question ?? ""}`, "\n")
      window.getSelection()?.removeAllRanges()
      setPick(undefined)
    }} />}
  </div>
}

function SelectionActions({ pick, add, close }: { pick: Pick; add: (question?: string) => void; close: () => void }) {
  const [asking, setAsking] = useState(false)
  const [question, setQuestion] = useState("")
  const [anchor, setAnchor] = useState<DOMRect>()
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const place = () => setAnchor(pick.range.getBoundingClientRect())
    place()
    // Streaming can move the text under the selection.
    document.addEventListener("scroll", place, true)
    window.addEventListener("resize", place)
    return () => { document.removeEventListener("scroll", place, true); window.removeEventListener("resize", place) }
  }, [pick])

  // Typing a question moves focus out of the text, which is expected; otherwise a new selection or click dismisses the actions.
  useEffect(() => {
    if (asking) { input.current?.focus(); return }
    const dismiss = () => { const selection = window.getSelection(); if (!selection || selection.isCollapsed) close() }
    document.addEventListener("selectionchange", dismiss)
    return () => document.removeEventListener("selectionchange", dismiss)
  }, [asking, close])

  if (!anchor || (!anchor.width && !anchor.height)) return null
  const width = asking ? 320 : 220
  const left = Math.max(8, Math.min(window.innerWidth - width - 8, anchor.left + anchor.width / 2 - width / 2))
  const above = anchor.top > 56
  const top = above ? anchor.top - 8 : anchor.bottom + 8

  function key(event: KeyboardEvent) {
    if (event.key === "Escape") { event.preventDefault(); close() }
  }

  return createPortal(
    <div role="toolbar" aria-label="Selection actions" data-selection-actions onKeyDown={key}
      // Keep the text selected while a button is pressed.
      onPointerDown={event => { if (!(event.target instanceof HTMLInputElement)) event.preventDefault() }}
      className="fixed z-[80] flex items-center gap-1 rounded-xl border border-border/30 bg-popover p-1 text-popover-foreground shadow-[0_8px_24px_rgb(0_0_0/.12)] motion-safe:animate-in motion-safe:fade-in-0"
      style={{ left, top, width: asking ? width : undefined, transform: above ? "translateY(-100%)" : undefined }}>
      {asking ? <form className="flex min-w-0 flex-1 items-center gap-1" onSubmit={event => { event.preventDefault(); add(question.trim() || undefined) }}>
        <input ref={input} value={question} onChange={event => setQuestion(event.target.value)} aria-label="Question about the selection" placeholder="Ask about this selection…"
          className="h-7 min-w-0 flex-1 bg-transparent px-2 text-[13px] outline-none placeholder:text-muted-foreground" />
        <Button type="submit" size="icon-xs" aria-label="Add selection with question" title="Add with question"><Icon icon={ArrowUp02Icon} /></Button>
      </form> : <>
        <Button type="button" size="xs" variant="ghost" onClick={() => add()}><Icon icon={BubbleChatAddIcon} />Add to chat</Button>
        <Button type="button" size="xs" variant="ghost" onClick={() => setAsking(true)}><Icon icon={BubbleChatQuestionIcon} />Ask</Button>
      </>}
    </div>, document.body)
}
