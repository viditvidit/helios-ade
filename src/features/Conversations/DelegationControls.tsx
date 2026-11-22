import { useState } from "react"
import { ModelPicker } from "@/components/ModelPicker"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/components/ui/toast"
import { modelRunsOn } from "@/shared/devices"
import type { DelegationAccess, DelegationAction, DelegationView } from "@/shared/delegation"
import type { WorkspaceComputer } from "@/shared/hosts"
import type { WorkspaceRunner } from "@/shared/runner"

export function DelegateButton({ runner, directory, threadId, computerId, modelId }: {
  runner: WorkspaceRunner
  directory: string
  threadId: string
  computerId?: string
  modelId?: string
}) {
  const [open, setOpen] = useState(false)
  const [id, setId] = useState(() => crypto.randomUUID())
  const [computers, setComputers] = useState<WorkspaceComputer[]>([])
  const [target, setTarget] = useState("local")
  const [model, setModel] = useState<string>()
  const [prompt, setPrompt] = useState("")
  const [worktree, setWorktree] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const models = (runner.models ?? []).filter(entry => modelRunsOn(entry.id, target))
  const selected = models.find(entry => entry.id === model)?.id
  const canSend = !busy && !!selected && !!prompt.trim() && computers.some(computer => computer.id === target)
  function show(next: boolean) {
    if (busy) return
    setOpen(next)
    if (!next) return
    setError("")
    void runner.computers?.(directory).then(rows => {
      const available = rows.filter(computer => computer.available && (computer.kind === "local" || computer.directory))
      setComputers(available)
      setTarget(available.some(computer => computer.id === computerId) ? computerId! : computerId ? "" : "local")
      setModel(modelId)
    }, failure => setError(String(failure)))
  }

  return <Dialog open={open} onOpenChange={show}>
    <DialogTrigger asChild><Button type="button" size="xs" variant="ghost">Delegate</Button></DialogTrigger>
    <DialogContent>
      <DialogHeader><DialogTitle>Delegate task</DialogTitle>
        <DialogDescription>The task opens a linked chat on the selected computer.</DialogDescription></DialogHeader>
      <form className="flex flex-col gap-3" onChange={() => setId(crypto.randomUUID())} onSubmit={async event => {
        event.preventDefault()
        if (!canSend || !runner.delegations) return
        setBusy(true)
        setError("")
        try {
          await runner.delegations.start({ id, threadId, prompt, computerId: target, modelId: selected, worktree })
          setOpen(false)
          setPrompt("")
          setWorktree(false)
          setId(crypto.randomUUID())
        } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
        finally { setBusy(false) }
      }}>
        <Label htmlFor="delegation-computer">Computer</Label>
        <select id="delegation-computer" className="rounded-md border bg-background p-2 text-sm" value={target} disabled={busy || !computers.length}
          onChange={event => { setTarget(event.target.value); setModel(undefined) }}>
          {!target && <option value="">Choose a computer</option>}
          {computers.map(computer => <option key={computer.id} value={computer.id}>{computer.name}</option>)}
        </select>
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

export function DelegationResults({ access, tasks, open, models, computerName }: {
  access: DelegationAccess
  tasks: DelegationView[]
  open: (id: string) => void
  models: WorkspaceRunner["models"]
  computerName?: (id: string) => string
}) {
  const toast = useToast()
  const [busy, setBusy] = useState<string>()
  async function act(id: string, action: DelegationAction) {
    setBusy(id)
    try { await access.action(id, action) }
    catch (error) { toast(error instanceof Error ? error.message : String(error), true) }
    finally { setBusy(undefined) }
  }
  return tasks.map(task => {
    const model = models?.find(entry => entry.id === task.child.modelId)
    const computer = computerName?.(task.computerId) ?? (task.computerId === "local" ? "This computer" : task.computerId)
    return <section key={task.id} className="my-3 space-y-2 rounded-md border p-3 text-sm" aria-label={`Delegated task: ${task.child.title}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>{task.child.title}</strong><span className="capitalize text-muted-foreground">{task.state}</span>
      </div>
      <p className="wrap-anywhere text-xs text-muted-foreground">{model?.provider ?? task.child.modelId} · {computer} · {task.directory}{task.base && ` · ${task.base.slice(0, 8)}`}</p>
      {task.error && <p className="text-xs text-destructive">{task.error}</p>}
      {task.result && <details className="text-xs"><summary>Result</summary><p className="mt-2 whitespace-pre-wrap wrap-anywhere">{task.result}</p></details>}
      {task.continuation === "held" && <p className="text-xs text-muted-foreground">{task.continuationError ?? "Parent follow-up is held."}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="xs" variant="outline" onClick={() => open(task.child.id)}>Open chat</Button>
        {["queued", "starting", "running"].includes(task.state) && <Button size="xs" variant="ghost" disabled={!!busy} onClick={() => void act(task.id, "stop")}>Stop</Button>}
        {task.state === "uncertain" && <Button size="xs" variant="outline" disabled={!!busy} onClick={() => void act(task.id, "reconcile")}>Reconcile</Button>}
        {task.continuation === "held" && <>
          <Button size="xs" variant="outline" disabled={!!busy} onClick={() => void act(task.id, "resume")}>Resume parent</Button>
          <Button size="xs" variant="ghost" disabled={!!busy} onClick={() => void act(task.id, "discard")}>Discard follow-up</Button>
        </>}
      </div>
    </section>
  })
}
