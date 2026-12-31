import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react"
import type { ClipboardEvent, ComponentProps, KeyboardEvent, ReactNode, RefObject } from "react"
import { isTauri } from "@tauri-apps/api/core"
import { createPortal } from "react-dom"
import { backspaceOverDelimiters, composerCaret, composerMarkdown, hiddenDelimiters, listContinuation } from "./inlineMarkdown"
import { codeBodyEnd, codeFences, inCodeFence } from "@/shared/codeFences"

const arrowKeys = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"] as const
const legacyArrowKeys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"] as const
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" })
export type ArrowKey = typeof arrowKeys[number]

function appKitArrow(key: string): ArrowKey | undefined {
  if (key.length !== 1) return
  const code = key.charCodeAt(0)
  // WKWebView can forward either AppKit function keys or legacy arrow controls as text.
  return arrowKeys[code - 0xf700] ?? legacyArrowKeys[code - 0x1c]
}

export function composerArrow(key: string, code: string) {
  return arrowKeys.find(arrow => arrow === key || arrow === code) ?? appKitArrow(key)
}

function isPastedJson(text: string) {
  if (!/^\s*[{\[]/.test(text)) return false
  try { JSON.parse(text); return true } catch { return false }
}

function editorText(root: Node, tokenRange?: (start: number, end: number) => void, offset = 0): string {
  let text = ""
  let afterBlock = false
  let tokenEnd = -1
  for (const node of root.childNodes) {
    if (node instanceof HTMLElement && node.hasAttribute("data-token")) {
      if (afterBlock) text += "\n"
      const token = node.dataset.token!
      // Mentions are only recognized after whitespace. Keep one whole when typing against its leading edge.
      if (/\S$/.test(text)) text += " "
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
        const codeCaret = node instanceof HTMLElement && node.hasAttribute("data-code-caret")
        const content = node instanceof HTMLElement ? editorText(node, tokenRange, offset + text.length) : node.textContent ?? ""
        // Preserve the boundary when typing directly after an inline mention.
        if (text.length === tokenEnd && /^\S/.test(content)) text += " "
        text += codeCaret ? content.replace("\u200b", "") : content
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

// Home, clicks and native word movement can land before a list marker, and a click can land inside a mention.
function keepCaretInText(editor: HTMLElement) {
  const selection = window.getSelection()
  const node = selection?.focusNode
  if (!selection?.isCollapsed || !node || !editor.contains(node)) return
  const mention = (node instanceof Element ? node : node.parentElement)?.closest("[data-token]")
  if (mention && editor.contains(mention)) {
    const text = mention.nextSibling
    if (text instanceof Text) selection.collapse(text, Number(text.data.startsWith(" ")))
    else selection.setPosition(mention.parentNode, Array.from(mention.parentNode!.childNodes).indexOf(mention) + 1)
    return
  }
  const offset = selection.focusOffset
  const next = node instanceof Text ? (offset === node.length ? node.nextSibling : null) : node.childNodes[offset]
  if (!(next instanceof HTMLElement && next.hasAttribute("data-list-marker"))) return
  const after = next.nextSibling
  if (after instanceof HTMLElement && after.hasAttribute("data-code-caret")) selection.collapse(after.firstChild, 1)
  else if (after) selection.collapse(after, 0)
}

function placeCaret(editor: HTMLElement, offset: number) {
  const selection = window.getSelection()
  if (!selection) return
  const locate = (parent: Node): boolean => {
    for (const [index, node] of Array.from(parent.childNodes).entries()) {
      if (node instanceof HTMLElement && node.hasAttribute("data-code-fence")) {
        offset = Math.max(0, offset - (node.textContent?.length ?? 0))
        continue
      }
      if (node instanceof HTMLElement && node.hasAttribute("data-code-caret")) {
        if (offset === 0) {
          selection.collapse(node.firstChild ?? node, node.firstChild?.textContent?.length ?? 0)
          return true
        }
        continue
      }
      if (node instanceof HTMLElement && node.hasAttribute("data-list-marker")) {
        offset = Math.max(0, offset - (node.textContent?.length ?? 0))
        continue
      }
      if (node instanceof HTMLElement && node.dataset.token) {
        if (offset < node.dataset.token.length) { selection.collapse(parent, index + Number(offset > 0)); return true }
        offset -= node.dataset.token.length
      } else if (node instanceof Text) {
        const next = node.nextSibling
        const skipBoundary = next instanceof HTMLElement && (next.hasAttribute("data-list-marker") || next.hasAttribute("data-code-caret"))
        if (offset < node.length || (offset === node.length && !skipBoundary)) {
          selection.collapse(node, offset)
          return true
        }
        offset -= node.length
      } else if (locate(node)) return true
    }
    return false
  }
  if (!locate(editor)) selection.collapse(editor, editor.childNodes.length)
  if (!selection.rangeCount) return
  const caret = selection.getRangeAt(0).getBoundingClientRect()
  if (!caret.height) return
  const top = editor.getBoundingClientRect().top + editor.clientTop
  const bottom = top + editor.clientHeight
  if (caret.top < top) editor.scrollTop += caret.top - top
  else if (caret.bottom > bottom) editor.scrollTop += caret.bottom - bottom
}

/** `tail` is the offset of the part Backspace removes first, when a token has several parts. */
export type EditorToken = { start: number; token: string; tail?: number }

type Props<T extends EditorToken> = Pick<ComponentProps<"div">, "aria-label" | "aria-controls" | "aria-activedescendant" | "className" | "onBlur" | "onKeyDown" | "onDrop"> & {
  field?: RefObject<HTMLDivElement | null>
  nextCaret?: RefObject<number | null>
  value: string
  change: (value: string) => void
  track?: (position?: number) => void
  onSelection?: (range: { start: number; end: number }) => void
  tokens?: readonly T[]
  tokenDeps?: unknown
  skipToken?: (token: T, caret: number | undefined, value: string) => boolean
  renderToken?: (token: T, index: number) => ReactNode
  placeholder?: string
  autoFocus?: boolean
  readOnly?: boolean
  /** Keeps spelling marks and turns off autocorrect, automatic capitalization, and inline predictions. */
  plainInput?: boolean
  nativeSpelling?: boolean
  onPasteFiles?: (files: File[]) => void
}

const defaultEditorClass =
  "block min-h-[220px] w-full flex-1 overflow-y-auto px-4 py-3 text-[length:14px] whitespace-pre-wrap wrap-anywhere focus:outline-none data-empty:before:pointer-events-none data-empty:before:text-[color-mix(in_srgb,var(--muted-foreground)_82%,var(--card))] data-empty:before:content-[attr(data-placeholder)]"

export function MarkdownEditor<T extends EditorToken = EditorToken>({
  field: externalField,
  nextCaret: externalNextCaret,
  value,
  change,
  track,
  onSelection,
  tokens = [],
  tokenDeps,
  skipToken,
  renderToken,
  placeholder,
  autoFocus,
  readOnly,
  plainInput,
  nativeSpelling = true,
  onBlur,
  onKeyDown,
  onPasteFiles,
  onDrop,
  className,
  ...props
}: Props<T>) {
  const internalField = useRef<HTMLDivElement>(null)
  const internalNextCaret = useRef<number | null>(null)
  const field = externalField ?? internalField
  const nextCaret = externalNextCaret ?? internalNextCaret
  const [chips, setChips] = useState<{ host: HTMLSpanElement; mention: T }[]>([])
  const [inputRepair, setInputRepair] = useState(0)
  const repairArrow = useRef<ArrowKey>(undefined)
  const chipHosts = useRef<{ host: HTMLSpanElement; mention: T }[]>([])
  const rendered = useRef<{ text: string; tokenDeps: unknown }>(undefined)
  const composing = useRef(false)
  const editKind = useRef<"typing" | "edit" | undefined>(undefined)
  const history = useRef({ items: [{ text: value, caret: value.length }], index: 0, lastTyping: 0 })
  // Formatting chosen with nothing selected applies to the next typed text, so no empty `****` ever shows.
  const pendingFormat = useRef<{ delimiter: string; caret: number; value: string }>(undefined)

  useLayoutEffect(() => {
    if (!autoFocus || !field.current) return
    field.current.focus()
    if (rendered.current?.text === value) placeCaret(field.current, value.length)
    else if (nextCaret.current === null) nextCaret.current = value.length
  }, [autoFocus, field])
  useLayoutEffect(() => {
    const editor = field.current!
    if (composing.current || (nextCaret.current === null && rendered.current?.text === value && rendered.current.tokenDeps === tokenDeps)) return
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
    for (const mention of tokens) {
      if (skipToken?.(mention, caret, value)) continue
      nodes.push(composerMarkdown(value.slice(offset, mention.start), offset === 0 || value[offset - 1] === "\n"))
      const previous = chipHosts.current[mentions.length]
      const host = previous?.mention.token === mention.token ? previous.host : document.createElement("span")
      host.dataset.token = mention.token
      host.contentEditable = "false"
      // Without text before it on the line, WebKit draws a leading caret inside the mention.
      if (mention.start === 0 || value[mention.start - 1] === "\n") nodes.push(composerCaret())
      nodes.push(host)
      mentions.push({ host, mention })
      offset = mention.start + mention.token.length
    }
    const tail = composerMarkdown(value.slice(offset), offset === 0 || value[offset - 1] === "\n")
    if (value.endsWith("\n")) {
      const endsAfterCode = tail.lastElementChild?.hasAttribute("data-code-block") && tail.lastChild?.textContent === ""
      tail.append(endsAfterCode ? composerCaret() : document.createElement("br"))
    }
    nodes.push(tail)
    let current = editor.firstChild
    for (const node of nodes) {
      if (node === current) { current = current.nextSibling; continue }
      if (node instanceof HTMLElement && node.hasAttribute("data-token") && node.parentNode === editor) {
        while (current && current !== node) {
          const next = current.nextSibling
          editor.removeChild(current)
          current = next
        }
        current = node.nextSibling
      } else editor.insertBefore(node, current)
    }
    while (current) {
      const next = current.nextSibling
      editor.removeChild(current)
      current = next
    }
    rendered.current = { text: value, tokenDeps }
    const previousChips = chipHosts.current
    const chipsChanged = mentions.length !== previousChips.length || mentions.some((entry, index) =>
      entry.host !== previousChips[index]?.host || entry.mention.token !== previousChips[index]?.mention.token)
    chipHosts.current = mentions
    if (chipsChanged) setChips(mentions)
    const arrow = repairArrow.current
    repairArrow.current = undefined
    if (caret === undefined || document.activeElement !== editor) return
    placeCaret(editor, Math.min(caret, value.length))
    if (arrow && !leaveCode(editor, arrow)) moveCaret(editor, arrow)
    reportSelection(editor)
  }, [field, inputRepair, nextCaret, value, tokenDeps])

  function reportSelection(editor: HTMLDivElement) {
    const current = editorSelection(editor)
    if (!current) return
    onSelection?.(selectionRange(editor))
    track?.(current.selection.isCollapsed && current.lastToken?.end !== current.caret && !inCodeFence(current.beforeCaret, current.caret) ? current.caret : undefined)
  }
  const trackSelection = useEffectEvent(() => {
    const editor = field.current
    if (!editor || document.activeElement !== editor || composing.current) return
    keepCaretInText(editor)
    reportSelection(editor)
  })
  useEffect(() => {
    if (!track && !onSelection) return
    const select = () => trackSelection()
    document.addEventListener("selectionchange", select)
    return () => document.removeEventListener("selectionchange", select)
  }, [Boolean(track), Boolean(onSelection)])

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (readOnly || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    keepCaretInText(event.currentTarget)
    const modified = (event.ctrlKey || event.metaKey) && !event.altKey
    const key = event.key.toLowerCase()
    if (modified && (key === "z" || key === "y")) {
      event.preventDefault()
      undoEdit(key === "y" || event.shiftKey)
      return
    }
    if (modified) {
      if (key === "e" && event.shiftKey) {
        event.preventDefault()
        addCodeBlock()
        return
      }
      const delimiter = event.shiftKey ? undefined : key === "b" ? "**" : key === "i" ? "*" : key === "e" ? "`" : undefined
      if (delimiter) {
        event.preventDefault()
        toggleFormat(event.currentTarget, delimiter)
        return
      }
    }
    if (event.key === "Backspace" || event.key === "Delete") {
      const current = editorSelection(event.currentTarget)
      if (current?.selection.isCollapsed) {
        if (deleteInCode(event, current.caret, current.selection)) {
          event.preventDefault()
          return
        }
        if (event.key === "Delete") return onKeyDown?.(event)
        const lineStart = value.lastIndexOf("\n", current.caret - 1) + 1
        if (lineStart > 0 && lineStart === current.caret &&
            tokens.some(({ start, token }) => start === lineStart && token.startsWith("@quote:"))) {
          event.preventDefault()
          const beforeNewline = value[lineStart - 2]
          replaceSource(lineStart - 1, lineStart, beforeNewline && /\S/.test(beforeNewline) ? " " : "")
          return
        }
        const beforeCaret = value.slice(lineStart, current.caret)
        if (/^[\t ]*(?:[-+*] ?|\d+[.)] )$/.test(beforeCaret) && !inCodeFence(value, current.caret)) {
          event.preventDefault()
          replaceSource(lineStart, current.caret, "")
          return
        }
        if (event.altKey || event.ctrlKey || event.metaKey) return onKeyDown?.(event)
        const skipped = !inCodeFence(value, current.caret) && backspaceOverDelimiters(value, current.caret)
        if (skipped) {
          event.preventDefault()
          replaceSource(skipped.start, skipped.end, "", skipped.caret)
          return
        }
      }
      if (current && !current.selection.isCollapsed) {
        event.preventDefault()
        const { start, end } = selectionRange(event.currentTarget)
        replaceSource(start, end, "")
        return
      }
      const token = current?.lastToken
      if (current?.selection.isCollapsed && token && /^[ \u00a0]?$/.test(current.beforeCaret.slice(token.end))) {
        event.preventDefault()
        const start = token.start + (tokens.find(entry => entry.start === token.start)?.tail ?? 0)
        const doubledSpace = value[start - 1] === " " && value[current.caret] === " "
        replaceSource(start, current.caret + Number(doubledSpace), "")
        return
      }
    }
    const arrow = composerArrow(event.key, event.code)
    if (arrow) {
      history.current.lastTyping = 0
      const editor = event.currentTarget
      if (!event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey && leaveCode(editor, arrow)) {
        event.preventDefault()
        return
      }
      onKeyDown?.(event)
      if (!event.defaultPrevented && arrow === "ArrowLeft" && !event.shiftKey && !event.metaKey && !event.ctrlKey) {
        const current = editorSelection(editor)
        const prefix = current?.selection.isCollapsed && /(?:^|\n)([\t ]*(?:[-+*]|\d+[.)]) $)/.exec(current.beforeCaret)
        if (prefix && !inCodeFence(value, current.caret)) {
          event.preventDefault()
          const start = current.caret - prefix[1].length
          if (start > 0) placeCaret(editor, start - 1)
          return
        }
      }
      if (!event.defaultPrevented && (event.key !== arrow || (isTauri() && navigator.platform.startsWith("Mac")))) {
        event.preventDefault()
        moveCaret(editor, arrow, event)
      }
      return
    }
    if (event.key === "Enter" && !event.altKey && !event.ctrlKey && !event.metaKey) {
      const { start, end } = selectionRange(event.currentTarget)
      const opener = unfinishedOpener(start)
      if (opener) {
        event.preventDefault()
        replaceSource(start, end, `\n\n${opener.marker}`, start + 1)
        return
      }
      const inFence = inCodeFence(value, start)
      if (!inFence) onKeyDown?.(event)
      if (!event.defaultPrevented) {
        event.preventDefault()
        const split = inFence ? { start, end, text: "\n" } : listContinuation(value, start, end)
        replaceSource(split.start, split.end, split.text)
      }
    } else onKeyDown?.(event)
    if (event.key === "Home" || event.key === "End") history.current.lastTyping = 0
  }

  function selectionRange(editor: HTMLDivElement) {
    const selection = editorSelection(editor)?.selection
    if (!selection?.rangeCount) return { start: value.length, end: value.length }
    const range = selection.getRangeAt(0)
    const start = prefixText(editor, range.startContainer, range.startOffset).length
    return { start, end: range.collapsed ? start : prefixText(editor, range.endContainer, range.endOffset).length }
  }

  function unfinishedOpener(caret: number) {
    return codeFences(value).find(fence => !fence.closed && fence.end === caret && fence.bodyStart === caret && value[caret - 1] !== "\n")
  }

  function insertCode(start: number, end: number, text: string, language = "") {
    const before = start > 0 && value[start - 1] !== "\n" ? "\n" : ""
    const after = end < value.length && value[end] !== "\n" ? "\n" : ""
    let length = 3
    for (const match of text.matchAll(/`{3,}/g)) length = Math.max(length, match[0].length + 1)
    const ticks = "`".repeat(length)
    const opening = `${before}${ticks}${language}\n`
    replaceSource(start, end, `${opening}${text}\n${ticks}${after}`, start + opening.length + text.length)
  }

  function addCodeBlock() {
    const editor = field.current
    if (readOnly || !editor) return
    const { start, end } = selectionRange(editor)
    editor.focus()
    if (!inCodeFence(value, start)) insertCode(start, end, value.slice(start, end))
  }

  function moveCaret(editor: HTMLDivElement, arrow: ArrowKey, modifiers?: KeyboardEvent<HTMLDivElement>) {
    const selection = window.getSelection()
    if (!selection || !editor.contains(selection.focusNode)) return
    const vertical = arrow === "ArrowUp" || arrow === "ArrowDown"
    const granularity = modifiers?.metaKey ? vertical ? "documentboundary" : "lineboundary"
      : vertical ? "line" : modifiers?.altKey || modifiers?.ctrlKey ? "word" : "character"
    // Use logical word movement. WebKit treats visual left/right as bidi navigation.
    const direction = vertical || granularity === "word"
      ? arrow === "ArrowUp" || arrow === "ArrowLeft" ? "backward" : "forward"
      : arrow === "ArrowLeft" ? "left" : "right"
    selection.modify(modifiers?.shiftKey ? "extend" : "move", direction, granularity)
    keepCaretInText(editor)
  }

  function leaveCode(editor: HTMLDivElement, arrow: ArrowKey) {
    if (arrow !== "ArrowUp" && arrow !== "ArrowDown") return false
    const current = editorSelection(editor)
    if (!current?.selection.isCollapsed) return false
    const { caret } = current
    const fences = codeFences(value)
    const fence = fences.find(block => caret >= block.bodyStart && caret <= codeBodyEnd(value, block))
    if (!fence) return false
    const up = arrow === "ArrowUp"
    const between = up ? value.slice(fence.bodyStart, caret) : value.slice(caret, codeBodyEnd(value, fence))
    if (between.includes("\n")) return false
    if (up && (fence.start === 0 || fences.some(block => block.end === fence.start - 1))) {
      replaceSource(fence.start, fence.start, "\n", fence.start)
    }
    else if (up) placeCaret(editor, fence.start - 1)
    else if (!fence.closed) replaceSource(fence.end, fence.end, `\n${fence.marker}\n`)
    else if (fence.end === value.length || fences.some(block => block.start === fence.end + 1)) replaceSource(fence.end, fence.end, "\n")
    else placeCaret(editor, fence.end + 1)
    return true
  }

  // Native deletion can remove the hidden fence or turn the empty-line caret into a <br>.
  function deleteInCode(event: KeyboardEvent<HTMLDivElement>, caret: number, selection: Selection) {
    const backward = event.key === "Backspace"
    for (const block of codeFences(value)) {
      const end = codeBodyEnd(value, block)
      if (!backward && caret === block.start - 1) {
        placeCaret(event.currentTarget, block.bodyStart)
        return true
      }
      if (backward && block.closed && caret === block.end + 1 && value[block.end] === "\n") {
        if (caret === value.length) replaceSource(block.end, caret, "", end)
        else placeCaret(event.currentTarget, end)
        return true
      }
      if (caret < block.bodyStart || caret > end) continue
      if (backward && caret === block.bodyStart) {
        if (caret === end) replaceSource(block.start, block.end + Number(value[block.end] === "\n"), "")
        return true
      }
      if (!backward && caret === end) return true
      if (event.altKey || event.ctrlKey || event.metaKey) {
        selection.modify("extend", backward ? "backward" : "forward", event.metaKey ? "lineboundary" : "word")
        const range = selectionRange(event.currentTarget)
        replaceSource(Math.max(block.bodyStart, range.start), Math.min(end, range.end), "")
        return true
      }
      const body = value.slice(block.bodyStart, end)
      const part = graphemes.segment(body).containing(caret - block.bodyStart - Number(backward))
      if (part) {
        const start = block.bodyStart + part.index
        replaceSource(start, start + part.segment.length, "")
      }
      return true
    }
    return false
  }

  /** Notion-style formatting: wraps or unwraps a selection, or turns the format on or off for the next typed text. */
  function toggleFormat(editor: HTMLDivElement, delimiter: string) {
    const { start, end } = selectionRange(editor)
    const size = delimiter.length
    const wrapped = value.slice(start - size, start) === delimiter && value.slice(end, end + size) === delimiter
    if (start !== end) {
      if (wrapped) replaceSource(start - size, end + size, value.slice(start, end), end - size)
      else replaceSource(start, end, delimiter + value.slice(start, end) + delimiter, end + size)
      return
    }
    const pending = pendingFormat.current
    pendingFormat.current = undefined
    if (pending?.delimiter === delimiter && pending.caret === start && pending.value === value) return
    // At the end of formatted text, step past its closing delimiter to stop formatting.
    if (value.slice(start, start + size) === delimiter && hiddenDelimiters(value).some(span => span.end === start + size && span.close === size)) {
      placeCaret(editor, start + size)
      return
    }
    pendingFormat.current = { delimiter, caret: start, value }
  }

  function replaceSource(start: number, end: number, text: string, caret = start + text.length) {
    const updated = value.slice(0, start) + text + value.slice(end)
    if (updated === value) { if (field.current) placeCaret(field.current, caret); return }
    // Undo a split or deletion at the position where the edit was made.
    const previous = history.current.items[history.current.index]
    if (field.current && previous.text === value) previous.caret = editorSelection(field.current)?.caret ?? previous.caret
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

  const handleBeforeInput = useEffectEvent((event: InputEvent) => {
    if (readOnly || event.isComposing) return
    if (event.inputType === "historyUndo" || event.inputType === "historyRedo") {
      event.preventDefault()
      undoEdit(event.inputType === "historyRedo")
      return
    }
    const editor = field.current
    if (!event.data || !editor) return
    const arrow = appKitArrow(event.data)
    if (arrow) {
      if (!event.cancelable) return
      event.preventDefault()
      history.current.lastTyping = 0
      if (!leaveCode(editor, arrow)) moveCaret(editor, arrow)
      return
    }
    const pending = pendingFormat.current
    if (pending && event.inputType === "insertText" && event.cancelable) {
      pendingFormat.current = undefined
      const current = editorSelection(editor)
      if (current?.selection.isCollapsed && current.caret === pending.caret && pending.value === value) {
        event.preventDefault()
        const { delimiter } = pending
        replaceSource(current.caret, current.caret, delimiter + event.data + delimiter, current.caret + delimiter.length + event.data.length)
        return
      }
    }
    if (event.inputType !== "insertText" || !event.cancelable || (event.data !== " " && event.data !== "`")) return
    const current = editorSelection(editor)
    if (!current?.selection.isCollapsed) return
    if (event.data === "`" && /(?<![\\`])``$/.test(current.beforeCaret) && !inCodeFence(value, current.caret)) {
      event.preventDefault()
      insertCode(current.caret - 2, current.caret, "")
      return
    }
    if (event.data !== " ") return
    const start = value.lastIndexOf("\n", current.caret - 1) + 1
    if (!/^[\t ]*(?:[-+*]|\d+[.)])$/.test(value.slice(start, current.caret)) || inCodeFence(value, current.caret)) return
    event.preventDefault()
    replaceSource(current.caret, current.caret, " ")
  })
  useEffect(() => {
    const editor = field.current
    const handler = (event: InputEvent) => handleBeforeInput(event)
    editor?.addEventListener("beforeinput", handler)
    return () => editor?.removeEventListener("beforeinput", handler)
  }, [field])

  function input(editor: HTMLDivElement, event?: InputEvent) {
    const text = editorText(editor)
    const data = event?.data
    const arrow = data && appKitArrow(data)
    if (data && arrow && text !== value) {
      // Some native insertions reach input without a cancelable beforeinput.
      const current = editorSelection(editor)
      const caret = current?.caret ?? value.length
      nextCaret.current = current?.beforeCaret.endsWith(data) ? caret - 1 : caret
      history.current.lastTyping = 0
      repairArrow.current = arrow
      setInputRepair(count => count + 1)
      return
    }
    if (event && text === value) {
      // The edit removed only a separator the source keeps. Restore it on screen.
      nextCaret.current = editorSelection(editor)?.caret ?? value.length
      setInputRepair(count => count + 1)
      return
    }
    if (text !== value) editKind.current = event?.inputType === "insertText" ? "typing" : "edit"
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
    <div {...props} {...plainInput && { spellCheck: nativeSpelling, autoCorrect: "off", autoCapitalize: "off", writingsuggestions: "false" }} ref={field} role="textbox" aria-multiline="true" aria-readonly={readOnly || undefined}
      aria-placeholder={placeholder} data-placeholder={placeholder} data-empty={!value || undefined} tabIndex={0}
      className={className ?? defaultEditorClass} contentEditable={readOnly ? false : "plaintext-only"}
      onInput={event => {
        if (!composing.current) input(event.currentTarget, event.nativeEvent as InputEvent)
      }}
      onCompositionStart={() => { composing.current = true }}
      onCompositionEnd={event => { composing.current = false; input(event.currentTarget) }}
      onPointerDown={() => { history.current.lastTyping = 0 }}
      onKeyDown={keyDown}
      onKeyUp={event => { if (!composing.current) keepCaretInText(event.currentTarget) }}
      onBlur={onBlur}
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
          const source = text.replace(/\r\n?/g, "\n")
          const opener = unfinishedOpener(start)
          if (opener) insertCode(opener.start, end, source, opener.language)
          else if (!inCodeFence(value, start)) {
            const ticks = /(?<!`)```$/.exec(value.slice(0, start))
            if (ticks) insertCode(ticks.index, end, source)
            else if (isPastedJson(source)) insertCode(start, end, source, "json")
            else replaceSource(start, end, source)
          }
          else replaceSource(start, end, source)
        }
      }}
      onDrop={onDrop ?? (event => event.preventDefault())}
      onCopy={event => copy(event)}
      onCut={event => copy(event, true)} />
    {renderToken && chips.map(({ host, mention }, index) => createPortal(renderToken(mention, index), host, String(index)))}
  </>
}
