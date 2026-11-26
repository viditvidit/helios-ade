import { useMemo } from "react"
import { Button } from "@/components/ui/button"
import { DiffCounts, FileTypeIcon, fileName } from "@/features/Workbench"
import type { TurnReview } from "@/features/Sessions"
import type { SavedTurn } from "@/shared/hub"
import { turnFileChanges } from "@/shared/turnFileChanges"

export function TurnChangeCounts({ turn, checkout }: { turn: SavedTurn; checkout?: string }) {
  const files = useMemo(() => turnFileChanges(turn, checkout), [turn, checkout])
  let additions = 0, deletions = 0, recorded = 0
  for (const file of files) {
    if (file.additions === undefined || file.deletions === undefined) continue
    additions += file.additions
    deletions += file.deletions
    recorded++
  }
  if (!recorded) return null
  return <span className="flex items-center gap-2">
    <DiffCounts additions={additions} deletions={deletions} />
    {recorded < files.length && <span className="text-xs text-muted-foreground" title={`Line counts recorded for ${recorded} of ${files.length} files`}>partial</span>}
  </span>
}

export function TurnFiles({ turn, reviewChanges }: { turn: SavedTurn; reviewChanges?: (review: TurnReview) => void }) {
  const files = useMemo(() => turnFileChanges(turn), [turn])
  if (!files.length) return null
  function open(path: string) {
    reviewChanges?.({ turnId: turn.id, path })
  }
  return <section aria-label="Files changed in this reply" className="min-w-0 rounded-xl border border-border/30 bg-card p-2 text-sm">
    <div className="flex items-center justify-between gap-2 px-1.5 pb-1 text-muted-foreground">
      <span>{files.length} {files.length === 1 ? "File" : "Files"} Changed</span>
      {reviewChanges && <Button size="xs" variant="ghost" onClick={() => open(files[0].path)}>Review</Button>}
    </div>
    <ul>{files.map(file => <li key={file.path}>
      <button type="button" disabled={!reviewChanges} title={file.path} aria-label={`Review diff for ${file.path}`} onClick={() => open(file.path)}
        className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-muted focus-visible:outline-ring">
        <FileTypeIcon path={file.path} />
        <span className="min-w-0 flex-1 truncate">{fileName(file.path)}</span>
        <DiffCounts additions={file.additions} deletions={file.deletions} compact />
      </button>
    </li>)}</ul>
  </section>
}
