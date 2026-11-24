import { useEffect, useState } from "react"
import { ArrowDown01Icon, ArrowUpRight01Icon, ComputerIcon } from "@hugeicons/core-free-icons"
import { AgentIcon } from "@/components/AgentIcon"
import { WorkspaceBranch } from "@/components/WorkspaceBranch"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { useToast } from "@/components/ui/toast"
import type { DelegationAccess, DelegationAction, DelegationView } from "@/shared/delegation"
import type { WorkspaceRunner } from "@/shared/runner"
import { participantLabel } from "@/shared/runtime"
import { TurnFiles } from "./TurnFiles"

function Elapsed({ task }: { task: DelegationView }) {
  const [now, setNow] = useState(Date.now)
  const live = ["queued", "preparing", "starting", "running"].includes(task.state)
  useEffect(() => {
    if (!live) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [live])
  const start = task.child.updatedAt
  const end = task.finishedAt ?? (live ? now : undefined)
  if (!start || end === undefined) return null
  const seconds = Math.max(0, Math.floor((end - start) / 1000))
  return <span className="tabular-nums">{seconds >= 60 && `${Math.floor(seconds / 60)}m `}{seconds % 60}s</span>
}

export function DelegationResults({ access, tasks, open, models, computerName, readPatch }: {
  access: DelegationAccess
  tasks: DelegationView[]
  open: (id: string) => void
  models: WorkspaceRunner["models"]
  computerName?: (id: string) => string | undefined
  readPatch?: WorkspaceRunner["readTurnPatch"]
}) {
  const toast = useToast()
  const [busy, setBusy] = useState<string>()
  const [details, setDetails] = useState<string>()
  async function act(id: string, action: DelegationAction) {
    setBusy(id)
    try { await access.action(id, action) }
    catch (error) { toast(error instanceof Error ? error.message : String(error), true) }
    finally { setBusy(undefined) }
  }
  return tasks.map(task => {
    const run = access.run(task)
    const model = models?.find(entry => entry.id === task.child.modelId)
    const agent = run?.turn.providerKind ?? model?.providerKind
    const message = task.prompt ?? run?.turn.prompt ?? task.child.title
    const computer = computerName?.(task.computerId) ?? (task.computerId === "local" ? "This computer" : task.computerId)
    const canStop = ["queued", "starting", "running"].includes(task.state)
    return <section key={task.id} className="min-w-0 overflow-hidden rounded-lg border bg-card text-card-foreground" aria-label={`Delegated task: ${task.child.title}`}>
      <div className="flex items-center gap-1 px-1">
        <button type="button" className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 rounded-md px-2 py-2 text-left hover:bg-muted/50 focus-visible:outline-ring"
          onClick={() => open(task.child.id)} aria-label={`Open delegated chat in the side pane: ${task.child.title}`}>
          <span className="line-clamp-2 wrap-anywhere text-sm font-medium">{message}</span>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className={task.state === "failed" ? "capitalize text-destructive" : "capitalize"}>{task.state}</span>
            <Elapsed task={task} /><Icon icon={ArrowUpRight01Icon} size={14} />
          </span>
          <span className="col-span-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">{agent && <AgentIcon agent={agent} size={13} />}{agent ? participantLabel(undefined, agent) : model?.provider ?? task.child.modelId?.split("/").at(-1) ?? "Agent"}</span>
            <span className="inline-flex items-center gap-1"><Icon icon={ComputerIcon} size={13} />{computer}</span>
            {run?.branch && <span className="min-w-0 truncate" title={run.branch}><WorkspaceBranch branch={run.branch} /></span>}
          </span>
        </button>
        {(task.result || message !== task.child.title) && <Button type="button" variant="ghost" size="icon-xs" title="Details" aria-label="Delegation details"
          aria-expanded={details === task.id} aria-controls={`details-${task.id}`} onClick={() => setDetails(details === task.id ? undefined : task.id)}>
          <Icon icon={ArrowDown01Icon} className={details === task.id ? "rotate-180" : undefined} />
        </Button>}
      </div>
      {details === task.id && <div id={`details-${task.id}`} className="space-y-2 px-3 pb-2 text-xs text-muted-foreground">
        <p className="whitespace-pre-wrap wrap-anywhere">{message}</p>
        {task.result && <p className="whitespace-pre-wrap wrap-anywhere"><strong>Result</strong><br />{task.result}</p>}
      </div>}
      {task.error && <p className="px-3 pb-2 text-xs text-destructive">{task.error}</p>}
      {task.continuation === "held" && <p className="px-3 pb-2 text-xs text-muted-foreground">{task.continuationError ?? "Parent follow-up is held."}</p>}
      {(canStop || task.state === "uncertain" || task.continuation === "held") && <div className="flex flex-wrap gap-2 px-2 pb-1">
        {canStop && <Button size="xs" variant="ghost" disabled={!!busy} onClick={() => void act(task.id, "stop")}>Stop</Button>}
        {task.state === "uncertain" && <Button size="xs" variant="outline" disabled={!!busy} onClick={() => void act(task.id, "reconcile")}>Reconcile</Button>}
        {task.continuation === "held" && <>
          <Button size="xs" variant="outline" disabled={!!busy} onClick={() => void act(task.id, "resume")}>Resume parent</Button>
          <Button size="xs" variant="ghost" disabled={!!busy} onClick={() => void act(task.id, "discard")}>Discard follow-up</Button>
        </>}
      </div>}
      {run?.state === "completed" && <TurnFiles embedded turn={run.turn} checkout={task.directory} readPatch={readPatch} />}
    </section>
  })
}
