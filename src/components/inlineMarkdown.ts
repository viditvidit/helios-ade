import syntax from "@/shared/highlightCode.module.css"
import { guessCodeLanguage, highlightCode, type CodeNode } from "@/shared/highlightCode"
import { codeBodyEnd, codeFences } from "@/shared/codeFences"

// Hidden delimiters stay in text nodes: the source, clipboard, and mention offsets
// always use Markdown source, while the editor displays formatted content.
function marker(text: string) {
  const span = document.createElement("span")
  span.dataset.markdownDelimiter = ""
  span.className = "text-[length:0px] leading-none"
  span.textContent = text
  return span
}

function renderCodeToken(node: CodeNode): Node {
  if (node.type === "text") return document.createTextNode(node.value)
  const span = document.createElement("span")
  if (node.type === "element") {
    const classes = node.properties.className
    if (Array.isArray(classes)) span.className = classes.join(" ")
    span.append(...node.children.map(renderCodeToken))
  }
  return span
}

function fenceMarker(text: string) {
  const span = marker(text)
  span.className = "hidden"
  span.dataset.codeFence = ""
  return span
}

export function composerCaret() {
  const caret = document.createElement("span")
  caret.dataset.codeCaret = ""
  caret.textContent = "\u200b"
  return caret
}

export function composerMarkdown(text: string, lineStart = true): DocumentFragment {
  const fragment = document.createDocumentFragment()
  let offset = 0
  for (const fence of codeFences(text, lineStart)) {
    if (!fence.closed && text[fence.bodyStart - 1] !== "\n" && fence.bodyStart === fence.end) continue
    fragment.append(inlineMarkdown(text.slice(offset, fence.start), offset === 0 ? lineStart : text[offset - 1] === "\n"))
    const block = document.createElement("span")
    block.dataset.codeBlock = ""
    block.className = `block min-h-[1.5em] my-[3px] rounded-md bg-muted px-2 py-1.5 font-mono text-[length:12px]/[1.6] whitespace-break-spaces ${syntax.syntax}`
    const end = codeBodyEnd(text, fence)
    const code = text.slice(fence.bodyStart, end)
    const tokens = highlightCode(code, fence.language || guessCodeLanguage(code))
    block.append(fenceMarker(text.slice(fence.start, fence.bodyStart)), ...(tokens?.map(renderCodeToken) ?? [code]))
    if (!code || code.endsWith("\n")) block.append(composerCaret())
    // The block already ends the visual line. Preserve its Markdown separator as source only.
    offset = fence.end + Number(text[fence.end] === "\n")
    block.append(fenceMarker(text.slice(end, offset)))
    fragment.append(block)
  }
  fragment.append(inlineMarkdown(text.slice(offset), offset === 0 ? lineStart : text[offset - 1] === "\n"))
  return fragment
}

// Delimiters need content between them: an empty pair such as `**` or `****` stays visible
// instead of hiding as zero-width formatting that would still be sent.
const inlinePattern = /(?<code>(?<!`)`[^`\n]+`(?!`))|(?<boldItalic>\*\*\*[^\n]+?\*\*\*|___[^\n]+?___)|(?<bold>\*\*[^\n]+?\*\*|(?<!\w)__[^\n]+?__(?!\w))|(?<italic>\*[^*\n]+\*|(?<!\w)_[^_\n]+_(?!\w))|(?<strike>~~[^\n]+?~~)|(?<highlight>==[^\n]+?==)|(?<link>\[[^\]\n]+\]\([^\s)]+\))|(?<heading>^#{1,6} .+$)|(?<quote>^> .+$)|(?<list>^[\t ]*(?:[-+*]|\d+[.)]) )/gm

function* inlineTokens(text: string, lineStart: boolean) {
  for (const match of text.matchAll(inlinePattern)) {
    const start = match.index!
    const { heading, quote, list } = match.groups!
    let slashes = 0
    for (let index = start - 1; text[index] === "\\"; index -= 1) slashes += 1
    if (slashes % 2 || (!lineStart && start === 0 && (heading || quote || list))) continue
    yield match
  }
}

export type HiddenDelimiters = { start: number; end: number; open: number; close: number }

/** Spans whose opening and closing delimiters render hidden, including nested ones. */
export function hiddenDelimiters(text: string, lineStart = true, offset = 0): HiddenDelimiters[] {
  const spans: HiddenDelimiters[] = []
  for (const match of inlineTokens(text, lineStart)) {
    const token = match[0]
    const start = offset + match.index!
    const { code, boldItalic, bold, strike, highlight, link, heading, quote, list } = match.groups!
    if (list) continue
    if (heading || quote) {
      const prefix = token.indexOf(" ") + 1
      spans.push(...hiddenDelimiters(token.slice(prefix), false, start + prefix))
      continue
    }
    const open = link ? 1 : boldItalic ? 3 : bold || strike || highlight ? 2 : 1
    const close = link ? token.length - token.indexOf("](") : open
    spans.push({ start, end: start + token.length, open, close })
    if (!code) spans.push(...hiddenDelimiters(token.slice(open, -close), false, start + open))
  }
  return spans
}

/**
 * Backspace from just after a hidden delimiter would delete an invisible marker character and
 * expose the rest as stray asterisks. Delete the visible character instead, and drop the whole
 * span once its content is gone.
 */
export function backspaceOverDelimiters(text: string, caret: number): { start: number; end: number; caret: number } | undefined {
  const spans = hiddenDelimiters(text)
  const closing = spans.find(span => span.end === caret)
  if (closing) {
    const contentEnd = closing.end - closing.close
    if (contentEnd - (closing.start + closing.open) <= 1) return { start: closing.start, end: closing.end, caret: closing.start }
    return { start: contentEnd - 1, end: contentEnd, caret: caret - 1 }
  }
  const opening = spans.find(span => span.start + span.open === caret)
  if (!opening) return
  if (opening.start === 0 || text[opening.start - 1] === "\n") return { start: caret, end: caret, caret }
  return { start: opening.start - 1, end: opening.start, caret: caret - 1 }
}

function inlineMarkdown(text: string, lineStart: boolean): DocumentFragment {
  const fragment = document.createDocumentFragment()
  let cursor = 0
  for (const match of inlineTokens(text, lineStart)) {
    const start = match.index!
    const { code, boldItalic, bold, italic, strike, highlight, link, heading, quote, list } = match.groups!
    if (!list || start > cursor) fragment.append(document.createTextNode(text.slice(cursor, start)))
    const span = document.createElement("span")
    const token = match[0]
    if (heading || quote) {
      const prefix = token.indexOf(" ") + 1
      span.className = heading ? "font-semibold text-[1.1em]" : "border-l-2 border-border pl-2 text-muted-foreground"
      // Editors that want document-style headings size them by level, e.g. `[&_[data-heading='1']]:text-[1.75em]`.
      if (heading) span.dataset.heading = String(prefix - 1)
      span.append(marker(token.slice(0, prefix)), inlineMarkdown(token.slice(prefix), false))
    } else if (list) {
      span.className = "pointer-events-none inline-block text-foreground/80"
      span.dataset.listMarker = ""
      span.contentEditable = "false"
      const label = token.trimStart()
      const symbol = document.createElement("span")
      symbol.className = "inline-block min-w-[var(--list-indent,1.6em)] text-center data-[bullet=true]:after:content-['•']"
      const bullet = /[-+*] $/.test(label)
      symbol.dataset.bullet = String(bullet)
      symbol.append(bullet ? marker(label) : label)
      // Keep the Markdown space inside the marker so it cannot be deleted on its own.
      span.append(token.slice(0, token.length - label.length), symbol)
    } else {
      const delimiter = boldItalic ? 3 : bold || strike || highlight ? 2 : 1
      if (code) span.dataset.inlineCode = ""
      span.className = code ? "rounded bg-muted px-1 font-mono text-[0.9em]"
        : boldItalic ? "font-semibold italic"
        : bold ? "font-semibold"
        : italic ? "italic"
        : strike ? "line-through"
        : highlight ? "rounded bg-yellow-200/60 px-0.5 dark:bg-yellow-800/40"
        : "underline decoration-muted-foreground underline-offset-2"
      if (link) {
        const end = token.indexOf("](")
        span.append(marker("["), inlineMarkdown(token.slice(1, end), false), marker(token.slice(end)))
      } else {
        const content = token.slice(delimiter, -delimiter)
        span.append(marker(token.slice(0, delimiter)), code ? document.createTextNode(content) : inlineMarkdown(content, false), marker(token.slice(-delimiter)))
      }
    }
    fragment.append(span)
    cursor = start + token.length
    if (list && (cursor === text.length || text[cursor] === "\n")) fragment.append(composerCaret())
  }
  fragment.append(document.createTextNode(text.slice(cursor)))
  return fragment
}

export function listContinuation(text: string, caret: number, end = caret) {
  const start = caret ? text.lastIndexOf("\n", caret - 1) + 1 : 0
  const line = text.slice(start, caret)
  const item = /^([\t ]*)([-+*]|\d+[.)]) (\[[ xX]\] )?(.*)$/.exec(line)
  if (!item) return { start: caret, end, text: "\n" }
  const [, indent, label, checkbox, before] = item
  const lineEnd = text.indexOf("\n", end)
  const after = text.slice(end, lineEnd === -1 ? text.length : lineEnd)
  if (!before.trim() && !after.trim()) return { start, end: end + after.length, text: "" }
  const number = /^(\d+)([.)])$/.exec(label)
  const prefix = number ? `${Number(number[1]) + 1}${number[2]}` : label
  // A space between words becomes the item break, whichever side the caret is on.
  const left = before.endsWith(" ") && after ? caret - 1 : caret
  const right = after.startsWith(" ") ? end + 1 : end
  return { start: left, end: right, text: `\n${indent}${prefix} ${checkbox ? "[ ] " : ""}` }
}
