import { isTauri } from "@tauri-apps/api/core"
import { useWorkspaceAccess } from "@/features/hub/workspace-access"
import { createContext, useContext, useEffect, useState } from "react"
import { isRasterImageData } from "@/shared/chat-images"

export const SourceImageContext = createContext<((path: string) => Promise<string>) | undefined>(undefined)
export const isImagePath = (path: string) => /\.(?:png|jpe?g|gif|webp)$/i.test(path)

export function ChatImage({ directory, source, alt, clipboard = false, thumbnail = false }: {
  directory?: string; source: string; alt: string; clipboard?: boolean; thumbnail?: boolean
}) {
  const readSourceImage = useContext(SourceImageContext)
  const { invoke } = useWorkspaceAccess()
  const embedded = isRasterImageData(source)
  const local = !embedded && (Boolean(readSourceImage) || Boolean(directory) && isTauri())
  const [preview, setPreview] = useState<{ source: string; directory?: string; url?: string }>()
  const [broken, setBroken] = useState<string>()
  useEffect(() => {
    if (!local) return
    let disposed = false
    let url: string | undefined
    if (readSourceImage) {
      void readSourceImage(source).then(image => {if (!disposed && isRasterImageData(image)) setPreview({source,directory,url:image})}).catch(() => {if (!disposed) setPreview({source,directory})})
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
  }, [directory, source, clipboard, local, invoke, readSourceImage])
  const current = preview?.source === source && preview.directory === directory ? preview : undefined
  const url = embedded ? source : current?.url
  if (url && broken !== url) return <img src={url} alt={alt} decoding="async"
    className={thumbnail ? "block size-full object-contain" : "block max-h-96 max-w-full rounded-md object-contain"} onError={() => setBroken(url)} />
  const label = local && !current ? `Loading ${alt}…` : `Image unavailable: ${alt}`
  return <span className={thumbnail ? "px-1 text-center text-xs text-muted-foreground" : "text-xs text-muted-foreground"} title={label}>
    {thumbnail ? <><span aria-hidden="true">{local && !current ? "Loading…" : "Unavailable"}</span><span className="sr-only">{label}</span></> : label}
  </span>
}
