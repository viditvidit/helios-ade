import { useEffect, useMemo, useRef, useState } from "react"
import { Note01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import type { WorkspaceRunner } from "@/shared/runner"
import type { ScratchpadBoard, ScratchpadImage } from "@/shared/scratchpads"
import { boardImageDataUrl, boardSvg, type SnapshotTheme } from "./boardSnapshot"

export function ScratchpadThumbnail({ board, markdown, images, theme, readAttachment }: {
  board: ScratchpadBoard
  markdown: string
  images: ScratchpadImage[]
  theme: SnapshotTheme
  readAttachment?: WorkspaceRunner["readAttachment"]
}) {
  const preview = useRef<HTMLDivElement>(null)
  const [imageData, setImageData] = useState(() => new Map<string, string>())
  useEffect(() => {
    if (!preview.current || !readAttachment || !images.length) return
    const hashes = new Set(board.nodes.flatMap(node => node.kind === "image" ? [node.hash] : []))
    const boardImages = images.filter(image => hashes.has(image.hash))
    if (!boardImages.length) return

    let cancelled = false
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      observer.disconnect()
      void Promise.allSettled(boardImages.map(async image => [
        image.hash,
        await boardImageDataUrl(await readAttachment(image.hash), image.mimeType, 640),
      ] as const)).then(results => {
        if (!cancelled) setImageData(new Map(results.flatMap(result => result.status === "fulfilled" ? [result.value] : [])))
      })
    }, { rootMargin: "160px" })
    observer.observe(preview.current)
    return () => { cancelled = true; observer.disconnect() }
  }, [board, images, readAttachment])

  // The current board already includes local edits. PNG snapshots are saved independently for agent context.
  const previewImage = useMemo(() => {
    const drawn = boardSvg(board, null, theme, imageData)
    return drawn ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(drawn.svg)}` : undefined
  }, [board, theme, imageData])
  if (previewImage) {
    return <div ref={preview} className="relative aspect-[16/10] w-full overflow-hidden rounded-lg border border-border/30 bg-background">
      {/* Out of flow, because a percentage height in a box without a set height makes WebKit repeat layout at every flex ancestor. */}
      <img src={previewImage} alt="" draggable={false} loading="lazy" decoding="async" className="absolute inset-0 size-full object-contain p-2" />
    </div>
  }

  const notePreview = markdown.trim()
  if (notePreview) {
    return <div className="relative aspect-[16/10] w-full overflow-hidden rounded-lg border border-border/30 bg-background p-3">
      <p className="line-clamp-5 text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">{notePreview}</p>
    </div>
  }

  return <div className="relative flex aspect-[16/10] w-full flex-col items-center justify-center gap-1.5 overflow-hidden rounded-lg border border-border/30 bg-background [background-image:radial-gradient(color-mix(in_srgb,var(--border)_75%,transparent)_1px,transparent_1px)] [background-size:14px_14px]">
    <Icon icon={Note01Icon} size={18} className="text-muted-foreground/50" />
    <span className="text-[length:11px] text-muted-foreground/70">Empty board</span>
  </div>
}
