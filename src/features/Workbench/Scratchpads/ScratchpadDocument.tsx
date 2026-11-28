import syntax from "@/shared/highlightCode.module.css"
import { isValidElement, useMemo } from "react"
import type { ComponentPropsWithoutRef, ReactNode } from "react"
import { Markdown } from "@tanstack/markdown/react"
import { MarkdownSurface } from "@/components/MarkdownSurface"
import { MermaidDiagram } from "@/components/MermaidDiagram"
import { ChatImage } from "@/features/Conversations"
import { highlightCode, type CodeNode } from "@/shared/highlightCode"
import type { WorkspaceRunner } from "@/shared/runner"
import type { ScratchpadImage } from "@/shared/scratchpads"

function renderCodeToken(node: CodeNode, index: number): ReactNode {
  if (node.type === "text") return node.value
  if (node.type !== "element") return null
  const classes = node.properties.className
  return <span key={index} className={Array.isArray(classes) ? classes.join(" ") : undefined}>
    {node.children.map((child, childIndex) => renderCodeToken(child, childIndex))}
  </span>
}

/** Renders scratchpad Markdown with Mermaid fences as diagrams and `helios-artifact:` images from the pad. */
export function ScratchpadDocument({
  markdown,
  images,
  readAttachment,
  className = "",
  label,
}: {
  markdown: string
  images: ScratchpadImage[]
  readAttachment?: WorkspaceRunner["readAttachment"]
  className?: string
  label: string
}) {
  const imageMap = useMemo(() => new Map(images.map(image => [image.hash, image])), [images])
  const components = useMemo(() => ({
    pre({ children, ...props }: ComponentPropsWithoutRef<"pre"> & { "data-lang"?: string }) {
      const code = <pre {...props}>{children}</pre>
      if (props["data-lang"]?.toLowerCase() !== "mermaid" || !isValidElement<{ children?: ReactNode }>(children)) return code
      const text = children.props.children
      return typeof text === "string" ? <MermaidDiagram source={text} fallback={code} /> : code
    },
    code({ className, children, ...props }: ComponentPropsWithoutRef<"code">) {
      const grammar = className?.match(/\blanguage-(\S+)/)?.[1]
      const tokens = typeof children === "string" ? highlightCode(children, grammar) : undefined
      return <code className={className} {...props}>
        {tokens?.map((token, index) => renderCodeToken(token, index)) ?? children}
      </code>
    },
    img({ src, alt }: ComponentPropsWithoutRef<"img">) {
      const hash = src?.startsWith("helios-artifact:") ? src.slice("helios-artifact:".length) : undefined
      const match = hash ? imageMap.get(hash) : undefined
      if (hash && match) {
        return <ChatImage source={hash} alt={alt || match.name} attachment={match.mimeType} readAttachment={readAttachment} expandable />
      }
      return <span className="text-xs text-muted-foreground">{alt || "Image"}</span>
    },
  }), [imageMap, readAttachment])

  return <MarkdownSurface as="article" className={`${syntax.syntax} ${className}`} tabIndex={0} aria-label={label}>
    <Markdown components={components}>{markdown}</Markdown>
  </MarkdownSurface>
}
