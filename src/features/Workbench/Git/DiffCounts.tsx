import type { Counts } from "./projectGit"
import type { FileChanges } from "@/shared/turnFileChanges"

export function DiffCounts({ additions, deletions, label, compact }: Counts & { label?: string; compact?: boolean }) {
  if (additions == null || deletions == null || !Number.isFinite(additions) || !Number.isFinite(deletions) || (compact && !additions && !deletions)) return null
  return <span className="inline-flex shrink-0 gap-[5px] font-mono text-[length:11px]/[1.4] font-semibold tabular-nums" role="group" aria-label={(label ? label + ": " : "") + additions + " additions, " + deletions + " deletions"}>
    {(!compact || additions > 0) && <span className="text-(--diff-additions)" aria-hidden="true">+{additions.toLocaleString()}</span>}
    {(!compact || deletions > 0) && <span className="text-(--diff-deletions)" aria-hidden="true">−{deletions.toLocaleString()}</span>}
  </span>
}

export function TurnDiffTotals({ files, compact, incomplete }: { files: readonly FileChanges[]; compact?: boolean; incomplete?: boolean }) {
  let additions = 0, deletions = 0, recorded = 0
  for (const file of files) {
    if (file.additions === undefined || file.deletions === undefined) continue
    additions += file.additions
    deletions += file.deletions
    recorded++
  }
  if (!recorded) return null
  return <span className="flex items-center gap-2">
    <DiffCounts additions={additions} deletions={deletions} compact={compact} />
    {(incomplete || recorded < files.length) && <span className="text-xs text-muted-foreground" title="Line counts are unavailable for some files.">partial</span>}
  </span>
}
