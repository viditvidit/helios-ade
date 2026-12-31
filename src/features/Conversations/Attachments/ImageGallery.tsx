import { ArrowLeft01Icon, ArrowRight01Icon, Download04Icon, PlayIcon } from "@hugeicons/core-free-icons"
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react"
import { ActionIconButton } from "@/components/ActionIconButton"
import { IconButton } from "@/components/IconButton"
import { useImageZoom, ZoomControls } from "@/components/ImageStage"
import { PreviewDialogContent } from "@/components/PreviewDialog"
import { Dialog } from "@/components/ui/dialog"
import { Icon } from "@/components/ui/icon"
import { WorkspaceAccessContext } from "@/features/Hub"
import type { SidebarMedia } from "@/features/Sessions"
import { isReplyVideo, type ReplyMedia } from "@/shared/replyMedia"
import type { WorkspaceRunner } from "@/shared/runner"
import { saveToDownloads } from "@/shared/saveToDownloads"
import { ChatImage, SaveChatImage, SourceImageContext } from "./ChatImage"
import { ReplyVideoPlayer } from "./ReplyVideoPlayer"

type Read = WorkspaceRunner["readAttachment"]
const extensions: Record<ReplyMedia["mimeType"], RegExp> = {
  "image/png": /\.png$/i, "image/jpeg": /\.jpe?g$/i, "image/gif": /\.gif$/i, "image/webp": /\.webp$/i,
  "video/mp4": /\.(?:mp4|m4v)$/i, "video/quicktime": /\.mov$/i, "video/webm": /\.webm$/i,
}
const defaultExtension: Record<ReplyMedia["mimeType"], string> = {
  "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp",
  "video/mp4": ".mp4", "video/quicktime": ".mov", "video/webm": ".webm",
}
const fileName = (file: ReplyMedia) => extensions[file.mimeType].test(file.name) ? file.name : file.name + defaultExtension[file.mimeType]

function SaveMedia({ file, read }: { file: ReplyMedia; read: NonNullable<Read> }) {
  return <ActionIconButton icon={Download04Icon} label={`Save ${file.name} to Downloads`} done="Saved to Downloads" failed={`Couldn’t save ${file.name}`}
    action={async () => saveToDownloads(fileName(file), new Blob([await read(file.hash)], { type: file.mimeType }))} />
}

type GalleryProps = { items: SidebarMedia[]; selected: number; select: (index: number) => void; read?: Read }
const mediaLabel = ({ file, image }: SidebarMedia) => file ? file.caption ?? file.name : image.alt

function MediaStrip({ items, selected, select, read }: GalleryProps) {
  const active = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    active.current?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [selected])
  if (items.length < 2) return null
  return <div className="mx-auto flex max-w-full shrink-0 items-center gap-1" role="group" aria-label="Choose an item">
    <IconButton label="Previous" disabled={selected === 0} onClick={() => select(selected - 1)}><Icon icon={ArrowLeft01Icon} /></IconButton>
    <div className="flex min-w-0 gap-1.5 overflow-x-auto overscroll-contain p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {items.map((item, index) => {
        const { file, image } = item
        return <button key={index} ref={index === selected ? active : undefined} type="button" aria-label={`Show ${mediaLabel(item)}`}
          aria-pressed={index === selected} onClick={() => select(index)}
          className="relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-md border border-border/30 bg-muted opacity-60 transition-opacity hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-pressed:border-foreground aria-pressed:opacity-100 [&_img]:absolute [&_img]:inset-0 [&_img]:object-cover">
          {image ? <ChatImage {...image} thumbnail />
            : isReplyVideo(file) ? <>
              <ChatImage source={file.hash} alt="" poster={file.mimeType} readAttachment={read} thumbnail />
              <span className="absolute grid size-4 place-items-center rounded-full bg-card/90"><Icon icon={PlayIcon} size={10} /></span>
            </> : <ChatImage source={file.hash} alt="" attachment={file.mimeType} readAttachment={read} thumbnail />}
        </button>
      })}
    </div>
    <IconButton label="Next" disabled={selected === items.length - 1} onClick={() => select(selected + 1)}><Icon icon={ArrowRight01Icon} /></IconButton>
  </div>
}

/** The dialog and workbench share selection, keyboard handling, and a single active player. */
export function ReplyMediaPane({ items, selected, select, read, dialog = false }: GalleryProps & { dialog?: boolean }) {
  const [startOnOpen, setStartOnOpen] = useState(dialog)
  const trigger = useRef<HTMLElement | null>(null)
  const pane = useRef<HTMLDivElement>(null)
  const toggle = useRef<() => void>(null)
  const zoom = useImageZoom()
  const current = items[selected]
  const { file, image } = current
  const label = mediaLabel(current)
  const video = file && isReplyVideo(file)
  useLayoutEffect(() => {
    if (!dialog) pane.current?.focus({ preventScroll: true })
  }, [current, dialog])

  function show(index: number) {
    // Keep shortcuts in the viewer when the focused video or navigation button disappears.
    pane.current?.focus({ preventScroll: true })
    if (index === selected) return
    setStartOnOpen(false)
    zoom.fit()
    select(index)
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return
    if (event.key === " " && toggle.current && !(event.target instanceof HTMLButtonElement)) {
      event.preventDefault()
      if (!event.repeat) toggle.current()
      return
    }
    if (items.length < 2 || event.target instanceof Element && event.target.matches("[data-zoomed]")) return
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
    event.preventDefault()
    const next = selected + (event.key === "ArrowLeft" ? -1 : 1)
    if (next >= 0 && next < items.length) show(next)
  }

  const controls = <div className="flex items-center gap-1">
    {!video && <ZoomControls zoom={zoom} />}
    {file && read ? <SaveMedia key={selected} file={file} read={read} /> : image && <SaveChatImage key={selected} image={image} />}
  </div>
  const content = <div className="flex h-full min-w-0 flex-col gap-2 p-3">
    <div className="relative min-h-0 flex-1">
      <div key={selected} tabIndex={-1} className="absolute inset-0 grid grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] place-items-center outline-none">
        {image ? <ChatImage {...image} zoom={zoom} />
          : video ? <ReplyVideoPlayer ref={toggle} file={file} read={read} start={startOnOpen} />
          : <ChatImage source={file.hash} alt={label} attachment={file.mimeType} readAttachment={read} zoom={zoom} />}
      </div>
    </div>
    <MediaStrip items={items} selected={selected} select={show} read={read} />
  </div>
  let view = dialog ? <PreviewDialogContent ref={pane} title={label} controls={controls} overlayClassName="animate-none!" className="animate-none!"
    onOpenAutoFocus={event => {
      trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      event.preventDefault()
      if (event.target instanceof HTMLElement) event.target.focus({ preventScroll: true })
    }}
    onCloseAutoFocus={event => { event.preventDefault(); trigger.current?.focus() }}
    onKeyDownCapture={onKeyDown}>{content}</PreviewDialogContent>
    : <div ref={pane} tabIndex={-1} onKeyDownCapture={onKeyDown} className="flex min-h-0 flex-1 flex-col outline-none">
      <div className="flex shrink-0 items-center gap-1 border-b border-border/30 px-3 py-1.5">
        <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={label}>{label}</p>
        {controls}
      </div>
      <div className="min-h-0 flex-1">{content}</div>
    </div>
  const source = items.find(item => item.image)?.image
  if (source?.readSourceImage) view = <SourceImageContext.Provider value={source.readSourceImage}>{view}</SourceImageContext.Provider>
  if (source?.access) view = <WorkspaceAccessContext.Provider value={source.access}>{view}</WorkspaceAccessContext.Provider>
  return view
}

export function ImageGallery({ items, selected, select, read }: {
  items: SidebarMedia[]; selected?: number; select: (index?: number) => void; read?: Read
}) {
  const open = selected !== undefined && Boolean(items[selected])
  return <Dialog open={open} onOpenChange={visible => { if (!visible) select(undefined) }}>
    {open && <ReplyMediaPane items={items} selected={selected} select={select} read={read} dialog />}
  </Dialog>
}
