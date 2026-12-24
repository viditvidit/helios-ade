import { ArrowUp02Icon, BubbleChatAddIcon, BubbleChatQuestionIcon } from "@hugeicons/core-free-icons"
import { cn } from "cn"
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react"
import type { ClipboardEvent, KeyboardEvent, PointerEvent, ReactNode, SyntheticEvent } from "react"
import { createPortal } from "react-dom"
import { CopyButton } from "@/components/CopyButton"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { ModelPicker } from "@/components/Models/ModelPicker"
import { usePreference } from "@/shared/PreferencesProvider"
import type { Model } from "@/shared/runner"
import { equationAt, withLatexSource } from "./equations"

/** Adds text to the draft of the chat that owns the surrounding content. */
export const AddToChat = createContext<((text: string) => void) | undefined>(undefined)

/** Where Ask opens its side chat: the models it can use, the chat's own model, and the side-chat creator. */
export const AskInSideChat = createContext<{ models: readonly Model[]; defaultModelId?: string; ask: (modelId: string | undefined, prompt: string) => void } | undefined>(undefined)

/** Opens the quote actions for a whole block of the surrounding reply or plan. */
const QuoteBlock = createContext<((text: string, anchor: HTMLElement) => void) | undefined>(undefined)

/** Quotes a block that is awkward or impossible to drag-select, such as a diagram. Renders nothing where the chat cannot take a quote. */
export function QuoteButton({ text, content }: { text: string; content: "code" | "diagram" | "preview" | "table" }) {
  const quote = useContext(QuoteBlock)
  if (!quote) return null
  const label = `Ask about this ${content}`
  return <IconButton label={label} title={label} size="icon-xs" data-quote-button aria-haspopup="true"
    className="cursor-pointer text-muted-foreground hover:bg-transparent hover:text-foreground focus-visible:bg-accent"
    onClick={event => quote(text, event.currentTarget)}><Icon icon={BubbleChatQuestionIcon} /></IconButton>
}

const quoteLimit = 6000
// The composer shows this token as a pill and the prompt carries the quoted text.
const quoteToken = (text: string) => `@quote:${JSON.stringify(text.length > quoteLimit ? `${text.slice(0, quoteLimit)}…` : text)}`

// The actions and their model list render in portals, but React still bubbles their events to the text; those must not reread the selection.
// Neither must a quote button, which opens the actions itself.
const fromActions = (event: SyntheticEvent) => event.target instanceof Element && Boolean(event.target.closest("[data-selection-actions],[data-quote-button],[data-radix-popper-content-wrapper]"))

/** Copies selected equations as LaTeX. Selections without one keep the browser's own copy. */
function copyLatex(event: ClipboardEvent) {
  const selection = window.getSelection()
  if (fromActions(event) || !selection?.rangeCount || selection.isCollapsed) return
  const content = withLatexSource(selection.getRangeAt(0))
  if (!content) return
  event.preventDefault()
  event.clipboardData.setData("text/plain", content.text)
  event.clipboardData.setData("text/html", content.html)
}

type ContextValue = NonNullable<React.ContextType<typeof AskInSideChat>>
// A text selection anchors to its range. A clicked equation or quote button anchors to its element, and an equation offers its LaTeX to copy.
type Pick = { text: string; anchor: Range | HTMLElement; latex?: string }

/**
 * Lets people drag-select text in a reply or plan and send it to the composer as a quote,
 * either alone or with a question of its own. Clicking an equation offers the same actions for its LaTeX. Each addition joins the draft, so several selections can share one question.
 */
export function SelectableText({ children, className }: { children: ReactNode; className?: string }) {
  const add = useContext(AddToChat)
  const asking = useContext(AskInSideChat)
  const root = useRef<HTMLDivElement>(null)
  const [pick, setPick] = useState<Pick>()
  const pendingPointer = useRef<() => void>(undefined)
  const close = useCallback(() => setPick(undefined), [])
  const quoteBlock = useCallback((text: string, anchor: HTMLElement) => setPick({ text, anchor }), [])

  useEffect(() => () => { pendingPointer.current?.() }, [])

  if (!add) return <div className={cn("select-text", className)} onCopy={copyLatex}>{children}</div>

  function read(equation?: HTMLElement) {
    const selection = window.getSelection()
    const container = root.current
    let range = selection && !selection.isCollapsed && selection.rangeCount ? selection.getRangeAt(0) : undefined
    if (!range || !container || !range.intersectsNode(container) || !container.contains(range.startContainer) && !container.contains(range.endContainer)) {
      const latex = equation?.dataset.latex
      return setPick(latex && container?.contains(equation!) ? { text: latex, anchor: equation!, latex: latex.slice(2, -2).trim() } : undefined)
    }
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
    const text = withLatexSource(range)?.text ?? selection!.toString().trim()
    setPick(text ? { text, anchor: range.cloneRange() } : undefined)
  }

  // A drag can end outside the text, so wait for the pointer release anywhere before reading the selection.
  function begin(event: PointerEvent) {
    if (fromActions(event)) return
    pendingPointer.current?.()
    let timer: number | undefined
    const cleanup = () => {
      document.removeEventListener("pointerup", onUp)
      document.removeEventListener("pointercancel", cleanup)
      if (timer !== undefined) window.clearTimeout(timer)
      if (pendingPointer.current === cleanup) pendingPointer.current = undefined
    }
    const pressed = event.button === 0 ? equationAt(event.target) : undefined
    const onUp = (up: globalThis.PointerEvent) => {
      const equation = pressed && equationAt(up.target) === pressed ? pressed : undefined
      document.removeEventListener("pointercancel", cleanup)
      timer = window.setTimeout(() => { timer = undefined; if (pendingPointer.current === cleanup) pendingPointer.current = undefined; read(equation) }, 0)
    }
    pendingPointer.current = cleanup
    document.addEventListener("pointerup", onUp, { once: true })
    document.addEventListener("pointercancel", cleanup, { once: true })
  }

  return <div ref={root} className={cn("select-text [&_[data-math]]:cursor-pointer [&_[data-math]]:rounded-sm [&_[data-math]:hover]:bg-muted/50", className)} onCopy={copyLatex} onPointerDown={begin} onKeyUp={event => { if (!fromActions(event) && (event.shiftKey || event.key.startsWith("Arrow"))) read() }}>
    <QuoteBlock.Provider value={quoteBlock}>{children}</QuoteBlock.Provider>
    {pick && <SelectionActions pick={pick} close={close} ask={asking} add={(question, modelId) => {
      const quote = quoteToken(pick.text)
      const text = question ? `${quote} ${question}` : quote
      window.getSelection()?.removeAllRanges()
      setPick(undefined)
      // A question opens a side chat when one can start; a plain selection joins the draft.
      if (question && asking) asking.ask(modelId, text)
      else add(text)
    }} />}
  </div>
}

function SelectionActions({ pick, add, close, ask }: { pick: Pick; add: (question?: string, modelId?: string) => void; close: () => void; ask?: ContextValue }) {
  const [asking, setAsking] = useState(false)
  const [question, setQuestion] = useState("")
  const [anchor, setAnchor] = useState<DOMRect>()
  const input = useRef<HTMLInputElement>(null)
  const first = useRef<HTMLButtonElement>(null)
  const askModelId = usePreference(state => state.preferences.askModelId)
  const choices = ask?.models ?? []
  const preferred = [askModelId, ask?.defaultModelId].find(id => id && choices.some(model => model.id === id))
  const [chosen, setChosen] = useState<string>()
  const modelId = chosen ?? preferred ?? choices[0]?.id
  const model = choices.find(item => item.id === modelId)
  // A text selection dismisses with the selection. A question or an anchored element stays until a click elsewhere or Escape.
  const sticky = asking || pick.anchor instanceof HTMLElement

  useEffect(() => {
    const place = () => setAnchor(pick.anchor.getBoundingClientRect())
    place()
    // Streaming can move the text under the selection.
    document.addEventListener("scroll", place, true)
    window.addEventListener("resize", place)
    return () => { document.removeEventListener("scroll", place, true); window.removeEventListener("resize", place) }
  }, [pick])

  useEffect(() => {
    if (asking) input.current?.focus()
  }, [asking])

  // A quote button hands keyboard focus to the actions, and Escape returns it.
  const button = pick.anchor instanceof HTMLButtonElement ? pick.anchor : undefined
  const placed = Boolean(anchor)
  useEffect(() => {
    if (button && placed) first.current?.focus({ preventScroll: true })
  }, [button, placed])

  // Typing a question moves focus out of the text, which is expected; otherwise a new selection or click dismisses the actions.
  useEffect(() => {
    if (sticky) {
      // Clicking elsewhere, or opening Spotlight, closes the actions. The model list renders outside the popover, so it counts as inside.
      const outside = (event: Event) => {
        if (event.target instanceof Element && event.target.closest("[data-selection-actions],[role=listbox],[data-radix-popper-content-wrapper]")) return
        close()
      }
      const keys = (event: globalThis.KeyboardEvent) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") close()
        // The model list closes itself first.
        if (event.key !== "Escape" || event.target instanceof Element && event.target.closest("[role=listbox],[data-radix-popper-content-wrapper]")) return
        event.preventDefault()
        event.stopPropagation()
        close()
        button?.focus({ preventScroll: true })
      }
      document.addEventListener("pointerdown", outside, true)
      document.addEventListener("keydown", keys, true)
      return () => { document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", keys, true) }
    }
    const dismiss = () => { const selection = window.getSelection(); if (!selection || selection.isCollapsed) close() }
    document.addEventListener("selectionchange", dismiss)
    return () => document.removeEventListener("selectionchange", dismiss)
  }, [sticky, close, button])

  if (!anchor || (!anchor.width && !anchor.height)) return null
  const width = asking ? (ask ? 420 : 320) : pick.latex ? 250 : 220
  const left = Math.max(8, Math.min(window.innerWidth - width - 8, anchor.left + anchor.width / 2 - width / 2))
  const above = anchor.top > 56
  const top = above ? anchor.top - 8 : anchor.bottom + 8

  function key(event: KeyboardEvent) {
    if (event.key === "Escape") { event.preventDefault(); close() }
  }

  return createPortal(
    <div role="toolbar" aria-label="Selection actions" data-selection-actions onKeyDown={key}
      // Keep the text selected while a button is pressed.
      onPointerDown={event => { if (!asking) event.preventDefault() }}
      className="fixed z-[80] flex items-center gap-1 rounded-full border border-border/30 bg-popover p-1 text-popover-foreground shadow-[0_8px_24px_rgb(0_0_0/.12)] motion-safe:animate-in motion-safe:fade-in-0"
      style={{ left, top, width: asking ? width : undefined, transform: above ? "translateY(-100%)" : undefined }}>
      {asking ? <form className="flex min-w-0 flex-1 items-center gap-1" onSubmit={event => { event.preventDefault(); add(question.trim() || undefined, modelId) }}>
        <input ref={input} value={question} onChange={event => setQuestion(event.target.value)} aria-label="Question about the selection" placeholder={ask ? "Ask in a side chat…" : "Ask about this selection…"}
          className="h-7 min-w-0 flex-1 bg-transparent px-2 text-[13px] outline-none placeholder:text-muted-foreground" />
        {ask && model && <ModelPicker iconOnly inline models={choices} model={modelId} choose={setChosen} label="Model for this question" />}
        <Button type="submit" size="icon-xs" aria-label="Add selection with question" title="Add with question"><Icon icon={ArrowUp02Icon} /></Button>
      </form> : <>
        {pick.latex && <CopyButton text={pick.latex} content="LaTeX" />}
        <Button ref={first} type="button" size="xs" variant="ghost" onClick={() => add()}><Icon icon={BubbleChatAddIcon} />Add to chat</Button>
        <Button type="button" size="xs" variant="ghost" onClick={() => setAsking(true)}><Icon icon={BubbleChatQuestionIcon} />Ask</Button>
      </>}
    </div>, document.body)
}
