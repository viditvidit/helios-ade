import { PlayIcon } from "@hugeicons/core-free-icons"
import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState, type Ref } from "react"
import { Icon } from "@/components/ui/icon"
import type { ReplyVideo } from "@/shared/replyMedia"
import type { WorkspaceRunner } from "@/shared/runner"
import { ChatImage } from "./ChatImage"
import { imageUrlCache, thumbnailMaxSide } from "./imagePreview"

export function ReplyVideoPlayer({ file, read, start, ref }: {
  file: ReplyVideo; read?: WorkspaceRunner["readAttachment"]; start: boolean; ref: Ref<() => void>
}) {
  const player = useRef<HTMLVideoElement>(null)
  const [state, setState] = useState<"idle" | "loading" | "unavailable" | "unplayable">("idle")
  const [url, setUrl] = useState<string>()
  const load = useRef<AbortController>(undefined)
  // Leaving the video stops a download that can be 100 MiB.
  useEffect(() => () => load.current?.abort(), [])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  const startOnOpen = useEffectEvent(() => { if (start) void play() })
  useEffect(() => startOnOpen(), [])
  const label = file.caption ?? file.name

  useImperativeHandle(ref, () => () => {
    const video = player.current
    if (video) {
      if (video.paused) void video.play().catch(() => {})
      else video.pause()
    } else if (state === "idle" || state === "unavailable") void play()
  })

  async function play() {
    if (!read) return
    setState("loading")
    load.current?.abort()
    const { signal } = load.current = new AbortController()
    try {
      const blob = await read(file.hash, signal)
      if (!signal.aborted) setUrl(URL.createObjectURL(new Blob([blob], { type: file.mimeType })))
    } catch { if (!signal.aborted) setState("unavailable") }
  }

  if (state === "unplayable") return <p role="alert" className="px-3 text-center text-xs text-muted-foreground">This video can’t play here. Save it to open it in another app.</p>
  if (url) return <video ref={player} src={url} controls autoPlay playsInline aria-label={label}
    poster={imageUrlCache.peek(`att:${file.hash}:${thumbnailMaxSide}`)}
    className="max-h-full max-w-full rounded-sm" onError={() => setState("unplayable")} />
  return <button type="button" disabled={!read || state === "loading"} aria-label={`Play ${label}`}
    className="relative grid size-full grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] place-items-center rounded-md focus-visible:outline-2 focus-visible:outline-ring [&_img]:h-auto [&_img]:max-h-full [&_img]:w-auto [&_img]:rounded-sm"
    onClick={event => { event.currentTarget.parentElement?.focus({ preventScroll: true }); void play() }}>
    <ChatImage source={file.hash} alt="" poster={file.mimeType} readAttachment={read} thumbnail />
    <span className="absolute flex items-center gap-1 rounded-full border border-border/30 bg-card/90 p-3 text-sm text-foreground">
      <Icon icon={PlayIcon} size={20} />
      {state === "loading" ? "Loading…" : state === "unavailable" && <span role="alert">Video unavailable. Try again</span>}
    </span>
  </button>
}
