import { useCallback, useEffect, useRef, useState } from "react"
import { isTauri } from "@tauri-apps/api/core"
import { listen, type UnlistenFn } from "@tauri-apps/api/event"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import type { HtmlOutput } from "@/shared/htmlOutputs"
import type { WorkspaceRunner } from "@/shared/runner"
import { htmlOutputBackdrop, htmlOutputControl, trackHtmlOutput } from "./htmlOutputViewer"

type Viewer = { id: string; abort: AbortController; close: () => void; unlisten?: UnlistenFn }
let activeViewer: Viewer | undefined

function dispose(viewer: Viewer) {
  if (activeViewer === viewer) activeViewer = undefined
  viewer.abort.abort()
  viewer.unlisten?.()
  void htmlOutputControl(viewer.id, { kind: "close" }).catch(() => {})
}

const inlineHeight = 320

export function HtmlOutputCard({ runId, output, read }: {
  runId: string; output: HtmlOutput; read?: WorkspaceRunner["readHtmlOutput"]
}) {
  const current = useRef<Viewer>(undefined)
  const card = useRef<HTMLElement>(null)
  const openButton = useRef<HTMLButtonElement>(null)
  const [slot, setSlot] = useState<HTMLDivElement | null>(null)
  const [ready, setReady] = useState(false)
  const [opening, setOpening] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [error, setError] = useState("")
  const available = Boolean(read && isTauri() && /mac/i.test(navigator.platform))

  const close = useCallback((focus = false) => {
    const viewer = current.current
    if (!viewer) return
    current.current = undefined
    dispose(viewer)
    setOpening(false)
    setReady(false)
    setExpanded(false)
    if (focus) requestAnimationFrame(() => openButton.current?.focus())
  }, [])

  const report = useCallback((failure: unknown) => {
    close()
    setError(failure instanceof Error ? failure.message : String(failure))
  }, [close])

  useEffect(() => () => {
    const viewer = current.current
    if (viewer) dispose(viewer)
    current.current = undefined
  }, [])

  useEffect(() => {
    if (!ready || !slot || !current.current) return
    return trackHtmlOutput(current.current.id, slot, report)
  }, [ready, slot, report])

  useEffect(() => {
    if (!ready) return
    const closeFromMenu = () => close(true)
    window.addEventListener("helios-close-html-output", closeFromMenu)
    return () => window.removeEventListener("helios-close-html-output", closeFromMenu)
  }, [ready, close])

  async function open() {
    if (!read || !available) return
    activeViewer?.close()
    const viewer: Viewer = { id: crypto.randomUUID(), abort: new AbortController(), close }
    activeViewer = viewer
    current.current = viewer
    setError("")
    setOpening(true)
    try {
      const unlisten = await listen<[string, string | null]>("helios-html-output", ({ payload: [id, status] }) => {
        if (id !== viewer.id || current.current !== viewer) return
        if (status === null) { setOpening(false); setReady(true) }
        else report(status)
      })
      if (viewer.abort.signal.aborted) { unlisten(); return }
      viewer.unlisten = unlisten
      const html = await read(runId, output.id, viewer.abort.signal)
      if (viewer.abort.signal.aborted) return
      const width = Math.max(1, (card.current?.clientWidth ?? 2) - 2)
      await htmlOutputControl(viewer.id, { kind: "open", html, frame: { left: 0, top: 0, width, height: inlineHeight } })
    } catch (failure) {
      if (!viewer.abort.signal.aborted) report(failure)
    }
  }

  const previewSlot = (className: string) => <div ref={setSlot} className={className} tabIndex={0}
    aria-label="Interactive HTML viewer" aria-description="Press Enter to interact. Press Command W to close."
    onKeyDown={event => {
      if (event.key !== "Enter" || !current.current) return
      event.preventDefault()
      void htmlOutputControl(current.current.id, { kind: "focus" }).catch(report)
    }} />

  return <section ref={card} aria-label={output.title} className="min-w-0 overflow-hidden rounded-xl border bg-card text-card-foreground">
    <div className="flex flex-wrap items-start justify-between gap-2 px-3 py-2.5">
      <div className="min-w-0 flex-1 basis-40">
        <h3 className="wrap-anywhere text-sm font-medium">{output.title}</h3>
        <p className="wrap-anywhere whitespace-pre-wrap text-xs text-muted-foreground">{output.fallbackText}</p>
      </div>
      {available && <div className="flex shrink-0 items-center gap-1">
        {ready && <Button type="button" size="sm" variant="ghost" onClick={() => setExpanded(true)}>Expand</Button>}
        {ready || opening
          ? <Button type="button" size="sm" variant="ghost" onClick={() => close(true)}>Close</Button>
          : <Button ref={openButton} type="button" size="sm" variant="outline" onClick={() => void open()}>{error ? "Retry" : "Open"}</Button>}
      </div>}
    </div>
    {!available && <p className="px-3 pb-2 text-xs text-muted-foreground">Interactive viewing requires the macOS desktop app and a connected hub.</p>}
    {opening && <p role="status" className="px-3 pb-2 text-xs text-muted-foreground">Opening interactive HTML…</p>}
    {error && <p role="alert" className="px-3 pb-2 text-xs text-destructive">{error}</p>}
    {ready && !expanded && previewSlot("h-80 border-t")}
    {ready && <Dialog open={expanded} onOpenChange={setExpanded}>
      <DialogContent data-html-output-dialog="" overlayClassName={htmlOutputBackdrop} onCloseAutoFocus={event => {
        event.preventDefault()
        card.current?.querySelector("button")?.focus()
      }} className="flex h-[min(80vh,850px)] w-[min(90vw,1200px)] max-w-none flex-col sm:max-w-none">
        <DialogTitle className="me-8 truncate">{output.title}</DialogTitle>
        {expanded && previewSlot("min-h-0 flex-1 overflow-hidden rounded-lg border")}
      </DialogContent>
    </Dialog>}
  </section>
}
