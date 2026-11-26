import { useEffect, useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import type { SavedTurn } from "@/shared/hub"
import type { WorkspaceRunner } from "@/shared/runner"
import { turnFileChanges, type FileChanges } from "@/shared/turnFileChanges"
import { FileDiff } from "../Files/FileDiff"

type PatchReader = WorkspaceRunner["readTurnPatch"]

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
  if (error) return <p className="wrap-anywhere px-3 py-2 text-xs text-destructive" role="alert">{error} <Button size="xs" variant="ghost" onClick={() => setAttempt(a => a + 1)}>Retry</Button></p>
  if (hash && readPatch && patch === undefined) return <p className="px-3 py-2 text-xs text-muted-foreground" role="status">Loading diff…</p>
  const patches = patch === undefined ? file.patches : [patch]
  if (!patches?.length) return <p className="px-3 py-2 text-xs text-muted-foreground">{file.patch ? "Connect to the hub to load this recorded diff." : "No text diff was recorded for this file."}</p>
  return <div className="min-h-0 flex-1 overflow-auto bg-background">
    {patches.map((text, i) => <div key={i}>
      {patches.length > 1 && <p className="px-3 py-1 text-xs text-muted-foreground">Edit {i + 1} of {patches.length}</p>}
      <FileDiff directory="" path={file.path} revision={{ stage: "unstaged", reportedPatch: text }} />
    </div>)}
  </div>
}

export function TurnChanges({ turn, path, readPatch, selectFile, showCheckout }: {
  turn?: SavedTurn
  path: string
  readPatch?: PatchReader
  selectFile: (path: string) => void
  showCheckout: () => void
}) {
  const files = useMemo(() => turn ? turnFileChanges(turn) : [], [turn])
  const file = files.find(entry => entry.path === path)
  return <section className="flex min-h-0 flex-1 flex-col" aria-label="Changes in this reply">
    <div className="flex items-center justify-between gap-2 px-3 py-2">
      <h2 className="text-sm font-medium">Changes in this reply</h2>
      <Button variant="ghost" size="xs" onClick={showCheckout}>Checkout changes</Button>
    </div>
    {file && turn ? <>
      <label className="flex min-w-0 items-center gap-2 border-b border-border/30 px-3 pb-2 text-xs">
        <span className="text-muted-foreground">File</span>
        <select aria-label="Changed file" className="min-w-0 flex-1 rounded-md bg-card p-1.5" value={path} onChange={event => selectFile(event.target.value)}>
          {files.map(entry => <option key={entry.path} value={entry.path}>{entry.path}</option>)}
        </select>
      </label>
      <RecordedDiff key={JSON.stringify([turn.id, file.path, file.patch?.hash])} file={file} readPatch={readPatch} />
    </> : <p className="px-3 py-2 text-xs text-muted-foreground">This file’s recorded changes are unavailable.</p>}
  </section>
}
