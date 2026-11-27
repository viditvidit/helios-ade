import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import type { TurnReview } from "@/features/Sessions"
import type { WorkspaceRunner } from "@/shared/runner"
import type { FileChanges } from "@/shared/turnFileChanges"
import { FileDiff } from "../Files/FileDiff"
import { FileTypeIcon } from "../Files/FileTypeIcon"
import { DiffCounts } from "./DiffCounts"

type PatchReader = WorkspaceRunner["readTurnPatch"]

export function RecordedDiff({ file, readPatch }: { file: FileChanges; readPatch?: PatchReader }) {
  const [patch, setPatch] = useState<string>()
  const [error, setError] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  const { runId, hash } = file.patch ?? {}
  useEffect(() => {
    if (!hash || !runId || !readPatch) return
    let current = true
    setError(undefined)
    setPatch(undefined)
    void readPatch(runId, hash).then(text => { if (current) setPatch(text) },
      err => { if (current) setError(String(err)) })
    return () => { current = false }
  }, [runId, hash, readPatch, attempt])
  if (error) return <p className="wrap-anywhere px-3 py-2 text-xs text-destructive" role="alert">{error} <Button size="xs" variant="ghost" onClick={() => setAttempt(a => a + 1)}>Retry</Button></p>
  if (hash && readPatch && patch === undefined) return <p className="px-3 py-2 text-xs text-muted-foreground" role="status">Loading diff…</p>
  const patches = patch === undefined ? file.patches : [patch]
  if (!patches?.length) return <p className="px-3 py-2 text-xs text-muted-foreground">{file.patch ? "Connect to the hub to load this recorded diff." : "No text diff was recorded for this file."}</p>
  return <div className="min-w-0 bg-background">
    {patches.map((text, i) => <div key={i}>
      {patches.length > 1 && <p className="px-3 py-1 text-xs text-muted-foreground">Edit {i + 1} of {patches.length}</p>}
      <FileDiff wrap directory="" path={file.path} revision={{ stage: "unstaged", reportedPatch: text }} />
    </div>)}
  </div>
}

function VisibleDiff({ children }: { children: React.ReactNode }) {
  const placeholder = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!placeholder.current || visible) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setVisible(true)
    }, { root: placeholder.current.closest("[data-review-scroll]"), rootMargin: "320px" })
    observer.observe(placeholder.current)
    return () => observer.disconnect()
  }, [visible])
  return visible ? children : <div ref={placeholder} className="min-h-20" />
}

export function ReviewFileList({ files, review, renderDiff, empty }: {
  files: FileChanges[]
  review?: TurnReview
  renderDiff: (file: FileChanges) => React.ReactNode
  empty: string
}) {
  const viewport = useRef<HTMLDivElement>(null)
  const available = files.some(file => file.path === review?.path)
  useLayoutEffect(() => {
    if (!review) return
    const pane = viewport.current
    const target = pane?.querySelector<HTMLElement>(`[data-file-path="${CSS.escape(review.path)}"]`)
    if (!pane || !target) return
    const jump = () => { pane.scrollTop = target.offsetTop }
    jump()
    // Earlier patch loads can move the target. Give scrolling back on the first user gesture.
    const observer = new ResizeObserver(jump)
    observer.observe(pane.firstElementChild!)
    const stop = () => observer.disconnect()
    const gestures = ["wheel", "touchstart", "pointerdown", "keydown"]
    for (const event of gestures) pane.addEventListener(event, stop, { passive: true })
    return () => {
      stop()
      for (const event of gestures) pane.removeEventListener(event, stop)
    }
  }, [review, available])

  return <div ref={viewport} data-review-scroll className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain">
      <div>{files.map(file => <section key={file.path} data-file-path={file.path} aria-label={file.path}>
        <header className="sticky -top-px z-10 flex min-w-0 items-center gap-2 border-b border-border/30 bg-(--settings-surface) px-3 py-2 text-xs">
          <FileTypeIcon path={file.path} />
          <bdi dir="ltr" className="min-w-0 wrap-anywhere">{file.path}</bdi>
          <DiffCounts additions={file.additions} deletions={file.deletions} compact />
        </header>
        <VisibleDiff>{renderDiff(file)}</VisibleDiff>
      </section>)}</div>
      {!files.length && <p className="px-3 py-2 text-xs text-muted-foreground">{empty}</p>}
  </div>
}
