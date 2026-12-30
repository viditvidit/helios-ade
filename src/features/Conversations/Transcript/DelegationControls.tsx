import { DeviceIcon } from "@/components/DeviceIcon"
import { useContext, useState } from "react"
import { ArrowUpRight01Icon, HelpCircleIcon } from "@hugeicons/core-free-icons"
import { effortLabel } from "@/components/Models/ReasoningEffortSlider"
import { AgentIcon } from "@/components/AgentIcon"
import { FadingText } from "@/components/FadingText"
import { WorkspaceBranch } from "@/components/WorkspaceBranch"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { PendingApprovals } from "@/features/Hub"
import type { DelegationAccess, DelegationAction, DelegationView } from "@/shared/delegation"
import type { WorkspaceRunner } from "@/shared/runner"
import { participantLabel } from "@/shared/runtime"
import { ElapsedTime } from "./ElapsedTime"
import { TurnDiffTotals } from "@/features/Workbench"

const policyModes = { suggest: "Ask first", "read-only": "Reviews and investigation", auto: "Automatic" }

/** Auto is the default for delegated builds, so the card names only the other modes. */
function permissionLabel(task: DelegationView) {
  if (task.child.mode === "plan") return "Plan"
  switch (task.child.permission) {
    case "workspace-auto":
    case "auto": return undefined
    case "auto-review": return "Auto-review"
    case "full": return "Full access"
    default: return "Ask"
  }
}

function Elapsed({ task }: { task: DelegationView }) {
  const start = task.child.updatedAt
  if (!start) return null
  if (task.finishedAt !== undefined) return <ElapsedTime durationMs={Math.max(0, task.finishedAt - start)} />
  return ["queued", "preparing", "starting", "running"].includes(task.state) ? <ElapsedTime runningSince={start} /> : null
}

export function DelegationCard({ access, task, open, models, computerName }: {
  access: DelegationAccess
  task: DelegationView
  open: (id: string) => void
  models: WorkspaceRunner["models"]
  computerName?: (id: string) => string | undefined
}) {
  const pendingApprovals = useContext(PendingApprovals)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string>()
  async function act(action: DelegationAction) {
    setBusy(true)
    setActionError(undefined)
    try { await access.action(task.id, action) }
    catch (error) { setActionError(error instanceof Error ? error.message : String(error)) }
    finally { setBusy(false) }
  }
  const run = access.run(task)
  const modelId = run?.modelId ?? task.child.modelId
  const model = models?.find(entry => entry.id === modelId)
  const agent = run?.providerKind ?? model?.providerKind
  const effort = run?.reasoningEffort ?? task.child.reasoningEffort
  const agentName = agent ? participantLabel(undefined, agent) : model?.provider ?? "Agent"
  const modelName = model?.name ?? modelId?.split("/").at(-1) ?? agentName
  const permission = permissionLabel(task)
  const parentRun = access.childRuns?.(task.parentThreadId).find(entry => entry.id === task.parentRunId)
  const elsewhere = !parentRun || (parentRun.hostId ?? parentRun.runtimeHostId ?? "local") !== task.computerId
  // A finished run carries its files itself; a live one updates them on its turn.
  const files = run?.fileChanges ?? run?.turn?.fileChanges ?? []
  const message = task.prompt ?? task.child.title
  const computer = computerName?.(task.computerId) ?? (task.computerId === "local" ? "This computer" : task.computerId)
  const canStop = ["queued", "starting", "running"].includes(task.state)
  const request = pendingApprovals.get(task.child.id)
  const chatTasks = request && access.views().filter(item => item.child.id === task.child.id)
  const requestTask = chatTasks?.find(item => item.id === request?.approval.runId) ?? chatTasks?.at(-1)
  const waiting = request && !request.sending && requestTask?.id === task.id
  const statusId = `${task.id}-status`
  const detailsId = `${task.id}-details`
  const held = task.continuation === "held" && task.result !== undefined
  return <section className="min-w-0 overflow-hidden rounded-xl border border-border/30 bg-card text-card-foreground hover:bg-muted/50" aria-label={`Delegated task: ${message}`}>
    <div className="flex items-center">
      <button type="button" className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-3.5 py-2.5 text-left focus-visible:outline-ring focus-visible:-outline-offset-2 data-[waiting]:grid-cols-[minmax(0,1fr)_fit-content(60%)]"
        data-waiting={waiting || undefined} onClick={() => open(task.child.id)} aria-label={`Open delegated chat in the side pane: ${task.child.title}`} aria-describedby={`${statusId} ${detailsId}`}>
        <span className="flex min-w-0 flex-col gap-1">
          <FadingText className="text-sm font-medium">{message}</FadingText>
          <span id={detailsId} className="flex min-w-0 items-center gap-x-3 overflow-hidden text-xs whitespace-nowrap text-muted-foreground">
            <span className="inline-flex shrink-0 items-center gap-1.5" title={agentName}>
              {agent && <AgentIcon agent={agent} identity={model?.agentId ?? model?.provider} size={13} />}
              <span className="sr-only">{agentName}</span>
              <span>{modelName}</span>
              {effort && <span className="opacity-75">{effortLabel(effort)}</span>}
            </span>
            {permission && <span className="shrink-0">{permission}</span>}
            {elsewhere && <span className="inline-flex shrink-0 items-center gap-1"><DeviceIcon computerId={task.computerId} size={13} />{computer}</span>}
            {run?.branch && <span className="min-w-0" title={run.branch}><WorkspaceBranch branch={run.branch} variant="detail" /></span>}
          </span>
        </span>
        <span className="flex items-center gap-2 text-xs text-muted-foreground">
          <span id={statusId} aria-live="polite" className="flex items-center gap-1.5 leading-tight">
            {waiting ? <><Icon icon={HelpCircleIcon} size={14} className="shrink-0" /><span>Agent is asking a question</span></>
              : <span className={task.state === "failed" ? "capitalize text-destructive" : task.state === "completed" ? "sr-only" : "capitalize"}>{task.state}</span>}
          </span>
          <Elapsed task={task} />
          <TurnDiffTotals compact files={files} />
          {!canStop && <Icon icon={ArrowUpRight01Icon} size={14} className="shrink-0" />}
        </span>
      </button>
      {canStop && <Button size="xs" variant="ghost" className="me-2 focus-visible:ring-2 focus-visible:ring-ring" disabled={busy} onClick={() => void act("stop")}>Stop</Button>}
    </div>
    {task.policy && <p className="px-3.5 pb-2.5 text-xs text-muted-foreground">Project policy ({policyModes[task.policy.mode]}){task.policy.applied.length ? ` chose the ${task.policy.applied.join(", ")}` : ""}. Change it in project settings.</p>}
    {task.state === "queued" && task.waitReason && <p className="px-3.5 pb-2.5 text-xs text-muted-foreground">{task.waitReason}</p>}
    {task.error && <p className="px-3.5 pb-2.5 text-xs text-destructive">{task.error}</p>}
    {actionError && <p role="alert" className="px-3.5 pb-2.5 text-xs text-destructive">{actionError}</p>}
    {task.continuation === "stopped" && <p className="px-3.5 pb-2.5 text-xs text-muted-foreground">Parent response stopped</p>}
    {task.continuation === "discarded" && !task.compare && <p className="px-3.5 pb-2.5 text-xs text-muted-foreground">Result discarded</p>}
    {held && <p className="px-3.5 pb-2.5 text-xs text-muted-foreground">{task.continuationError ?? "Parent follow-up is held."}</p>}
    {(task.state === "uncertain" || held) && <div className="flex flex-wrap gap-2 px-2.5 pb-2.5">
      {task.state === "uncertain" && <Button size="xs" variant="outline" disabled={busy} onClick={() => void act("reconcile")}>Reconcile</Button>}
      {held && <>
        <Button size="xs" variant="outline" disabled={busy} onClick={() => void act("resume")}>Resume parent</Button>
        <Button size="xs" variant="ghost" disabled={busy} onClick={() => void act("discard")}>Discard follow-up</Button>
      </>}
    </div>}
  </section>
}
