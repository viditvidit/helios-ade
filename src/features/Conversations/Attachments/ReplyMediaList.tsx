import { Download04Icon, PlayIcon } from "@hugeicons/core-free-icons"
import { invoke } from "@tauri-apps/api/core"
import { memo, useEffect, useRef, useState } from "react"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { isReplyVideo, type ReplyImage, type ReplyMedia, type ReplyVideo } from "@/shared/replyMedia"
import { saveToDownloads } from "@/shared/saveToDownloads"
import type { WorkspaceRunner } from "@/shared/runner"
import { ChatImage } from "./ChatImage"
import { ImageGallery } from "./ImageGallery"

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

/** Loads the recording only once the user plays it. Native controls provide seeking, volume, and full screen. */
function ReplyVideoPlayer({ file, read }: { file: ReplyVideo; read?: Read }) {
  const [state, setState] = useState<"idle" | "loading" | "unavailable" | "unplayable">("idle")
  const [url, setUrl] = useState<string>()
  const disposed = useRef(false)
  useEffect(() => { disposed.current = false; return () => { disposed.current = true } }, [])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  const label = file.caption ?? file.name

  async function play() {
    if (!read) return
    setState("loading")
    try {
      // ponytail: the whole file is held in memory, which the 100 MiB limit bounds. Longer recordings would need ranged reads.
      const blob = await read(file.hash)
      if (!disposed.current) setUrl(URL.createObjectURL(new Blob([blob], { type: file.mimeType })))
    } catch { if (!disposed.current) setState("unavailable") }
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

/** Images and videos an agent attached to its reply with `helios_attach`. */
export const ReplyMediaList = memo(function ReplyMediaList({ files, read }: { files: ReplyMedia[]; read?: Read }) {
  const [selected, setSelected] = useState<number>()
  const [saving, setSaving] = useState<string>()
  const [notice, setNotice] = useState<{ text: string; path?: string; error?: true }>()
  if (!files.length) return null
  const images = files.filter((file): file is ReplyImage => !isReplyVideo(file))

  async function save(file: ReplyMedia) {
    if (!read || saving) return
    setSaving(file.hash)
    setNotice(undefined)
    try {
      const path = await saveToDownloads(fileName(file), new Blob([await read(file.hash)], { type: file.mimeType }))
      if (path) setNotice({ text: `Saved ${path.split(/[/\\]/).at(-1)} to Downloads`, path })
    } catch (error) {
      setNotice({ text: `Couldn’t save ${file.name}. ${error instanceof Error ? error.message : String(error)}`, error: true })
    } finally { setSaving(undefined) }
  }

  return <section aria-label="Images and videos in this reply" className="flex min-w-0 flex-col gap-2">
    <ul className={`grid gap-2 ${files.length > 1 ? "grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))]" : "max-w-xl"}`}>
      {files.map((file, index) => {
        const label = file.caption ?? file.name
        return <li key={`${file.hash}:${index}`} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border/30 bg-card">
          {/* Keep the media out of flow. An in-flow percentage height makes WebKit repeat layout at every flex ancestor, doubling the cost each level. */}
          <div className="relative aspect-video min-h-0 overflow-hidden bg-muted/40">
            <div className="absolute inset-0 grid place-items-center">
              {isReplyVideo(file) ? <ReplyVideoPlayer file={file} read={read} />
                : <ChatImage source={file.hash} alt={label} attachment={file.mimeType} readAttachment={read} thumbnail onOpen={() => setSelected(images.indexOf(file))} />}
            </div>
          </div>
          <div className="flex min-w-0 items-start gap-2 py-1 ps-3 pe-1">
            <p className="min-w-0 flex-1 py-1 text-xs wrap-anywhere text-muted-foreground" title={file.name}>{label}</p>
            <IconButton size="icon-xs" className="mt-0.5 text-muted-foreground" label={`Save ${file.name}`} title="Save to Downloads" disabled={!read || saving !== undefined} onClick={() => void save(file)}><Icon icon={Download04Icon} /></IconButton>
          </div>
        </li>
      })}
    </ul>
    {notice && <div role={notice.error ? "alert" : "status"} className={`flex min-w-0 items-center gap-2 text-xs ${notice.error ? "text-destructive" : "text-muted-foreground"}`}>
      <span className="min-w-0 truncate" title={notice.text}>{notice.text}</span>
      {notice.path && <Button type="button" size="xs" variant="ghost" onClick={() => void invoke("browser_reveal_download", { path: notice.path })
        .catch(error => setNotice({ text: String(error), error: true }))}>Show in Finder</Button>}
    </div>}
    <ImageGallery images={selected === undefined ? [] : images.map(file => ({ source: file.hash, alt: file.caption ?? file.name, attachment: file.mimeType, readAttachment: read }))} selected={selected} select={setSelected} />
  </section>
})
