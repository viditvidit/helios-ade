import { useCallback, useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { DiffCounts, TurnDiffTotals, FileTypeIcon, fileName } from "@/features/Workbench"
import type { TurnReview } from "@/features/Sessions"
import type { SavedTurn } from "@/shared/hub"
import { turnFileChanges } from "@/shared/turnFileChanges"

export function TurnChangeCounts({ turn, checkout }: { turn: SavedTurn; checkout?: string }) {
  const files = useMemo(() => turnFileChanges(turn, checkout), [turn, checkout])
  return <TurnDiffTotals files={files} />
}

export function TurnFiles({ turn, reviewChanges }: { turn: SavedTurn; reviewChanges?: (review: TurnReview) => void }) {
  const files = useMemo(() => turnFileChanges(turn), [turn])
  const [edges, setEdges] = useState({ top: false, bottom: false })
  const measure = useCallback((node: HTMLElement) => {
    const next = { top: node.scrollTop > 1, bottom: node.scrollHeight - node.clientHeight - node.scrollTop > 1 }
    setEdges(current => current.top === next.top && current.bottom === next.bottom ? current : next)
  }, [])
  // Fade only while the list overflows; the observer also catches width changes that rewrap rows.
  const watch = useCallback((node: HTMLDivElement | null) => {
    if (!node) return
    measure(node)
    const observer = new ResizeObserver(() => measure(node))
    observer.observe(node)
    return () => observer.disconnect()
  }, [measure])
  if (!files.length) return null
  function open(path: string) {
    reviewChanges?.({ turnId: turn.id, path })
  }
  return <section aria-label="Files changed in this reply" className="min-w-0 rounded-xl border border-border/30 bg-(--settings-surface) p-2 text-sm">
    <div className="flex items-center justify-between gap-2 px-1.5 pb-1 text-muted-foreground">
      <span>{files.length} {files.length === 1 ? "File" : "Files"} Changed</span>
      {reviewChanges && <Button size="xs" variant="ghost" onClick={() => open(files[0].path)}>Review</Button>}
    </div>
    {/* Fade the list itself at the edges that have more rows, so no row shows through beneath the header. */}
    <div ref={watch} role="region" aria-label="Changed files" tabIndex={0} className="max-h-44 overflow-auto overscroll-contain focus:outline-none"
      style={{ maskImage: `linear-gradient(to bottom, ${edges.top ? "transparent, #000 22px" : "#000, #000"}, ${edges.bottom ? "#000 calc(100% - 22px), transparent" : "#000, #000"})` }}
      onScroll={event => measure(event.currentTarget)}>
    <ul>{files.map(file => <li key={file.path}>
      <button type="button" disabled={!reviewChanges} title={file.path} aria-label={`Review diff for ${file.path}`} onClick={() => open(file.path)}
        className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-muted focus-visible:outline-ring">
        <FileTypeIcon path={file.path} />
        <span className="min-w-0 flex-1 truncate">{fileName(file.path)}</span>
        <DiffCounts additions={file.additions} deletions={file.deletions} compact />
      </button>
    </li>)}</ul>
    </div>
  </section>
}
