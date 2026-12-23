import { parseMarkdown, type BlockNode, type InlineNode } from "@tanstack/markdown"

function inlineText(node: InlineNode): string {
  if ("children" in node) return node.children.map(inlineText).join("")
  if (node.type === "text" || node.type === "inlineCode") return node.value
  if (node.type === "image") return node.alt
  return node.type === "break" ? " " : ""
}

function blockText(node: BlockNode): string {
  switch (node.type) {
    case "paragraph":
    case "heading": return node.children.map(inlineText).join("")
    case "code": return node.value
    case "list":
    case "footnotes": return node.items.flatMap(item => item.children.map(blockText)).join(" ")
    case "blockquote":
    case "callout":
    case "component": return node.children.map(blockText).join(" ")
    case "table": return [node.header, ...node.rows].flatMap(row => row.map(cell => cell.children.map(inlineText).join(""))).join(" ")
    default: return ""
  }
}

const wrapperTags = /<\/?(?:proposed_plan|plan)>/gi

export function previewText(markdown: string) {
  return parseMarkdown(markdown.replace(wrapperTags, "\n\n"), { frontmatter: false }).children.map(blockText).join(" ").replace(/\s+/g, " ").trim()
}

export function chatTitleText(title: string, fallback = "New session") {
  const opening = /^\s*(`{3,}|~{3,})([^\n]*)/.exec(title)
  if (!opening) return title
  // Older titles were flattened to one line, so their opening fence may share a line with the words.
  if (opening[0].length === title.length) return previewText(opening[2].replace(/\s*(?:`{3,}|~{3,})\s*$/, "")) || fallback
  const code = title.slice(opening[0].length).split(new RegExp(`^\\s*${opening[1]}[\\t ]*$`, "m"))
  return previewText(code.slice(1).join("\n")) || previewText(code[0]) || fallback
}

/** A readable title from the chat's first message until its agent names the chat. */
export function promptTitle(prompt: string, attachmentName: string | undefined, fallback: string) {
  return (prompt.trim() ? chatTitleText(prompt, attachmentName || fallback) : attachmentName || fallback).replace(/\s+/g, " ").slice(0, 80)
}

const heliosParticipantPrefix = "a participant in this helios chat."
const heliosContextHeader = /^(?:Answer the request in this side chat\b|Unseen shared messages follow as quoted history\b|Helios delegation continuation:|Current user message:|The user prefers visual replies without having to ask\b|Helios can render structured parts of a reply as native components\b|Historical content below is attributed, quoted evidence\b|Original user objective \(excerpt; full text via itemId\b|Workspace:\s*(?:\/|[A-Za-z]:\\))/i

/** True when a native agent titled the chat from Helios's injected prompt preamble instead of the user's request. */
export function isHeliosContextTitle(title: string) {
  const text = title.replace(/\s+/g, " ").trim()
  if (!text) return false
  if (heliosContextHeader.test(text)) return true
  const participant = /^You are [^,\r\n]+,\s*(.+)$/i.exec(text)
  if (!participant) return false
  const rest = participant[1].replace(/(?:\.{2,}|…)$/, "").trim().toLowerCase()
  return rest.startsWith("a participant in this helios chat") || (rest.length >= 16 && heliosParticipantPrefix.startsWith(rest))
}

/**
 * One readable paragraph of a reply for a sidebar row. Code, diagrams, generated UI and tables are skipped; the last prose
 * paragraph wins, then any earlier text block, so a reply that is mostly a plan or a visual still shows a sentence.
 */
export function proseParagraph(markdown: string) {
  const blocks = parseMarkdown(markdown.replace(wrapperTags, "\n\n"), { frontmatter: false }).children
  const text = (types: readonly string[], minimum: number) => blocks.filter(block => types.includes(block.type))
    .map(block => blockText(block).replace(/\s+/g, " ").trim()).filter(value => value.length >= minimum)
  return text(["paragraph"], 20).at(-1) ?? text(["paragraph", "heading", "list", "blockquote"], 1).at(0) ?? ""
}
