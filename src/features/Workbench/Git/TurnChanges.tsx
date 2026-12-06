import { startTransition, useEffect, useLayoutEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import type { TurnReview } from "@/features/Sessions"
import type { WorkspaceRunner } from "@/shared/runner"
import type { FileChanges } from "@/shared/turnFileChanges"
import { ReviewDiff } from "./ReviewFind"
import { CopyButton } from "@/components/CopyButton"
import { IconButton } from "@/components/IconButton"
import { Icon } from "@/components/ui/icon"
import { ArrowRight01Icon, ArrowUpRight01Icon } from "@hugeicons/core-free-icons"
import { FileTypeIcon } from "../Files/FileTypeIcon"
import { DiffCounts } from "./DiffCounts"
import { WorkspaceAccessContext } from "@/features/Hub"
import type { WorkspaceAccess } from "@/shared/hosts"
import { OpenInEditor } from "../Files/OpenInEditor"
import { inferDevicePlatform, isInsideDevicePath, looksAbsoluteDevicePath } from "@/shared/devicePaths"

/** A review path relative to its checkout, or undefined when an absolute path lies outside it. */
function checkoutPath(path: string, directory: string) {
  if (!looksAbsoluteDevicePath(path)) return path
  const platform = inferDevicePlatform(directory)
  if (!isInsideDevicePath(directory, path, platform)) return undefined
  // The checkout's own spelling is the prefix; a Windows path may differ from it in case, not length.
  return path.slice(directory.replace(platform === "win32" ? /[\\/]+$/ : /\/+$/, "").length + 1)
}

type PatchReader = WorkspaceRunner["readTurnPatch"]

export function RecordedDiff({ file, readPatch, wrap, order }: { wrap: boolean; order: number; file: FileChanges; readPatch?: PatchReader }) {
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
  if (!patches?.length) return <p className="px-3 py-2 text-xs text-muted-foreground">{file.patch ? "Connect to the hub to load this recorded diff." : "This file was edited, but the agent did not report its text diff."}</p>
  return <div className="min-w-0 bg-background">
    {patches.map((text, i) => <div key={i}>
      {patches.length > 1 && <p className="px-3 py-1 text-xs text-muted-foreground">Edit {i + 1} of {patches.length}</p>}
      <ReviewDiff wrap={wrap} order={order} part={i} directory="" path={file.path} revision={{ stage: "unstaged", reportedPatch: text }} />
    </div>)}
  </div>
}

function VisibleDiff({ children, force }: { force: boolean; children: React.ReactNode }) {
  const placeholder = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!placeholder.current || visible) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        observer.disconnect()
        // Parsing and highlighting a patch should yield to input while scrolling.
        startTransition(() => setVisible(true))
      }
    }, { root: placeholder.current.closest("[data-review-scroll]"), rootMargin: "320px 0px" })
    observer.observe(placeholder.current)
    return () => observer.disconnect()
  }, [visible, force])
  return visible || force ? children : <div ref={placeholder} className="min-h-20" />
}

export function ReviewFileList({ files, review, renderDiff, empty, expanded, finding, checkout, openFile }: {
  files: FileChanges[]
  /** The checkout the files belong to, for opening them in an editor. */
  checkout?: { directory: string; access: WorkspaceAccess }
  openFile?: (path: string) => void
  review?: TurnReview
  expanded: boolean
  finding: boolean
  renderDiff: (file: FileChanges, index: number) => React.ReactNode
  empty: string
}) {
  const viewport = useRef<HTMLDivElement>(null)
  const [exceptions, setExceptions] = useState<Set<string>>(() => new Set())
  const available = files.some(file => file.path === review?.path)
  useLayoutEffect(() => {
    if (!review || finding) return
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
  }, [review, available, finding])

  return <div ref={viewport} data-review-scroll className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain">
      <div>{files.map((file, index) => {
        const open = finding || expanded !== exceptions.has(file.path)
        return <section key={file.path} data-file-path={file.path} aria-label={file.path} className="border-b border-border/30">
          <header className={`group/file sticky top-0 z-10 flex min-w-0 select-none items-center gap-1.5 bg-(--settings-surface) px-2 py-1.5 text-xs ${open ? "border-b border-border/30" : ""}`}>
            <IconButton label={(open ? "Collapse " : "Expand ") + file.path} size="icon-xs" aria-expanded={open} disabled={finding}
              onClick={() => setExceptions(current => {
                const next = new Set(current)
                if (next.has(file.path)) next.delete(file.path)
                else next.add(file.path)
                return next
              })}><Icon icon={ArrowRight01Icon} size={12} className={open ? "rotate-90" : undefined} /></IconButton>
            <FileTypeIcon path={file.path} />
            {/* Agents can report absolute paths; inside the checkout, show the path relative to it. */}
            <bdi dir="ltr" className="min-w-0 wrap-anywhere">{(checkout && checkoutPath(file.path, checkout.directory)) || file.path}</bdi>
            <DiffCounts additions={file.additions} deletions={file.deletions} compact />
            <span className="opacity-0 group-hover/file:opacity-100 group-focus-within/file:opacity-100"><CopyButton content="file path" text={file.path} /></span>
            {checkout && openFile && checkoutPath(file.path, checkout.directory) !== undefined && <IconButton className="opacity-0 group-hover/file:opacity-100 group-focus-within/file:opacity-100" label={`Open ${file.path}`} title="Open file" size="icon-xs" onClick={() => openFile(checkoutPath(file.path, checkout.directory)!)}><Icon icon={ArrowUpRight01Icon} size={14} /></IconButton>}
            {checkout && checkoutPath(file.path, checkout.directory) !== undefined && <span className="flex items-center opacity-0 group-hover/file:opacity-100 group-focus-within/file:opacity-100 has-[[role=alert]]:opacity-100">
              <WorkspaceAccessContext.Provider value={checkout.access}><OpenInEditor compact directory={checkout.directory} path={checkoutPath(file.path, checkout.directory)!} /></WorkspaceAccessContext.Provider>
            </span>}
          </header>
          {open && <VisibleDiff force={finding}>{renderDiff(file, index)}</VisibleDiff>}
        </section>
      })}</div>
      {!files.length && <p className="px-3 py-2 text-xs text-muted-foreground">{empty}</p>}
  </div>
}
