import { useEffect, useState } from "react"
import { ModelPicker } from "@/components/ModelPicker"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { modelRunsOn } from "@/shared/devices"
import type { WorkspaceComputer } from "@/shared/hosts"
import type { WorkspaceRunner } from "@/shared/runner"

export function DelegationDialog({ runner, directory, threadId, computerId, modelId, task, open, close, complete, restoreFocus }: {
  runner: WorkspaceRunner
  directory: string
  threadId: string
  computerId: string
  modelId?: string
  task: string
  open: boolean
  close: () => void
  complete: () => void
  restoreFocus: () => void
}) {
  const [id, setId] = useState(() => crypto.randomUUID())
  const [computer, setComputer] = useState<WorkspaceComputer>()
  const [model, setModel] = useState(modelId)
  const [prompt, setPrompt] = useState(task)
  const [worktree, setWorktree] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(true)
  const models = (runner.models ?? []).filter(entry => modelRunsOn(entry.id, computerId))
  const selected = models.find(entry => entry.id === model)?.id
  const available = computer?.available && (computer.kind === "local" || computer.kind === "device" && Boolean(computer.directory))
  const canSend = !busy && !loading && available && !!selected && !!prompt.trim()
  const computers = runner.computers
  useEffect(() => {
    if (!open || !computers) return
    let cancelled = false
    void computers(directory).then(rows => {
      if (!cancelled) setComputer(rows.find(row => row.id === computerId))
    }, failure => {
      if (!cancelled) { setComputer(undefined); setError(String(failure)) }
    }).finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [open, computers, directory, computerId])

  return <Dialog open={open} onOpenChange={next => { if (!next && !busy) { setLoading(true); close() } }}>
    <DialogContent onCloseAutoFocus={event => { event.preventDefault(); restoreFocus() }}>
      <DialogHeader><DialogTitle>Delegate task</DialogTitle>
        <DialogDescription>The task opens a linked chat on {computer?.name ?? (computerId === "local" ? "This computer" : computerId)}.</DialogDescription></DialogHeader>
      <form className="flex flex-col gap-3" onChange={() => setId(crypto.randomUUID())} onSubmit={async event => {
        event.preventDefault()
        if (!canSend || !runner.delegations) return
        setBusy(true)
        setError("")
        try {
          await runner.delegations.start({ id, threadId, prompt, computerId, modelId: selected, worktree })
          complete()
        } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
        finally { setBusy(false) }
      }}>
        {!loading && !available && <p role="status" className="text-sm text-muted-foreground">Choose an available computer with a project checkout.</p>}
        <ModelPicker models={models} model={selected} disabled={busy} label="Choose agent and model" choose={value => { setModel(value); setId(crypto.randomUUID()) }} />
        <Label htmlFor="delegation-task">Task</Label>
        <Textarea id="delegation-task" value={prompt} required maxLength={100000} disabled={busy} onChange={event => setPrompt(event.target.value)} />
        <Label className="flex items-center gap-2"><input type="checkbox" checked={worktree} disabled={busy} onChange={event => setWorktree(event.target.checked)} />Use a separate Git worktree</Label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="submit" disabled={!canSend}>{busy ? "Delegating…" : "Delegate task"}</Button>
      </form>
    </DialogContent>
  </Dialog>
}
