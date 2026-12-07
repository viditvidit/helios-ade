import syntax from "@/shared/highlightCode.module.css"
import { useMemo } from "react"
import type { ComponentPropsWithoutRef } from "react"
import { Markdown } from "@tanstack/markdown/react"
import { markdownCodeComponents } from "@/components/CodeTokens"
import { MarkdownSurface } from "@/components/MarkdownSurface"
import { ChatImage } from "@/features/Conversations"
import type { WorkspaceRunner } from "@/shared/runner"
import type { ScratchpadImage } from "@/shared/scratchpads"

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
    ...markdownCodeComponents,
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
