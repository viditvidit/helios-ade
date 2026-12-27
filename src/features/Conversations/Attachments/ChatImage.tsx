import { isTauri } from "@tauri-apps/api/core"
import { useWorkspaceAccess } from "@/features/Hub"
import { createContext, useContext, useEffect, useRef, useState, type ComponentProps } from "react"
import { isRasterImageData } from "@/shared/chatImages"
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import type { ChatAttachment } from "@/shared/chatAttachments"
import type { WorkspaceRunner } from "@/shared/runner"
import { dataUrlToBlob, downsampleImage, imageUrlCache, inlineMaxSide, thumbnailMaxSide } from "./imagePreview"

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

export function ChatImage({ directory, source, alt, clipboard = false, thumbnail = false, expandable = false, full = false, workspace = false, original = false, onOpen, onLoad, attachment, readAttachment }: {
  directory?: string; source: string; alt: string; clipboard?: boolean; thumbnail?: boolean; expandable?: boolean
  full?: boolean; workspace?: boolean; original?: boolean; onOpen?: () => void; onLoad?: ComponentProps<"img">["onLoad"]
  attachment?: ChatAttachment["mimeType"]; readAttachment?: WorkspaceRunner["readAttachment"]
}) {
  const sourceImage = useContext(SourceImageContext)
  const readSourceImage = workspace ? undefined : sourceImage
  const { invoke } = useWorkspaceAccess()
  const embedded = isRasterImageData(source)
  const maxSide = full || workspace || original ? undefined : thumbnail ? thumbnailMaxSide : inlineMaxSide
  const downsampleEmbedded = embedded && Boolean(maxSide) && source.length > embeddedDownsampleBytes && !/^data:image\/gif/i.test(source)
  const local = downsampleEmbedded || (!embedded && (attachment ? Boolean(readAttachment) : Boolean(readSourceImage) || Boolean(directory) && (workspace || isTauri())))
  const cacheKey = attachment && readAttachment ? `att:${source}:${maxSide ?? "full"}` : undefined
  const cachedUrl = cacheKey ? imageUrlCache.peek(cacheKey) : undefined
  // An opened image shows its thumbnail at once, until the original has loaded.
  const placeholderUrl = full && cacheKey ? imageUrlCache.peek(`att:${source}:${thumbnailMaxSide}`) : undefined
  const eager = full || workspace || (embedded && !downsampleEmbedded) || Boolean(cachedUrl)
  const [near, setNear] = useState(eager)
  const holder = useRef<HTMLSpanElement>(null)
  const [preview, setPreview] = useState<{ source: string; directory?: string; cacheKey?: string; url?: string }>()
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
        setPreview({ source, directory, cacheKey, url: result.url })
      })
      return () => { disposed = true; if (url) URL.revokeObjectURL(url) }
    }
    if (attachment && readAttachment && cacheKey) {
      const handle = imageUrlCache.acquire(cacheKey, async () => {
        const raw = new Blob([await readAttachment(source)], { type: attachment })
        return maxSide ? downsampleImage(raw, maxSide) : raw
      }, { ephemeral: !maxSide })
      void handle.promise.then(resolved => {
        if (!disposed && resolved) setPreview({ source, directory, cacheKey, url: resolved })
      }).catch(() => { if (!disposed) setPreview({ source, directory, cacheKey }) })
      return () => { disposed = true; handle.release() }
    }
    if (readSourceImage) {
      void readSourceImage(source).then(async image => {
        if (disposed) return
        if (!isRasterImageData(image)) { setPreview({ source, directory, cacheKey }); return }
        const result = maxSide ? await downsampleDataUrl(image, maxSide) : { url: image, objectUrl: false }
        if (disposed) { if (result.objectUrl) URL.revokeObjectURL(result.url); return }
        if (result.objectUrl) url = result.url
        setPreview({ source, directory, cacheKey, url: result.url })
      }).catch(() => { if (!disposed) setPreview({ source, directory, cacheKey }) })
      return () => { disposed = true; if (url) URL.revokeObjectURL(url) }
    }
    void invoke<ArrayBuffer | number[]>("chat_image", { directory, path: source, clipboard }).then(async bytes => {
      if (disposed) return
      // Tauri's IPC fallback can serialize raw bytes as an array on WebKit.
      const data = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : Uint8Array.from(bytes)
      const type = data[0] === 0x89 ? "image/png" : data[0] === 0xff ? "image/jpeg" : data[0] === 0x47 ? "image/gif" : "image/webp"
      const raw = new Blob([data], { type })
      const blob = maxSide ? await downsampleImage(raw, maxSide) : raw
      if (disposed) return
      url = URL.createObjectURL(blob)
      setPreview({ source, directory, cacheKey, url })
    }).catch(() => {
      if (!disposed) setPreview({ source, directory, cacheKey })
    })
    return () => { disposed = true; if (url) URL.revokeObjectURL(url) }
  }, [directory, source, clipboard, local, eager, near, maxSide, downsampleEmbedded, cacheKey, invoke, readSourceImage, attachment, readAttachment])

  const current = preview?.source === source && preview.directory === directory && preview.cacheKey === cacheKey ? preview : undefined
  const url = embedded && !downsampleEmbedded ? source : current?.url ?? cachedUrl ?? placeholderUrl
  if (url && broken !== url) {
    const image = <img src={url} alt={alt} decoding="async" loading="lazy" onLoad={onLoad}
      className={thumbnail ? "block size-full object-contain" : full ? "mx-auto block max-h-[min(65dvh,calc(78dvh-6rem))] max-w-full object-contain" : workspace ? "block h-auto max-w-full object-contain" : "block max-h-96 max-w-full rounded-md object-contain"} onError={() => setBroken(url)} />
    if (onOpen) return <button type="button" aria-label={`Open ${alt}`} onClick={onOpen}
      className={thumbnail ? "size-full cursor-zoom-in overflow-hidden rounded-md" : "block max-w-full cursor-zoom-in rounded-md"}>{image}</button>
    return expandable ? <Dialog open={expanded} onOpenChange={setExpanded}>
      <DialogTrigger asChild><button type="button" aria-label={`Open ${alt}`}
        className={thumbnail ? "size-full cursor-zoom-in overflow-hidden rounded-md" : "block max-w-full cursor-zoom-in rounded-md"}>{image}</button></DialogTrigger>
      <DialogContent aria-describedby={undefined} overlayClassName="animate-none!" className="animate-none! sm:max-w-[min(92vw,72rem)] bg-background">
        <DialogTitle className="truncate pr-8">{alt}</DialogTitle>
        {expanded && <ChatImage directory={directory} source={source} alt={alt} clipboard={clipboard} attachment={attachment} readAttachment={readAttachment} full />}
      </DialogContent>
    </Dialog> : image
  }
  const loading = local && !current
  const label = loading ? `Loading ${alt}…` : `Image unavailable: ${alt}`
  return <span ref={holder} data-pending-gui={!thumbnail && near && loading ? "" : undefined}
    className={thumbnail ? "px-1 text-center text-xs text-muted-foreground" : "text-xs text-muted-foreground"}>
    {thumbnail ? <><span aria-hidden="true">{loading ? "Loading…" : "Unavailable"}</span><span className="sr-only">{label}</span></> : label}
  </span>
}
