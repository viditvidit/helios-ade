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

export function TurnFiles({ segments, reviewChanges }: { segments: SavedTurn[]; reviewChanges?: (review: TurnReview) => void }) {
  const { files, pathCounts } = useMemo(() => {
    const pathCounts = new Map<string, number>()
    const files = segments.flatMap((turn, index) => {
      if (turn.error || turn.stopped || (turn.runState && turn.runState !== "completed")) return []
      return turnFileChanges(turn).map(file => {
        pathCounts.set(file.path, (pathCounts.get(file.path) ?? 0) + 1)
        return { ...file, turnId: turn.id, stage: index + 1 }
      })
    })
    return { files, pathCounts }
  }, [segments])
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
    if (node.firstElementChild) observer.observe(node.firstElementChild)
    return () => observer.disconnect()
  }, [measure])
  const first = files[0]
  if (!first) return null
  const combined = files.some(file => file.turnId !== first.turnId)
  function open({ turnId, path }: TurnReview) {
    reviewChanges?.({ turnId, path })
  }
  return <section aria-label="Files changed in this reply" className="min-w-0 rounded-xl border border-border/30 bg-(--settings-surface) p-2 text-sm">
    <div className="flex items-center justify-between gap-2 px-1.5 pb-1 text-muted-foreground">
      <span>{files.length} {combined ? "File Changes" : files.length === 1 ? "File Changed" : "Files Changed"}</span>
      {reviewChanges && <Button size="xs" variant="ghost" onClick={() => open(first)}>Review</Button>}
    </div>
    {/* Fade the list itself at the edges that have more rows, so no row shows through beneath the header. */}
    <div ref={watch} role="region" aria-label="Changed files" tabIndex={0} className="max-h-44 overflow-auto overscroll-contain focus:outline-none"
      style={{ maskImage: `linear-gradient(to bottom, ${edges.top ? "transparent, #000 22px" : "#000, #000"}, ${edges.bottom ? "#000 calc(100% - 22px), transparent" : "#000, #000"})` }}
      onScroll={event => measure(event.currentTarget)}>
    <ul>{files.map(file => {
      const stage = (pathCounts.get(file.path) ?? 0) > 1 ? `Stage ${file.stage}` : undefined
      return <li key={JSON.stringify([file.turnId, file.path])}>
        <button type="button" disabled={!reviewChanges} title={file.path} aria-label={`Review diff for ${file.path}${stage ? `, ${stage}` : ""}`} onClick={() => open(file)}
          className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-muted focus-visible:outline-ring">
          <FileTypeIcon path={file.path} />
          <span className="min-w-0 flex-1 truncate">{fileName(file.path)}</span>
          {stage && <span className="shrink-0 text-xs text-muted-foreground">{stage}</span>}
          <DiffCounts additions={file.additions} deletions={file.deletions} compact />
        </button>
      </li>
    })}</ul>
    </div>
  </section>
}
