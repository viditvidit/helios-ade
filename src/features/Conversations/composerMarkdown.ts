// Hidden delimiters stay in text nodes: the draft, clipboard, and mention offsets
// always use Markdown source, while the composer displays the formatted content.
function marker(text: string) {
  const span = document.createElement("span")
  span.className = "composer-markdown-marker"
  span.textContent = text
  return span
}

export function composerMarkdown(text: string, lineStart = true): DocumentFragment {
  const fragment = document.createDocumentFragment()
  const pattern = /(^```[^\n]*\n[\s\S]*?(?:\n```(?=\n|$)|(?![\s\S])))|(`[^`\n]+`)|(\*\*\*[^\n]+?\*\*\*|___[^\n]+?___)|(\*\*[^\n]+?\*\*|(?<!\w)__[^\n]+?__(?!\w))|(\*[^*\n]+\*|(?<!\w)_[^_\n]+_(?!\w))|(~~[^\n]+?~~)|(==[^\n]+?==)|(\[[^\]\n]+\]\([^\s)]+\))|(^#{1,6} .+$)|(^> .+$)|(^[\t ]*(?:[-+*]|\d+[.)]) )/gm
  let cursor = 0
  for (const match of text.matchAll(pattern)) {
    const start = match.index!
    let slashes = 0
    for (let index = start - 1; text[index] === "\\"; index -= 1) slashes += 1
    if (slashes % 2 || (!lineStart && start === 0 && (match[1] || match[9] || match[10] || match[11]))) continue
    fragment.append(document.createTextNode(text.slice(cursor, start)))
    const span = document.createElement("span")
    const token = match[0]
    if (match[1]) {
      const opening = token.indexOf("\n") + 1
      const closing = token.endsWith("\n```") ? token.length - 4 : token.length
      span.className = "rounded bg-muted px-1 font-mono text-xs"
      span.append(marker(token.slice(0, opening)), document.createTextNode(token.slice(opening, closing)), marker(token.slice(closing)))
    } else if (match[9] || match[10]) {
      const prefix = token.indexOf(" ") + 1
      span.className = match[9] ? "font-semibold text-[1.1em]" : "border-l-2 border-border pl-2 text-muted-foreground"
      span.append(marker(token.slice(0, prefix)), composerMarkdown(token.slice(prefix), false))
    } else if (match[11]) {
      span.className = "composer-list-marker"
      const bullet = /[-+*] $/.test(token)
      span.dataset.bullet = bullet ? "true" : "false"
      span.append(bullet ? marker(token) : document.createTextNode(token))
    } else {
      const delimiter = match[3] ? 3 : match[4] || match[6] || match[7] ? 2 : 1
      span.className = match[2] ? "rounded bg-muted px-1 font-mono text-[0.9em]"
        : match[3] ? "font-semibold italic"
        : match[4] ? "font-semibold"
        : match[5] ? "italic"
        : match[6] ? "line-through"
        : match[7] ? "rounded bg-yellow-200/60 px-0.5 dark:bg-yellow-800/40"
        : "underline decoration-muted-foreground underline-offset-2"
      if (match[8]) {
        const end = token.indexOf("](")
        span.append(marker("["), composerMarkdown(token.slice(1, end), false), marker(token.slice(end)))
      } else {
        const content = token.slice(delimiter, -delimiter)
        span.append(marker(token.slice(0, delimiter)), match[2] ? document.createTextNode(content) : composerMarkdown(content, false), marker(token.slice(-delimiter)))
      }
    }
    fragment.append(span)
    cursor = start + token.length
  }
  fragment.append(document.createTextNode(text.slice(cursor)))
  return fragment
}

export function listContinuation(text: string, caret: number) {
  const start = caret ? text.lastIndexOf("\n", caret - 1) + 1 : 0
  const line = text.slice(start, caret)
  // Markdown fences can contain list-looking code; leave it alone.
  if ((text.slice(0, start).match(/^\s*```/gm)?.length ?? 0) % 2) return { start: caret, text: "\n" }
  const item = /^([\t ]*)([-+*]|\d+[.)]) (?:\[[ xX]\] )?(.*)$/.exec(line)
  if (!item) return { start: caret, text: "\n" }
  if (!item[3].trim()) return { start, text: "" }
  const number = /^(\d+)([.)])$/.exec(item[2])
  const prefix = number ? `${Number(number[1]) + 1}${number[2]}` : item[2]
  const checkbox = /^([\t ]*)([-+*]|\d+[.)]) \[[ xX]\] /.test(line) ? "[ ] " : ""
  return { start: caret, text: `\n${item[1]}${prefix} ${checkbox}` }
}
