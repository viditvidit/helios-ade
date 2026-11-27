import { useMemo, type ReactNode } from "react"
import { parseMarkdown, type BlockNode, type InlineNode } from "@tanstack/markdown"
import { FadingText } from "@/components/FadingText"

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

function previewText(markdown: string) {
  return parseMarkdown(markdown, { frontmatter: false }).children.map(blockText).join(" ").replace(/\s+/g, " ").trim()
}

export function ActivityRowText({ title, project, message, messageClassName, device }: {
  title: string; project: string; message: string; messageClassName?: string; device: ReactNode
}) {
  const heading = useMemo(() => previewText(title), [title])
  const preview = useMemo(() => previewText(message).slice(0, 240), [message])
  return <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-start">
    <FadingText>{heading}</FadingText>
    <small className="flex min-w-0 items-center gap-1 text-[length:11px] font-normal text-muted-foreground">
      {device}
      <FadingText className="flex-1">{project}{preview && <> · <span className={messageClassName}>{preview}</span></>}</FadingText>
    </small>
  </span>
}
