import { useEffect, useMemo, useState } from "react"
import { ArrowRight01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { FileTypeIcon, fileName } from "@/features/Workbench"
import { FileDiff } from "@/features/Workbench"
import { ActivityRow } from "./TranscriptActivity"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Button } from "@/components/ui/button"
import type { SavedTurn } from "@/shared/hub"
import type { WorkspaceRunner } from "@/shared/runner"
import { turnFileChanges, type FileChanges } from "./turnFileChanges"

type PatchReader = WorkspaceRunner["readTurnPatch"]

function Counts({ additions, deletions }: { additions?: number; deletions?: number }) {
  if (additions === undefined || deletions === undefined) return null
  return <span className="flex shrink-0 gap-2 font-mono text-xs tabular-nums" aria-label={`${additions} additions, ${deletions} deletions`}>
    <span className="text-[var(--diff-additions)]">+{additions}</span>
    <span className="text-[var(--diff-deletions)]">−{deletions}</span>
  </span>
}

function RecordedDiff({ file, readPatch }: { file: FileChanges; readPatch?: PatchReader }) {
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
  if (error) return <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive" role="alert">{error} <Button size="xs" variant="ghost" onClick={() => setAttempt(a => a + 1)}>Retry</Button></p>
  if (hash && readPatch && patch === undefined) return <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive" role="status">Loading diff…</p>
  const patches = patch === undefined ? file.patches : [patch]
  if (!patches?.length) return <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive">No text diff was recorded for this file.</p>
  return <div className="max-h-80 overflow-auto bg-background">
    {patches.map((text, i) => <div key={i}>
      {patches.length > 1 && <p className="px-3 py-1 text-xs text-muted-foreground">Edit {i + 1} of {patches.length}</p>}
      <FileDiff directory="" path={file.path} revision={{ stage: "unstaged", reportedPatch: text }} />
    </div>)}
  </div>
}

function TotalCounts({ files, showUnavailable }: { files: FileChanges[]; showUnavailable?: boolean }) {
  let additions = 0, deletions = 0, recorded = 0
  for (const file of files) {
    if (file.additions === undefined || file.deletions === undefined) continue
    additions += file.additions
    deletions += file.deletions
    recorded++
  }
  if (!recorded) return showUnavailable ? <span className="text-xs text-muted-foreground">Line totals unavailable</span> : null
  return <span className="flex items-center gap-2">
    <Counts additions={additions} deletions={deletions} />
    {recorded < files.length && <span className="text-xs text-muted-foreground" title={`Line counts recorded for ${recorded} of ${files.length} files`}>partial</span>}
  </span>
}

export function TurnChangeCounts({ turn, checkout }: { turn: SavedTurn; checkout?: string }) {
  const files = useMemo(() => turnFileChanges(turn, checkout), [turn, checkout])
  return <TotalCounts files={files} />
}

export function TurnFiles({ turn, readPatch }: { turn: SavedTurn; readPatch?: PatchReader }) {
  const files = useMemo(() => turnFileChanges(turn), [turn])
  if (!files.length) return null
  return <Collapsible className="min-w-0 overflow-hidden rounded-lg border border-border/30 bg-card px-2 py-1">
    <CollapsibleTrigger asChild><ActivityRow label={`${files.length} ${files.length === 1 ? "file" : "files"} changed`} trailing={<TotalCounts files={files} showUnavailable />} /></CollapsibleTrigger>
    <CollapsibleContent><ul>
      {files.map(file => {
        const name = fileName(file.path)
        const directory = file.path.slice(0, file.path.length - name.length)
        return <li key={file.path}><Collapsible>
          <CollapsibleTrigger className="group/file flex w-full items-center gap-2 rounded-sm px-2 py-2 text-left text-xs hover:bg-muted focus-visible:outline-ring" aria-label={`Diff for ${file.path}`}>
            <Icon icon={ArrowRight01Icon} size={12} className="shrink-0 text-muted-foreground group-data-[state=open]/file:rotate-90" />
            <FileTypeIcon path={file.path} />
            <span className="min-w-0 flex-1 wrap-anywhere"><span className="text-muted-foreground">{directory}</span>{name}</span>
            <Counts {...file} />
          </CollapsibleTrigger>
          <CollapsibleContent><RecordedDiff file={file} readPatch={readPatch} /></CollapsibleContent>
        </Collapsible></li>
      })}
    </ul></CollapsibleContent>
  </Collapsible>
}
