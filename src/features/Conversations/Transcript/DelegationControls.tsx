import { useContext, useEffect, useState } from "react"
import { ArrowUpRight01Icon, ComputerIcon, HelpCircleIcon } from "@hugeicons/core-free-icons"
import { AgentIcon } from "@/components/AgentIcon"
import { FadingText } from "@/components/FadingText"
import { WorkspaceBranch } from "@/components/WorkspaceBranch"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { PendingApprovals } from "@/features/Hub"
import type { DelegationAccess, DelegationAction, DelegationView } from "@/shared/delegation"
import type { WorkspaceRunner } from "@/shared/runner"
import { participantLabel } from "@/shared/runtime"
import { TurnChangeCounts } from "./TurnFiles"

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
  return <span className="shrink-0 whitespace-nowrap tabular-nums">{seconds >= 60 && `${Math.floor(seconds / 60)}m `}{seconds % 60}s</span>
}

export function DelegationResults({ access, tasks, open, models, computerName }: {
  access: DelegationAccess
  tasks: DelegationView[]
  open: (id: string) => void
  models: WorkspaceRunner["models"]
  computerName?: (id: string) => string | undefined
}) {
  const pendingApprovals = useContext(PendingApprovals)
  const [busy, setBusy] = useState<string>()
  const [actionError, setActionError] = useState<{ id: string; text: string }>()
  async function act(id: string, action: DelegationAction) {
    setBusy(id)
    setActionError(undefined)
    try { await access.action(id, action) }
    catch (error) { setActionError({ id, text: error instanceof Error ? error.message : String(error) }) }
    finally { setBusy(undefined) }
  }
  return tasks.map(task => {
    const run = access.run(task)
    const model = models?.find(entry => entry.id === task.child.modelId)
    const agent = run?.turn.providerKind ?? model?.providerKind
    const message = task.prompt ?? run?.turn.prompt ?? task.child.title
    const computer = computerName?.(task.computerId) ?? (task.computerId === "local" ? "This computer" : task.computerId)
    const canStop = ["queued", "starting", "running"].includes(task.state)
    const request = pendingApprovals.get(task.child.id)
    const waiting = request && !request.sending
    const statusId = `${task.id}-status`
    return <section key={task.id} className="min-w-0 overflow-hidden rounded-lg border bg-card text-card-foreground hover:bg-muted/50" aria-label={`Delegated task: ${task.child.title}`}>
      <div className="relative">
        <button type="button" className="group grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 text-left focus-visible:outline-ring focus-visible:-outline-offset-2 data-[waiting]:grid-cols-[minmax(0,1fr)_fit-content(60%)]"
          data-stoppable={canStop || undefined} data-waiting={waiting || undefined} onClick={() => open(task.child.id)} aria-label={`Open delegated chat in the side pane: ${task.child.title}`} aria-describedby={statusId}>
          <span className="flex min-w-0 flex-col gap-1">
            <FadingText className="text-sm font-medium">{message}</FadingText>
            <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground group-data-[stoppable]:flex-nowrap group-data-[stoppable]:overflow-hidden group-data-[stoppable]:whitespace-nowrap">
              <span className="inline-flex items-center gap-1">{agent && <AgentIcon agent={agent} size={13} />}{agent ? participantLabel(undefined, agent) : model?.provider ?? task.child.modelId?.split("/").at(-1) ?? "Agent"}</span>
              <span className="inline-flex items-center gap-1"><Icon icon={ComputerIcon} size={13} />{computer}</span>
              {run?.branch && <span className="min-w-0 truncate" title={run.branch}><WorkspaceBranch branch={run.branch} /></span>}
            </span>
          </span>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground group-data-[stoppable]:self-start group-data-[stoppable]:leading-5">
            <span id={statusId} aria-live="polite" className="flex items-center gap-1.5 leading-tight">
              {waiting ? <><Icon icon={HelpCircleIcon} size={14} className="shrink-0" /><span>Agent is asking a question</span></>
                : <span className={task.state === "failed" ? "capitalize text-destructive" : "capitalize"}>{task.state}</span>}
            </span>
            <Elapsed task={task} />
            {run?.state === "completed" && <TurnChangeCounts turn={run.turn} checkout={task.directory} />}
            <Icon icon={ArrowUpRight01Icon} size={14} className="shrink-0" />
          </span>
        </button>
        {canStop && <span className="absolute end-2 bottom-1 inline-flex">
          <Button size="xs" variant="ghost" className="focus-visible:ring-2 focus-visible:ring-ring" disabled={!!busy} onClick={() => void act(task.id, "stop")}>Stop</Button>
        </span>}
      </div>
      {task.error && <p className="px-3 pb-2 text-xs text-destructive">{task.error}</p>}
      {actionError?.id === task.id && <p role="alert" className="px-3 pb-2 text-xs text-destructive">{actionError.text}</p>}
      {task.continuation === "held" && <p className="px-3 pb-2 text-xs text-muted-foreground">{task.continuationError ?? "Parent follow-up is held."}</p>}
      {(task.state === "uncertain" || task.continuation === "held") && <div className="flex flex-wrap gap-2 px-2 pb-1">
        {task.state === "uncertain" && <Button size="xs" variant="outline" disabled={!!busy} onClick={() => void act(task.id, "reconcile")}>Reconcile</Button>}
        {task.continuation === "held" && <>
          <Button size="xs" variant="outline" disabled={!!busy} onClick={() => void act(task.id, "resume")}>Resume parent</Button>
          <Button size="xs" variant="ghost" disabled={!!busy} onClick={() => void act(task.id, "discard")}>Discard follow-up</Button>
        </>}
      </div>}
    </section>
  })
}
