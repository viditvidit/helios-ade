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
