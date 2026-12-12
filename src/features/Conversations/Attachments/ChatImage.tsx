import { isTauri } from "@tauri-apps/api/core"
import { useWorkspaceAccess } from "@/features/Hub"
import { createContext, useContext, useEffect, useState } from "react"
import { isRasterImageData } from "@/shared/chatImages"
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import type { ChatAttachment } from "@/shared/chatAttachments"
import type { WorkspaceRunner } from "@/shared/runner"

export const SourceImageContext = createContext<((path: string) => Promise<string>) | undefined>(undefined)
export const isImagePath = (path: string) => /\.(?:png|jpe?g|gif|webp)$/i.test(path)

export function ChatImage({ directory, source, alt, clipboard = false, thumbnail = false, expandable = false, full = false, workspace = false, onOpen, attachment, readAttachment }: {
  directory?: string; source: string; alt: string; clipboard?: boolean; thumbnail?: boolean; expandable?: boolean
  full?: boolean; workspace?: boolean; onOpen?: () => void
  attachment?: ChatAttachment["mimeType"]; readAttachment?: WorkspaceRunner["readAttachment"]
}) {
  const sourceImage = useContext(SourceImageContext)
  const readSourceImage = workspace ? undefined : sourceImage
  const { invoke } = useWorkspaceAccess()
  const embedded = isRasterImageData(source)
  const local = !embedded && (attachment ? Boolean(readAttachment) : Boolean(readSourceImage) || Boolean(directory) && (workspace || isTauri()))
  const [preview, setPreview] = useState<{ source: string; directory?: string; url?: string }>()
  const [broken, setBroken] = useState<string>()
  useEffect(() => {
    if (!local) return
    let disposed = false
    let url: string | undefined
    if (attachment && readAttachment) {
      void readAttachment(source).then(blob => {
        if (disposed) return
        url = URL.createObjectURL(new Blob([blob], { type: attachment }))
        setPreview({ source, directory, url })
      }).catch(() => { if (!disposed) setPreview({ source, directory }) })
      return () => { disposed = true; if (url) URL.revokeObjectURL(url) }
    }
    if (readSourceImage) {
      void readSourceImage(source).then(image => {if (!disposed) setPreview({source,directory,url:isRasterImageData(image) ? image : undefined})}).catch(() => {if (!disposed) setPreview({source,directory})})
      return () => {disposed=true}
    }
    void invoke<ArrayBuffer | number[]>("chat_image", { directory, path: source, clipboard }).then(bytes => {
      if (disposed) return
      // Tauri's IPC fallback can serialize raw bytes as an array on WebKit.
      const data = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : Uint8Array.from(bytes)
      const type = data[0] === 0x89 ? "image/png" : data[0] === 0xff ? "image/jpeg" : data[0] === 0x47 ? "image/gif" : "image/webp"
      url = URL.createObjectURL(new Blob([data], { type }))
      setPreview({ source, directory, url })
    }).catch(() => {
      if (!disposed) setPreview({ source, directory })
    })
    return () => { disposed = true; if (url) URL.revokeObjectURL(url) }
  }, [directory, source, clipboard, local, invoke, readSourceImage, attachment, readAttachment])
  const current = preview?.source === source && preview.directory === directory ? preview : undefined
  const url = embedded ? source : current?.url
  if (url && broken !== url) {
    const image = <img src={url} alt={alt} decoding="async" loading="lazy"
      className={thumbnail ? "block size-full object-contain" : full ? "mx-auto block max-h-[65dvh] max-w-full object-contain" : workspace ? "block h-auto max-w-full object-contain" : "block max-h-96 max-w-full rounded-md object-contain"} onError={() => setBroken(url)} />
    if (onOpen) return <button type="button" aria-label={`Open ${alt}`} onClick={onOpen}
      className={thumbnail ? "size-full cursor-zoom-in overflow-hidden rounded-md" : "block max-w-full cursor-zoom-in rounded-md"}>{image}</button>
    return expandable ? <Dialog>
      <DialogTrigger asChild><button type="button" aria-label={`Open ${alt}`}
        className={thumbnail ? "size-full cursor-zoom-in overflow-hidden rounded-md" : "block max-w-full cursor-zoom-in rounded-md"}>{image}</button></DialogTrigger>
      <DialogContent aria-describedby={undefined} className="sm:max-w-[min(92vw,72rem)] bg-background">
        <DialogTitle className="truncate pr-8">{alt}</DialogTitle>
        <img src={url} alt={alt} className="mx-auto max-h-[78dvh] max-w-full object-contain" />
      </DialogContent>
    </Dialog> : image
  }
  const label = local && !current ? `Loading ${alt}…` : `Image unavailable: ${alt}`
  return <span className={thumbnail ? "px-1 text-center text-xs text-muted-foreground" : "text-xs text-muted-foreground"}>
    {thumbnail ? <><span aria-hidden="true">{local && !current ? "Loading…" : "Unavailable"}</span><span className="sr-only">{label}</span></> : label}
  </span>
}
