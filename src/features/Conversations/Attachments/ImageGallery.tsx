import { ArrowLeft01Icon, ArrowRight01Icon, PlayIcon } from "@hugeicons/core-free-icons"
import { useRef, type ComponentProps, type ReactNode } from "react"
import { IconButton } from "@/components/IconButton"
import { useImageZoom, ZoomControls } from "@/components/ImageStage"
import { PreviewDialogContent } from "@/components/PreviewDialog"
import { Dialog } from "@/components/ui/dialog"
import { Icon } from "@/components/ui/icon"
import { ChatImage, SaveChatImage } from "./ChatImage"

/** An image, or a video shown by the given player. */
export type GalleryImage = Pick<ComponentProps<typeof ChatImage>, "source" | "alt" | "directory" | "clipboard" | "attachment" | "readAttachment"> & { video?: ReactNode }

export function ImageGallery({ images, selected, select, controls }: { images: GalleryImage[]; selected?: number; select: (index?: number) => void; controls?: ReactNode }) {
  const trigger = useRef<HTMLElement | null>(null)
  const image = selected === undefined ? undefined : images[selected]
  const zoom = useImageZoom()
  const show = (index?: number) => { zoom.fit(); select(index) }
  return <Dialog open={image !== undefined} onOpenChange={open => { if (!open) show(undefined) }}>
    {image && <PreviewDialogContent title={image.alt} controls={<div className="flex items-center gap-1">{!image.video && <ZoomControls zoom={zoom} />}{controls ?? (!image.video && <SaveChatImage key={selected} image={image} />)}</div>} overlayClassName="animate-none!" className="animate-none!"
      onOpenAutoFocus={event => {
        trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
        // A repeated Enter would press the first control, which is Save for a video.
        event.preventDefault()
        if (event.target instanceof HTMLElement) event.target.focus({ preventScroll: true })
      }}
      onCloseAutoFocus={event => { event.preventDefault(); trigger.current?.focus() }}
      onKeyDown={event => {
        // Arrow keys seek inside a focused video and pan a focused, zoomed image.
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.target instanceof HTMLVideoElement ||
          event.target instanceof Element && event.target.matches("[data-zoomed]")) return
        if (event.key === "ArrowLeft" && selected! > 0) { event.preventDefault(); show(selected! - 1) }
        if (event.key === "ArrowRight" && selected! < images.length - 1) { event.preventDefault(); show(selected! + 1) }
      }}>
      <div className="flex h-full min-w-0 flex-col gap-2 p-3">
        <div className="flex min-h-0 min-w-0 flex-1 items-center gap-2">
          {images.length > 1 && <IconButton label="Previous" disabled={selected === 0} onClick={() => show(selected! - 1)}><Icon icon={ArrowLeft01Icon} /></IconButton>}
          <div key={selected} className="relative min-w-0 flex-1 self-stretch"><div className="absolute inset-0 grid grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] place-items-center">
            {/* Load only the selected full-resolution image; cached thumbnails keep the strip instant. */}
            {image.video ?? <ChatImage {...image} zoom={zoom} />}
          </div></div>
          {images.length > 1 && <IconButton label="Next" disabled={selected === images.length - 1} onClick={() => show(selected! + 1)}><Icon icon={ArrowRight01Icon} /></IconButton>}
        </div>
        {images.length > 1 && <div className="mx-auto flex max-w-full shrink-0 gap-2 overflow-x-auto overscroll-contain p-1" role="group" aria-label="Choose an item">
          {images.map((item, index) => <button key={index} type="button" aria-label={`Show ${item.alt}`} aria-pressed={index === selected}
            onClick={() => show(index)} className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-md border border-border/30 bg-muted opacity-60 transition-opacity hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-pressed:border-foreground/60 aria-pressed:opacity-100">
            {item.video ? <Icon icon={PlayIcon} size={16} /> : <ChatImage {...item} thumbnail />}
          </button>)}
        </div>}
      </div>
    </PreviewDialogContent>}
  </Dialog>
}
