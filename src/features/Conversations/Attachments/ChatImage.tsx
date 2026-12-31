import { Download04Icon } from "@hugeicons/core-free-icons"
import { isTauri } from "@tauri-apps/api/core"
import { useWorkspaceAccess } from "@/features/Hub"
import { createContext, useContext, useEffect, useRef, useState, type ComponentProps } from "react"
import { ActionIconButton } from "@/components/ActionIconButton"
import { isRasterImageData } from "@/shared/chatImages"
import { saveToDownloads } from "@/shared/saveToDownloads"
import { ImageStage, useImageZoom, ZoomControls, type ImageZoom } from "@/components/ImageStage"
import { PreviewDialogContent } from "@/components/PreviewDialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogTrigger } from "@/components/ui/dialog"
import type { ReplyVideo } from "@/shared/replyMedia"
import type { ChatAttachment } from "@/shared/chatAttachments"
import type { WorkspaceRunner } from "@/shared/runner"
import { dataUrlToBlob, downsampleImage, imageUrlCache, inlineMaxSide, thumbnailMaxSide, videoPoster } from "./imagePreview"

export const SourceImageContext = createContext<((path: string) => Promise<string>) | undefined>(undefined)
export const isImagePath = (path: string) => /\.(?:png|jpe?g|gif|webp)$/i.test(path)

const embeddedDownsampleBytes = 350_000

async function downsampleDataUrl(dataUrl: string, maxSide: number) {
  if (dataUrl.length <= embeddedDownsampleBytes || /^data:image\/gif/i.test(dataUrl)) return { url: dataUrl, objectUrl: false }
  const blob = dataUrlToBlob(dataUrl)
  if (!blob) return { url: dataUrl, objectUrl: false }
  const resized = await downsampleImage(blob, maxSide)
  if (resized === blob) return { url: dataUrl, objectUrl: false }
  return { url: URL.createObjectURL(resized), objectUrl: true }
}

export type ImageSource = Pick<ComponentProps<typeof ChatImage>, "directory" | "source" | "alt" | "clipboard" | "attachment" | "readAttachment">

const imageExtensions: Record<string, RegExp> = {
  "image/png": /\.png$/i, "image/jpeg": /\.jpe?g$/i, "image/gif": /\.gif$/i, "image/webp": /\.webp$/i,
}
const defaultImageExtension: Record<string, string> = {
  "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp",
}
const sniffImageMime = (data: Uint8Array) =>
  data[0] === 0x89 ? "image/png" : data[0] === 0xff ? "image/jpeg" : data[0] === 0x47 ? "image/gif" : "image/webp"

export function SaveChatImage({ image, name }: { image: ImageSource; name?: string }) {
  const sourceImage = useContext(SourceImageContext)
  const { invoke } = useWorkspaceAccess()
  const label = name ?? image.alt
  const canSave = Boolean(
    (image.attachment && image.readAttachment) ||
    isRasterImageData(image.source) ||
    sourceImage ||
    (image.directory && isTauri()),
  )
  if (!canSave) return null
  return <ActionIconButton icon={Download04Icon} label={`Save ${label} to Downloads`} done="Saved to Downloads" failed={`Couldn’t save ${label}`}
    action={async () => {
      let blob: Blob | undefined
      if (image.attachment && image.readAttachment) {
        blob = new Blob([await image.readAttachment(image.source)], { type: image.attachment })
      } else if (isRasterImageData(image.source)) {
        blob = dataUrlToBlob(image.source)
      } else if (sourceImage) {
        const dataUrl = await sourceImage(image.source)
        if (isRasterImageData(dataUrl)) blob = dataUrlToBlob(dataUrl)
      } else if (image.directory) {
        const bytes = await invoke<ArrayBuffer | number[]>("chat_image", { directory: image.directory, path: image.source, clipboard: image.clipboard })
        const data = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : Uint8Array.from(bytes)
        blob = new Blob([data], { type: sniffImageMime(data) })
      }
      if (!blob) throw new Error("Image unavailable")
      const ext = defaultImageExtension[blob.type] ?? ".png"
      const filename = imageExtensions[blob.type]?.test(label) ? label : label + ext
      await saveToDownloads(filename, blob)
    }} />
}

function ExpandedImage(image: ImageSource) {
  const zoom = useImageZoom()
  return <PreviewDialogContent title={image.alt} controls={<div className="flex items-center gap-1"><ZoomControls zoom={zoom} /><SaveChatImage image={image} /></div>}
    overlayClassName="animate-none!" className="animate-none!">
    <div className="grid size-full grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] place-items-center p-3"><ChatImage {...image} zoom={zoom} /></div>
  </PreviewDialogContent>
}

/** `zoom` shows the original in a stage that zooms and pans, filling a parent with a definite size. */
export function ChatImage({ directory, source, alt, clipboard = false, thumbnail = false, expandable = false, zoom, workspace = false, original = false, onOpen, onLoad, attachment, poster, readAttachment }: {
  directory?: string; source: string; alt: string; clipboard?: boolean; thumbnail?: boolean; expandable?: boolean
  zoom?: ImageZoom; workspace?: boolean; original?: boolean; onOpen?: () => void; onLoad?: ComponentProps<"img">["onLoad"]
  poster?: ReplyVideo["mimeType"]; attachment?: ChatAttachment["mimeType"]; readAttachment?: WorkspaceRunner["readAttachment"]
}) {
  const sourceImage = useContext(SourceImageContext)
  const readSourceImage = workspace ? undefined : sourceImage
  const { invoke } = useWorkspaceAccess()
  const embedded = isRasterImageData(source)
  const full = Boolean(zoom)
  const maxSide = full || workspace || original ? undefined : thumbnail ? thumbnailMaxSide : inlineMaxSide
  const downsampleEmbedded = embedded && Boolean(maxSide) && source.length > embeddedDownsampleBytes && !/^data:image\/gif/i.test(source)
  const local = downsampleEmbedded || (!embedded && (attachment || poster ? Boolean(readAttachment) : Boolean(readSourceImage) || Boolean(directory) && (workspace || isTauri())))
  const cacheKey = (attachment || poster) && readAttachment ? `att:${source}:${maxSide ?? "full"}` : undefined
  const cachedUrl = cacheKey ? imageUrlCache.peek(cacheKey) : undefined
  // An opened image shows its thumbnail at once, until the original has loaded.
  const placeholderUrl = full && cacheKey ? imageUrlCache.peek(`att:${source}:${thumbnailMaxSide}`) : undefined
  const eager = full || workspace || (embedded && !downsampleEmbedded) || Boolean(cachedUrl)
  const [near, setNear] = useState(eager)
  // Returning to a chat paints its cached images with the first frame.
  const [cached] = useState(Boolean(cachedUrl))
  const holder = useRef<HTMLSpanElement>(null)
  const [attempt, setAttempt] = useState(0)
  const [preview, setPreview] = useState<{ source: string; directory?: string; cacheKey?: string; attempt: number; url?: string }>()
  const [broken, setBroken] = useState<string>()
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    if (eager || near || !local) return
    const node = holder.current
    if (!node || typeof IntersectionObserver === "undefined") { setNear(true); return }
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      setNear(true)
      observer.disconnect()
    }, { rootMargin: "320px 0px" })
    observer.observe(node)
    return () => observer.disconnect()
  }, [eager, near, local])

  useEffect(() => {
    if (!local || (!eager && !near)) return
    let disposed = false
    let url: string | undefined
    if (downsampleEmbedded && maxSide) {
      void downsampleDataUrl(source, maxSide).then(result => {
        if (disposed) { if (result.objectUrl) URL.revokeObjectURL(result.url); return }
        if (result.objectUrl) url = result.url
        setPreview({ source, directory, cacheKey, attempt, url: result.url })
      })
      return () => { disposed = true; if (url) URL.revokeObjectURL(url) }
    }
    if ((attachment || poster) && readAttachment && cacheKey) {
      const handle = imageUrlCache.acquire(cacheKey, async signal => {
        if (poster) return videoPoster(() => readAttachment(source, signal), poster, signal)
        const raw = new Blob([await readAttachment(source)], { type: attachment })
        return maxSide ? downsampleImage(raw, maxSide) : raw
      }, { ephemeral: !maxSide, cancelWhenUnused: Boolean(poster) })
      void handle.promise.then(async resolved => {
        // Decode the original first, so replacing its thumbnail never shows an empty frame.
        if (!maxSide && resolved && !disposed) {
          const original = new Image()
          original.src = resolved
          await original.decode().catch(() => {})
        }
        if (!disposed && resolved) setPreview({ source, directory, cacheKey, attempt, url: resolved })
      }).catch(() => { if (!disposed) setPreview({ source, directory, cacheKey, attempt }) })
      return () => { disposed = true; handle.release() }
    }
    if (readSourceImage) {
      void readSourceImage(source).then(async image => {
        if (disposed) return
        if (!isRasterImageData(image)) { setPreview({ source, directory, cacheKey, attempt }); return }
        const result = maxSide ? await downsampleDataUrl(image, maxSide) : { url: image, objectUrl: false }
        if (disposed) { if (result.objectUrl) URL.revokeObjectURL(result.url); return }
        if (result.objectUrl) url = result.url
        setPreview({ source, directory, cacheKey, attempt, url: result.url })
      }).catch(() => { if (!disposed) setPreview({ source, directory, cacheKey, attempt }) })
      return () => { disposed = true; if (url) URL.revokeObjectURL(url) }
    }
    void invoke<ArrayBuffer | number[]>("chat_image", { directory, path: source, clipboard }).then(async bytes => {
      if (disposed) return
      // Tauri's IPC fallback can serialize raw bytes as an array on WebKit.
      const data = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : Uint8Array.from(bytes)
      const raw = new Blob([data], { type: sniffImageMime(data) })
      const blob = maxSide ? await downsampleImage(raw, maxSide) : raw
      if (disposed) return
      url = URL.createObjectURL(blob)
      setPreview({ source, directory, cacheKey, attempt, url })
    }).catch(() => {
      if (!disposed) setPreview({ source, directory, cacheKey, attempt })
    })
    return () => { disposed = true; if (url) URL.revokeObjectURL(url) }
  }, [directory, source, clipboard, local, eager, near, maxSide, downsampleEmbedded, cacheKey, attempt, invoke, readSourceImage, attachment, poster, readAttachment])

  const current = preview?.source === source && preview.directory === directory && preview.cacheKey === cacheKey && preview.attempt === attempt ? preview : undefined
  // Show the cached thumbnail only while the full-resolution load is still pending, never after it fails.
  const url = embedded && !downsampleEmbedded ? source : current ? current.url : cachedUrl ?? placeholderUrl
  if (url && broken !== url) {
    if (zoom) return <ImageStage zoom={zoom} src={url} alt={alt} label="Expanded image" onError={() => setBroken(url)} />
    // No `loading="lazy"`: the bytes are already local, and WebKit leaves a lazy image empty at first even when it is cached.
    const image = <img src={url} alt={alt} decoding={cached ? "sync" : "async"} onLoad={onLoad}
      className={thumbnail ? "block size-full object-contain" : workspace ? "block h-auto max-w-full object-contain" : "block max-h-96 max-w-full rounded-md object-contain"} onError={() => setBroken(url)} />
    if (onOpen) return <button type="button" aria-label={`Open ${alt}`} onClick={onOpen}
      className={thumbnail ? "size-full cursor-zoom-in overflow-hidden rounded-md" : "block max-w-full cursor-zoom-in rounded-md"}>{image}</button>
    return expandable ? <Dialog open={expanded} onOpenChange={setExpanded}>
      <DialogTrigger asChild><button type="button" aria-label={`Open ${alt}`}
        className={thumbnail ? "size-full cursor-zoom-in overflow-hidden rounded-md" : "block max-w-full cursor-zoom-in rounded-md"}>{image}</button></DialogTrigger>
      {expanded && <ExpandedImage directory={directory} source={source} alt={alt} clipboard={clipboard} attachment={attachment} readAttachment={readAttachment} />}
    </Dialog> : image
  }
  if (poster) return <span ref={holder} aria-hidden="true" className="size-full" />
  const loading = local && !current
  if (full && local && !loading) {
    return <div role="alert" className="flex flex-col items-center gap-2 px-3 text-center text-xs text-muted-foreground">
      <p>Couldn’t load {alt}.</p>
      <Button type="button" size="xs" variant="outline" onClick={() => { setBroken(undefined); setAttempt(count => count + 1) }}>Retry</Button>
    </div>
  }
  const label = loading ? `Loading ${alt}…` : `Image unavailable: ${alt}`
  return <span ref={holder} data-pending-gui={!thumbnail && near && loading ? "" : undefined}
    className={thumbnail ? "px-1 text-center text-xs text-muted-foreground" : "text-xs text-muted-foreground"}>
    {thumbnail ? <><span aria-hidden="true">{loading ? "Loading…" : "Unavailable"}</span><span className="sr-only">{label}</span></> : label}
  </span>
}
