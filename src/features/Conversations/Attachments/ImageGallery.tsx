import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons"
import { useRef, type ComponentProps } from "react"
import { IconButton } from "@/components/IconButton"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Icon } from "@/components/ui/icon"
import { ChatImage } from "./ChatImage"

export type GalleryImage = Pick<ComponentProps<typeof ChatImage>, "source" | "alt" | "directory" | "clipboard" | "attachment" | "readAttachment">

export function ImageGallery({ images, selected, select }: { images: GalleryImage[]; selected?: number; select: (index?: number) => void }) {
  const trigger = useRef<HTMLElement | null>(null)
  const image = selected === undefined ? undefined : images[selected]
  return <Dialog open={image !== undefined} onOpenChange={open => { if (!open) select(undefined) }}>
    {image && <DialogContent aria-describedby={undefined} className="sm:max-w-[min(92vw,72rem)] bg-background"
      onOpenAutoFocus={() => { trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null }}
      onCloseAutoFocus={event => { event.preventDefault(); trigger.current?.focus() }}
      onKeyDown={event => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
        if (event.key === "ArrowLeft" && selected! > 0) { event.preventDefault(); select(selected! - 1) }
        if (event.key === "ArrowRight" && selected! < images.length - 1) { event.preventDefault(); select(selected! + 1) }
      }}>
      <DialogTitle className="truncate pe-8">{image.alt}</DialogTitle>
      <div className="flex min-w-0 items-center gap-2">
        {images.length > 1 && <IconButton label="Previous image" disabled={selected === 0} onClick={() => select(selected! - 1)}><Icon icon={ArrowLeft01Icon} /></IconButton>}
        <div className="grid h-[65dvh] min-w-0 flex-1 place-items-center">
          {/* Every image stays mounted so switching never refetches or collapses the stage. */}
          {images.map((item, index) => <div key={index} hidden={index !== selected} className="col-start-1 row-start-1 grid size-full place-items-center"><ChatImage {...item} full /></div>)}
        </div>
        {images.length > 1 && <IconButton label="Next image" disabled={selected === images.length - 1} onClick={() => select(selected! + 1)}><Icon icon={ArrowRight01Icon} /></IconButton>}
      </div>
      {images.length > 1 && <div className="mx-auto flex max-w-full gap-2 overflow-x-auto overscroll-contain p-1" aria-label="Choose an image">
        {images.map((item, index) => <button key={index} type="button" aria-label={`Show ${item.alt}`} aria-pressed={index === selected}
          onClick={() => select(index)} className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-md border border-border/30 bg-muted opacity-60 transition-opacity hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-pressed:border-foreground/60 aria-pressed:opacity-100">
          <ChatImage {...item} thumbnail />
        </button>)}
      </div>}
    </DialogContent>}
  </Dialog>
}
