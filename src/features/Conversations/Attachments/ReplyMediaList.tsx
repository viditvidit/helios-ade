import { Download04Icon, PlayIcon } from "@hugeicons/core-free-icons"
import { memo, useContext, useEffect, useEffectEvent, useRef, useState } from "react"
import { ActionIconButton } from "@/components/ActionIconButton"
import { useImageZoom, ZoomControls } from "@/components/ImageStage"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { usePreference } from "@/shared/PreferencesProvider"
import { isReplyVideo, type ReplyMedia, type ReplyVideo } from "@/shared/replyMedia"
import { saveToDownloads } from "@/shared/saveToDownloads"
import { WorkspaceAccessContext } from "@/features/Hub"
import type { SidebarImage } from "@/features/Sessions"
import type { WorkspaceRunner } from "@/shared/runner"
import { ChatImage, SaveChatImage, SourceImageContext } from "./ChatImage"
import { ImageGallery } from "./ImageGallery"
import { OpenMedia } from "./mediaContext"

type Read = WorkspaceRunner["readAttachment"]
const extensions: Record<ReplyMedia["mimeType"], RegExp> = {
  "image/png": /\.png$/i, "image/jpeg": /\.jpe?g$/i, "image/gif": /\.gif$/i, "image/webp": /\.webp$/i,
  "video/mp4": /\.(?:mp4|m4v)$/i, "video/quicktime": /\.mov$/i, "video/webm": /\.webm$/i,
}
const defaultExtension: Record<ReplyMedia["mimeType"], string> = {
  "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp",
  "video/mp4": ".mp4", "video/quicktime": ".mov", "video/webm": ".webm",
}
const sizeLabel = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`

const fileName = (file: ReplyMedia) => extensions[file.mimeType].test(file.name) ? file.name : file.name + defaultExtension[file.mimeType]

/** Loads the recording only once the user plays it, or at once with `start`. Native controls provide seeking, volume, and full screen. */
function ReplyVideoPlayer({ file, read, start }: { file: ReplyVideo; read?: Read; start: boolean }) {
  const [state, setState] = useState<"idle" | "loading" | "unavailable" | "unplayable">("idle")
  const [url, setUrl] = useState<string>()
  const load = useRef<AbortController>(undefined)
  // Leaving the video stops a download that can be 100 MiB.
  useEffect(() => () => load.current?.abort(), [])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  const startOnOpen = useEffectEvent(() => { if (start) void play() })
  useEffect(() => startOnOpen(), [])
  const label = file.caption ?? file.name

  async function play() {
    if (!read) return
    setState("loading")
    load.current?.abort()
    const { signal } = load.current = new AbortController()
    try {
      // ponytail: the whole file is held in memory, which the 100 MiB limit bounds. Longer recordings would need ranged reads.
      const blob = await read(file.hash, signal)
      if (!signal.aborted) setUrl(URL.createObjectURL(new Blob([blob], { type: file.mimeType })))
    } catch { if (!signal.aborted) setState("unavailable") }
  }

  if (url && state !== "unplayable") return <video src={url} controls autoPlay playsInline aria-label={label} className="size-full bg-black object-contain" onError={() => setState("unplayable")} />
  return <div className="flex flex-col items-center gap-2 px-3 text-center text-xs text-muted-foreground">
    {state === "unplayable" ? <p role="alert">This video can’t play here. Save it to open it in another app.</p> : <>
      <Button type="button" size="sm" variant="outline" disabled={!read || state === "loading"} aria-label={`Play ${label}`} onClick={() => void play()}>
        <Icon icon={PlayIcon} />{state === "loading" ? "Loading…" : state === "unavailable" ? "Try again" : "Play"}
      </Button>
      {state === "unavailable" ? <p role="alert">Video unavailable</p> : <span>{sizeLabel(file.size)}</span>}
    </>}
  </div>
}

// Thumbnails share one height and take the closest of these shapes, so a tall page or wide strip never leaves empty bars.
const ratios = [16 / 9, 4 / 3, 1, 3 / 4]
const closestRatio = (ratio: number) => ratios.reduce((best, item) => Math.abs(Math.log(item / ratio)) < Math.abs(Math.log(best / ratio)) ? item : best)
// Returning to a chat lays out its thumbnails at their measured shape instead of resizing them after they load.
const measured = new Map<string, number>()

function SaveMedia({ file, read }: { file: ReplyMedia; read: NonNullable<Read> }) {
  return <ActionIconButton icon={Download04Icon} label={`Save ${file.name} to Downloads`} done="Saved to Downloads" failed={`Couldn’t save ${file.name}`}
    action={async () => saveToDownloads(fileName(file), new Blob([await read(file.hash)], { type: file.mimeType }))} />
}

function MediaCard({ file, read, open }: { file: ReplyMedia; read?: Read; open: () => void }) {
  const [ratio, setRatio] = useState(isReplyVideo(file) ? 16 / 9 : measured.get(file.hash) ?? 4 / 3)
  const label = file.caption ?? file.name
  // Keep the media out of flow. An in-flow percentage height makes WebKit repeat layout at every flex ancestor, doubling the cost each level.
  return <li className="relative h-32 max-w-full overflow-hidden rounded-lg border border-border/30 bg-muted/40" style={{ width: `${8 * ratio}rem` }}>
    <div className="absolute inset-0 grid place-items-center [&_img]:object-cover [&_img]:object-top">
      {isReplyVideo(file) ? <Button type="button" size="icon" variant="outline" className="rounded-full" disabled={!read} aria-label={`Play ${label}`} onClick={open}><Icon icon={PlayIcon} /></Button>
        : <ChatImage source={file.hash} alt={label} attachment={file.mimeType} readAttachment={read} thumbnail onOpen={open}
          onLoad={({ currentTarget: image }) => {
            if (!image.naturalWidth || !image.naturalHeight) return
            const shape = closestRatio(image.naturalWidth / image.naturalHeight)
            measured.set(file.hash, shape)
            setRatio(shape)
          }} />}
    </div>
  </li>
}

/** One attached image or video in a right-sidebar tab. */
export function ReplyMediaPane({ file, image, read }: { file?: ReplyMedia; image?: SidebarImage; read?: Read }) {
  const label = file ? file.caption ?? file.name : image!.alt
  const zoom = useImageZoom()
  const video = Boolean(file && isReplyVideo(file))
  const content = file
    ? isReplyVideo(file) ? <ReplyVideoPlayer file={file} read={read} start={false} />
      : <ChatImage source={file.hash} alt={label} attachment={file.mimeType} readAttachment={read} zoom={zoom} />
    : <ChatImage source={image!.source} alt={image!.alt} directory={image!.directory} clipboard={image!.clipboard} zoom={zoom} />
  let pane = <div className="flex min-h-0 flex-1 flex-col">
    <div className="flex shrink-0 items-center gap-1 border-b border-border/30 px-3 py-1.5">
      <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={label}>{label}</p>
      {!video && <ZoomControls zoom={zoom} />}
      {file && read ? <SaveMedia file={file} read={read} /> : image && <SaveChatImage image={image} />}
    </div>
    <div className="relative min-h-0 flex-1">
      <div className="absolute inset-3 grid grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] place-items-center">
        {content}
      </div>
    </div>
  </div>
  if (image?.readSourceImage) pane = <SourceImageContext.Provider value={image.readSourceImage}>{pane}</SourceImageContext.Provider>
  if (image?.access) pane = <WorkspaceAccessContext.Provider value={image.access}>{pane}</WorkspaceAccessContext.Provider>
  return pane
}

/** Images and videos an agent attached to its reply with `helios_attach`. */
export const ReplyMediaList = memo(function ReplyMediaList({ files, read }: { files: ReplyMedia[]; read?: Read }) {
  const [selected, setSelected] = useState<number>()
  // A video starts by itself only when its own card opened the gallery.
  const [opened, setOpened] = useState<number>()
  const openInSidebar = useContext(OpenMedia)
  const sidebar = usePreference(state => state.preferences.replyMediaOpenIn === "sidebar")
  if (!files.length) return null
  const current = selected === undefined ? undefined : files[selected]

  return <section aria-label="Images and videos in this reply" className="min-w-0">
    <ul className="flex flex-wrap gap-2">
      {files.map((file, index) => <MediaCard key={`${file.hash}:${index}`} file={file} read={read} open={() => {
        if (sidebar && openInSidebar) return openInSidebar({ file })
        setOpened(index)
        setSelected(index)
      }} />)}
    </ul>
    <ImageGallery selected={selected} select={setSelected}
      images={selected === undefined ? [] : files.map((file, index) => ({
        source: file.hash, alt: file.caption ?? file.name,
        ...isReplyVideo(file) ? { video: <ReplyVideoPlayer file={file} read={read} start={index === opened} /> } : { attachment: file.mimeType, readAttachment: read },
      }))}
      controls={current && read && <SaveMedia key={selected} file={current} read={read} />} />
  </section>
})
