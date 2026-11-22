import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react"
import type { ClipboardEvent, ComponentProps, KeyboardEvent, RefObject } from "react"
import { createPortal } from "react-dom"
import { PromptTokenLabel } from "./PromptTokenLabel"
import { promptTokens, type PromptToken } from "./promptTokens"
import { composerMarkdown, listContinuation } from "./composerMarkdown"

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
        const content = node instanceof HTMLElement ? editorText(node, tokenRange, offset + text.length) : node.textContent ?? ""
        // Preserve the boundary when typing directly after an inline mention.
        if (text.length === tokenEnd && /^\S/.test(content)) text += " "
        text += content
      }
    }
    afterBlock = node instanceof HTMLDivElement || node instanceof HTMLParagraphElement
  }
  return text
}

function prefixText(editor: HTMLElement, node: Node, offset: number) {
  const prefix = document.createRange()
  prefix.selectNodeContents(editor)
  prefix.setEnd(node, offset)
  const contents = prefix.cloneContents()
  if (node.childNodes[offset - 1] instanceof HTMLBRElement && node.childNodes[offset] !== undefined) contents.append(document.createTextNode(""))
  return editorText(contents)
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

function placeCaret(editor: HTMLElement, offset: number) {
  const selection = window.getSelection()
  if (!selection) return
  const locate = (parent: Node): boolean => {
    for (const [index, node] of Array.from(parent.childNodes).entries()) {
      if (node instanceof HTMLElement && node.dataset.token) {
        if (offset <= node.dataset.token.length) { selection.collapse(parent, index + Number(offset > 0)); return true }
        offset -= node.dataset.token.length
      } else if (node instanceof Text) {
        if (offset <= node.length) { selection.collapse(node, offset); return true }
        offset -= node.length
      } else if (locate(node)) return true
    }
    return false
  }
  if (!locate(editor)) selection.collapse(editor, editor.childNodes.length)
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
  onPasteFiles?: (files: File[]) => void
}

export function PromptEditor({ field, nextCaret, value, change, track, computerName, placeholder, autoFocus, readOnly, onKeyDown, onPasteFiles, ...props }: Props) {
  const [chips, setChips] = useState<{ host: HTMLSpanElement; mention: PromptToken }[]>([])
  const rendered = useRef<string>(undefined)
  const composing = useRef(false)
  const editKind = useRef<"typing" | "edit" | undefined>(undefined)
  const history = useRef({ items: [{ text: value, caret: value.length }], index: 0, lastTyping: 0 })

  useLayoutEffect(() => { if (autoFocus) field.current?.focus() }, [autoFocus, field])
  useLayoutEffect(() => {
    const editor = field.current!
    if (composing.current || (nextCaret.current === null && rendered.current === value)) return
    const caret = nextCaret.current ?? editorSelection(editor)?.caret
    nextCaret.current = null
    const kind = editKind.current
    editKind.current = undefined
    const undo = history.current
    if (undo.items[undo.index].text !== value) {
      const snapshot = { text: value, caret: caret ?? value.length }
      const now = Date.now()
      if (!value && !kind) {
        undo.items = [snapshot]
        undo.index = 0
      } else {
        const merge = kind === "typing" && undo.index > 0 && now - undo.lastTyping < 750
        undo.index = merge ? undo.index : undo.index + 1
        undo.items.splice(undo.index, undo.items.length, snapshot)
        if (undo.items.length > 100) { undo.items.shift(); undo.index-- }
      }
      undo.lastTyping = kind === "typing" ? now : 0
    }
    const nodes: Node[] = []
    const mentions: typeof chips = []
    let offset = 0
    for (const mention of promptTokens(value)) {
      nodes.push(composerMarkdown(value.slice(offset, mention.start), offset === 0 || value[offset - 1] === "\n"))
      const host = document.createElement("span")
      host.dataset.token = mention.token
      host.contentEditable = "false"
      nodes.push(host)
      mentions.push({ host, mention })
      offset = mention.start + mention.token.length
    }
    nodes.push(composerMarkdown(value.slice(offset), offset === 0 || value[offset - 1] === "\n"))
    if (value.endsWith("\n")) nodes.push(document.createElement("br"))
    editor.replaceChildren(...nodes)
    rendered.current = value
    setChips(mentions)
    if (caret === undefined || document.activeElement !== editor) return
    placeCaret(editor, Math.min(caret, value.length))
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
    if (readOnly || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    const modified = (event.ctrlKey || event.metaKey) && !event.altKey
    const key = event.key.toLowerCase()
    if (modified && (key === "z" || key === "y")) {
      event.preventDefault()
      undoEdit(key === "y" || event.shiftKey)
      return
    }
    if (modified) {
      const delimiter = key === "b" ? "**" : key === "i" ? "*" : key === "e" ? "`" : key === "h" && event.shiftKey ? "==" : undefined
      if (delimiter) {
        event.preventDefault()
        const { start, end } = selectionRange(event.currentTarget)
        replaceSource(start, end, delimiter + value.slice(start, end) + delimiter, end + delimiter.length)
        return
      }
    }
    if (event.key === "Backspace" &&
        !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      const current = editorSelection(event.currentTarget)
      if (current && !current.selection.isCollapsed) {
        event.preventDefault()
        const { start, end } = selectionRange(event.currentTarget)
        replaceSource(start, end, "")
        return
      }
      const token = current?.lastToken
      if (current?.selection.isCollapsed && token && /^[ \u00a0]?$/.test(current.beforeCaret.slice(token.end))) {
        event.preventDefault()
        replaceSource(token.start, current.caret, "")
        return
      }
    }
    onKeyDown?.(event)
    if (!event.defaultPrevented && event.key === "Enter" && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault()
      const { start, end } = selectionRange(event.currentTarget)
      const continuation = listContinuation(value, start)
      replaceSource(continuation.start, end, continuation.text)
    }
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) history.current.lastTyping = 0
  }

  function selectionRange(editor: HTMLDivElement) {
    const selection = editorSelection(editor)?.selection
    if (!selection?.rangeCount) return { start: value.length, end: value.length }
    const range = selection.getRangeAt(0)
    const start = prefixText(editor, range.startContainer, range.startOffset).length
    return { start, end: range.collapsed ? start : prefixText(editor, range.endContainer, range.endOffset).length }
  }

  function replaceSource(start: number, end: number, text: string, caret = start + text.length) {
    const updated = value.slice(0, start) + text + value.slice(end)
    if (updated === value) { if (field.current) placeCaret(field.current, caret); return }
    editKind.current = "edit"
    nextCaret.current = caret
    change(updated)
  }

  function undoEdit(redo: boolean) {
    const state = history.current
    const index = state.index + (redo ? 1 : -1)
    const snapshot = state.items[index]
    if (!snapshot) return
    state.index = index
    state.lastTyping = 0
    nextCaret.current = snapshot.caret
    change(snapshot.text)
  }

  const handleHistoryInput = useEffectEvent((event: InputEvent) => {
    if (readOnly || (event.inputType !== "historyUndo" && event.inputType !== "historyRedo")) return
    event.preventDefault()
    undoEdit(event.inputType === "historyRedo")
  })
  useEffect(() => {
    const editor = field.current
    const handler = (event: InputEvent) => handleHistoryInput(event)
    editor?.addEventListener("beforeinput", handler)
    return () => editor?.removeEventListener("beforeinput", handler)
  }, [field])

  function input(editor: HTMLDivElement, typing = false) {
    const text = editorText(editor)
    if (text !== value) editKind.current = typing ? "typing" : "edit"
    reportSelection(editor)
    change(text)
  }
  function copy(event: ClipboardEvent<HTMLDivElement>, cut = false) {
    const selection = editorSelection(event.currentTarget)?.selection
    if (!selection?.rangeCount || selection.isCollapsed) return
    event.clipboardData.setData("text/plain", editorText(selection.getRangeAt(0).cloneContents()))
    event.preventDefault()
    if (cut && !readOnly) {
      const { start, end } = selectionRange(event.currentTarget)
      replaceSource(start, end, "")
    }
  }

  return <>
    <div {...props} ref={field} role="textbox" aria-multiline="true" aria-readonly={readOnly || undefined}
      aria-placeholder={placeholder} data-placeholder={placeholder} data-empty={!value || undefined} tabIndex={0}
      className="composer-input" contentEditable={readOnly ? false : "plaintext-only"}
      onInput={event => {
        if (!composing.current) input(event.currentTarget, (event.nativeEvent as InputEvent).inputType === "insertText")
      }}
      onCompositionStart={() => { composing.current = true }}
      onCompositionEnd={event => { composing.current = false; input(event.currentTarget) }}
      onPointerDown={() => { history.current.lastTyping = 0 }}
      onKeyDown={keyDown}
      onBlur={() => track()}
      onPaste={event => {
        event.preventDefault()
        if (readOnly) return
        const files = Array.from(event.clipboardData.files)
        if (!files.length) for (const item of Array.from(event.clipboardData.items)) {
          const file = item.kind === "file" ? item.getAsFile() : null
          if (file) files.push(file)
        }
        if (files.length) onPasteFiles?.(files)
        const text = event.clipboardData.getData("text/plain")
        if (text) {
          const { start, end } = selectionRange(event.currentTarget)
          replaceSource(start, end, text.replace(/\r\n?/g, "\n"))
        }
      }}
      onDrop={event => event.preventDefault()}
      onCopy={event => copy(event)}
      onCut={event => copy(event, true)} />
    {chips.map(({ host, mention }, index) => createPortal(<PromptTokenLabel mention={mention} computerName={computerName} />, host, String(index)))}
  </>
}
