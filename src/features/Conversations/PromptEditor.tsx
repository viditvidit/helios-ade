import { useEffect, useEffectEvent, useLayoutEffect, useState } from "react"
import type { ClipboardEvent, ComponentProps, KeyboardEvent, RefObject } from "react"
import { createPortal } from "react-dom"
import { PromptTokenLabel } from "./PromptTokenLabel"
import { promptTokens, type PromptToken } from "./promptTokens"

function editorText(root: Node, tokenRange?: (start: number, end: number) => void, offset = 0): string {
  let text = ""
  let afterBlock = false
  let tokenEnd = -1
  for (const node of root.childNodes) {
    if (node instanceof HTMLElement && node.hasAttribute("data-token")) {
      if (afterBlock) text += "\n"
      const token = node.dataset.token!
      tokenRange?.(offset + text.length, offset + text.length + token.length)
      text += token
      tokenEnd = text.length
    } else if (node instanceof HTMLDivElement || node instanceof HTMLParagraphElement) {
      if (text || afterBlock) text += "\n"
      text += editorText(node, tokenRange, offset + text.length)
    } else {
      if (afterBlock) text += "\n"
      if (node instanceof HTMLBRElement) {
        if (node.nextSibling) text += "\n"
      } else {
        const content = node.textContent ?? ""
        // Preserve the boundary when typing directly after an inline mention.
        if (text.length === tokenEnd && /^\S/.test(content)) text += " "
        text += content
      }
    }
    afterBlock = node instanceof HTMLDivElement || node instanceof HTMLParagraphElement
  }
  return text
}

function editorSelection(editor: HTMLElement) {
  const selection = window.getSelection()
  if (!selection?.rangeCount || !editor.contains(selection.anchorNode) || !editor.contains(selection.focusNode)) return
  const prefix = selection.getRangeAt(0).cloneRange()
  prefix.selectNodeContents(editor)
  prefix.setEnd(selection.anchorNode!, selection.anchorOffset)
  const contents = prefix.cloneContents()
  if (selection.anchorNode?.childNodes[selection.anchorOffset - 1] instanceof HTMLBRElement &&
      selection.anchorNode.childNodes[selection.anchorOffset] !== undefined) contents.append(document.createTextNode(""))
  let lastToken: { start: number; end: number } | undefined
  const beforeCaret = editorText(contents, (start, end) => { lastToken = { start, end } })
  return { caret: beforeCaret.length, beforeCaret, selection, lastToken }
}

type Props = Pick<ComponentProps<"div">, "aria-label" | "aria-controls" | "aria-activedescendant" | "onKeyDown"> & {
  field: RefObject<HTMLDivElement | null>
  nextCaret: RefObject<number | null>
  value: string
  change: (value: string) => void
  track: (position?: number) => void
  computerName?: (id: string) => string | undefined
  placeholder?: string
  autoFocus?: boolean
  readOnly?: boolean
}

export function PromptEditor({ field, nextCaret, value, change, track, computerName, placeholder, autoFocus, readOnly, onKeyDown, ...props }: Props) {
  const [chips, setChips] = useState<{ host: HTMLSpanElement; mention: PromptToken }[]>([])

  useLayoutEffect(() => { if (autoFocus) field.current?.focus() }, [autoFocus, field])
  useLayoutEffect(() => {
    const editor = field.current!
    // Let the browser own ordinary edits, including selection, composition, and undo.
    if (nextCaret.current === null && editorText(editor) === value) return
    const caret = nextCaret.current ?? editorSelection(editor)?.caret
    nextCaret.current = null
    const nodes: Node[] = []
    const mentions: typeof chips = []
    let offset = 0
    for (const mention of promptTokens(value)) {
      nodes.push(document.createTextNode(value.slice(offset, mention.start)))
      const host = document.createElement("span")
      host.dataset.token = mention.token
      host.contentEditable = "false"
      nodes.push(host)
      mentions.push({ host, mention })
      offset = mention.start + mention.token.length
    }
    nodes.push(document.createTextNode(value.slice(offset)))
    editor.replaceChildren(...nodes)
    setChips(mentions)
    if (caret === undefined || document.activeElement !== editor) return
    let remaining = caret
    for (const [index, node] of nodes.entries()) {
      if (node instanceof Text && remaining <= node.length) {
        window.getSelection()?.collapse(node, remaining)
        return
      }
      const length = node instanceof Text ? node.length : (node as HTMLElement).dataset.token!.length
      if (remaining < length) {
        window.getSelection()?.collapse(editor, index + 1)
        return
      }
      remaining -= length
    }
    window.getSelection()?.collapse(editor, nodes.length)
  }, [field, nextCaret, value])

  function reportSelection(editor: HTMLDivElement) {
    const current = editorSelection(editor)
    track(current?.selection.isCollapsed && current.lastToken?.end !== current.caret ? current.caret : undefined)
  }
  const trackSelection = useEffectEvent(() => {
    const editor = field.current
    if (editor && document.activeElement === editor) reportSelection(editor)
  })
  useEffect(() => {
    const select = () => trackSelection()
    document.addEventListener("selectionchange", select)
    return () => document.removeEventListener("selectionchange", select)
  }, [])

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!readOnly && event.key === "Backspace" && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 &&
        !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      const current = editorSelection(event.currentTarget)
      const token = current?.lastToken
      if (current?.selection.isCollapsed && token && /^[ \u00a0]?$/.test(current.beforeCaret.slice(token.end))) {
        event.preventDefault()
        nextCaret.current = token.start
        change(current.beforeCaret.slice(0, token.start) + editorText(event.currentTarget).slice(current.caret))
        return
      }
    }
    onKeyDown?.(event)
  }

  function copy(event: ClipboardEvent<HTMLDivElement>, cut = false) {
    const selection = editorSelection(event.currentTarget)?.selection
    if (!selection?.rangeCount || selection.isCollapsed) return
    event.clipboardData.setData("text/plain", editorText(selection.getRangeAt(0).cloneContents()))
    event.preventDefault()
    if (cut && !readOnly) document.execCommand("delete")
  }

  return <>
    <div {...props} ref={field} role="textbox" aria-multiline="true" aria-readonly={readOnly || undefined}
      aria-placeholder={placeholder} data-placeholder={placeholder} data-empty={!value || undefined} tabIndex={0}
      className="composer-input" contentEditable={readOnly ? false : "plaintext-only"}
      onInput={event => {
        reportSelection(event.currentTarget)
        change(editorText(event.currentTarget))
      }}
      onKeyDown={keyDown}
      onBlur={() => track()}
      onCopy={event => copy(event)}
      onCut={event => copy(event, true)} />
    {chips.map(({ host, mention }, index) => createPortal(<PromptTokenLabel mention={mention} computerName={computerName} />, host, String(index)))}
  </>
}
