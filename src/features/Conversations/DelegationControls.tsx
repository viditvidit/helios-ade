import { useState } from "react"
import { Button } from "@/components/ui/button"
import { useToast } from "@/components/ui/toast"
import type { DelegationAccess, DelegationAction, DelegationView } from "@/shared/delegation"
import type { WorkspaceRunner } from "@/shared/runner"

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
