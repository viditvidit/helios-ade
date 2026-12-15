import { useContext, useState } from "react"
import { ArrowUpRight01Icon, GitPullRequestIcon, HelpCircleIcon, Tick02Icon } from "@hugeicons/core-free-icons"
import { AgentIcon } from "@/components/AgentIcon"
import { DeviceIcon } from "@/components/DeviceIcon"
import { ModelPicker } from "@/components/Models/ModelPicker"
import { effortLabel } from "@/components/Models/ReasoningEffortSlider"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { PendingApprovals } from "@/features/Hub"
import { FileTypeIcon, fileName, TurnDiffTotals } from "@/features/Workbench"
import type { DelegationAccess, DelegationAction, DelegationView } from "@/shared/delegation"
import type { TurnFileChange, WorkspaceRunner } from "@/shared/runner"
import { activeRun, participantLabel, type RunView } from "@/shared/runtime"
import { ElapsedTime } from "./ElapsedTime"

function attemptRuns(access: DelegationAccess, task: DelegationView): readonly RunView[] {
  const all = access.childRuns?.(task.child.id)
  if (all?.length) return all
  const single = access.run(task)
  return single ? [single] : []
}

function attemptFiles(runs: readonly RunView[]): TurnFileChange[] {
  const byPath = new Map<string, TurnFileChange>()
  for (const run of runs) {
    if (run.state !== "completed" || !run.fileChanges?.length) continue
    for (const file of run.fileChanges) byPath.set(file.path, file)
  }
  return [...byPath.values()]
}

function attemptDuration(task: DelegationView, runs: readonly RunView[]) {
  const running = runs.find(run => run.state === "starting" || run.state === "running")
  if (running) return { runningSince: running.turn?.startedAt ?? task.child.updatedAt }
  if (["queued", "preparing", "starting", "running"].includes(task.state)) return { runningSince: task.child.updatedAt }
  let total = 0
  for (const run of runs) {
    const start = run.turn?.startedAt ?? task.child.updatedAt
    if (start !== undefined && run.finishedAt !== undefined) total += Math.max(0, run.finishedAt - start)
  }
  if (total > 0) return { durationMs: total }
  if (task.finishedAt !== undefined && task.child.updatedAt !== undefined) {
    return { durationMs: Math.max(0, task.finishedAt - task.child.updatedAt) }
  }
  return {}
}

export function CompareCard({ access, tasks, open, openChanges, models, judgeModels, usage, computerName, keepCompare, judgeCompare }: {
  access: DelegationAccess
  tasks: readonly DelegationView[]
  open: (id: string) => void
  openChanges?: (chatId?: string) => void
  models?: WorkspaceRunner["models"]
  judgeModels?: WorkspaceRunner["models"]
  usage?: WorkspaceRunner["usage"]
  computerName?: (id: string) => string | undefined
  keepCompare?: (taskId: string) => Promise<void>
  judgeCompare?: (groupId: string, modelId: string) => Promise<void>
}) {
  const pendingApprovals = useContext(PendingApprovals)
  const [busyId, setBusyId] = useState<string>()
  const [judging, setJudging] = useState(false)
  const [actionError, setActionError] = useState<string>()

  const ordered = [...tasks].sort((a, b) => (a.compare?.order ?? 0) - (b.compare?.order ?? 0))
  const groupId = ordered[0]?.compare?.groupId ?? ordered[0]?.parentRunId ?? ""
  const isPlan = ordered[0]?.compare?.mode === "plan"
  const winner = ordered.find(task => task.compare?.chosen)

  const columns = ordered.map(task => {
    const runs = attemptRuns(access, task)
    const latestRun = runs.at(-1)
    const activeChildRun = runs.find(run => activeRun(run.state))
    const state = activeChildRun?.state ?? (runs.length > 1 ? latestRun!.state : task.state)
    const settled = !["queued", "preparing", "starting", "running", "uncertain"].includes(state)
    const files = attemptFiles(runs)
    const timing = attemptDuration(task, runs)
    const modelId = latestRun?.modelId ?? task.child.modelId
    const model = models?.find(entry => entry.id === modelId)
    const agent = latestRun?.providerKind ?? model?.providerKind
    const effort = latestRun?.reasoningEffort ?? task.child.reasoningEffort
    const computer = computerName?.(task.computerId) ?? (task.computerId === "local" ? "This computer" : task.computerId)
    const request = pendingApprovals.get(task.child.id)
    const waiting = Boolean(request && !request.sending)
    const canStop = ["queued", "starting", "running"].includes(state)
    const canKeep = Boolean(keepCompare && !winner && settled && (isPlan ? state === "completed" : task.worktree && task.base))
    return { task, latestRun, state, settled, files, timing, modelId, model, agent, effort, computer, waiting, canStop, canKeep }
  })

  const allSettled = columns.length > 0 && columns.every(col => col.settled)

  async function act(taskId: string, action: DelegationAction) {
    setBusyId(taskId)
    setActionError(undefined)
    try { await access.action(taskId, action) }
    catch (error) { setActionError(error instanceof Error ? error.message : String(error)) }
    finally { setBusyId(undefined) }
  }

  async function keep(taskId: string) {
    if (!keepCompare) return
    setBusyId(taskId)
    setActionError(undefined)
    try { await keepCompare(taskId) }
    catch (error) { setActionError(error instanceof Error ? error.message : String(error)) }
    finally { setBusyId(undefined) }
  }

  async function judge(modelId: string) {
    if (!judgeCompare || !groupId) return
    setJudging(true)
    setActionError(undefined)
    try { await judgeCompare(groupId, modelId) }
    catch (error) { setActionError(error instanceof Error ? error.message : String(error)) }
    finally { setJudging(false) }
  }

  return <section aria-label={`Compare ${ordered.length} models`} className="min-w-0 overflow-hidden rounded-xl border border-border/30 bg-card text-card-foreground">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/30 px-3 py-2">
      <div className="flex items-center gap-2 text-xs">
        <span className="font-medium text-foreground">Compare · {ordered.length} models</span>
        {isPlan && <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">Plan</Badge>}
        {winner && <Badge variant="secondary" className="gap-1 px-1.5 py-0 text-[10px]"><Icon icon={Tick02Icon} size={11} />{isPlan ? "Plan kept" : "Kept"}</Badge>}
      </div>
      {allSettled && judgeCompare && judgeModels && judgeModels.length > 0 && <ModelPicker
        usage={usage}
        models={judgeModels}
        disabled={judging}
        label={judging ? "Sending to judge…" : "Ask to judge"}
        choose={modelId => { if (modelId) void judge(modelId) }}
      />}
    </div>
    <div className="grid grid-cols-[repeat(auto-fit,minmax(13.5rem,1fr))] divide-y divide-border/30 sm:divide-x sm:divide-y-0">
      {columns.map(({ task, state, files, timing, modelId, model, agent, effort, computer, waiting, canStop, canKeep }) => {
        const chosen = Boolean(task.compare?.chosen)
        const dimmed = Boolean(winner && !chosen)
        const busy = busyId === task.id
        return <div key={task.id} className={`flex min-w-0 flex-col justify-between gap-2 p-3 transition-colors ${chosen ? "bg-muted/35" : ""} ${dimmed ? "opacity-70" : ""}`}>
          <div className="flex min-w-0 flex-col gap-2">
            <button type="button" onClick={() => open(task.child.id)}
              className="group -m-1.5 flex min-w-0 flex-col gap-1.5 rounded-lg p-1.5 text-left hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              aria-label={`Open ${model?.name ?? modelId ?? "attempt"} chat in workbench`}>
              <div className="flex items-start justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-foreground">
                  {agent && <AgentIcon agent={agent} identity={model?.agentId ?? model?.provider} size={14} compact />}
                  <span className="truncate">{model?.name ?? modelId?.split("/").at(-1) ?? participantLabel(undefined, agent)}</span>
                </span>
                <Icon icon={ArrowUpRight01Icon} size={13} className="mt-0.5 shrink-0 text-muted-foreground opacity-60 group-hover:opacity-100" />
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                {effort && <span>{effortLabel(effort)}</span>}
                <span className="inline-flex items-center gap-1"><DeviceIcon computerId={task.computerId} size={12} />{computer}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                {chosen ? <span className="inline-flex items-center gap-1 font-medium text-foreground"><Icon icon={Tick02Icon} size={12} />Kept</span>
                  : waiting ? <span className="inline-flex items-center gap-1 text-foreground"><Icon icon={HelpCircleIcon} size={13} />Needs input</span>
                  : <span className={state === "failed" ? "capitalize text-destructive" : "capitalize"}>{state}</span>}
                {(timing.durationMs !== undefined || timing.runningSince !== undefined) && <ElapsedTime durationMs={timing.durationMs} runningSince={timing.runningSince} />}
                {files.length > 0 && <TurnDiffTotals compact files={files} />}
              </div>
            </button>
            {files.length > 0 && <button type="button" onClick={() => openChanges ? openChanges(task.child.id) : open(task.child.id)}
              className="flex min-w-0 flex-col gap-1 rounded-md border border-border/30 bg-background/60 px-2 py-1.5 text-left text-[11px] hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              aria-label={`View ${files.length} changed ${files.length === 1 ? "file" : "files"} in workbench Changes`}>
              <span className="font-medium text-muted-foreground">{files.length} {files.length === 1 ? "file" : "files"} changed</span>
              <ul className="flex flex-col gap-0.5">
                {files.slice(0, 4).map(file => <li key={file.path} className="flex min-w-0 items-center justify-between gap-1.5">
                  <span className="flex min-w-0 items-center gap-1">
                    <FileTypeIcon path={file.path} />
                    <span className="truncate text-foreground">{fileName(file.path)}</span>
                  </span>
                  {(file.additions !== undefined || file.deletions !== undefined) && <span className="shrink-0 tabular-nums text-[10px] text-muted-foreground">
                    {file.additions ? <span className="text-(--diff-additions)">+{file.additions}</span> : null}
                    {file.additions && file.deletions ? " " : null}
                    {file.deletions ? <span className="text-(--diff-deletions)">-{file.deletions}</span> : null}
                  </span>}
                </li>)}
                {files.length > 4 && <li className="text-[10px] text-muted-foreground">+{files.length - 4} more</li>}
              </ul>
            </button>}
            {state === "queued" && task.waitReason && <p className="text-[11px] text-muted-foreground">{task.waitReason}</p>}
            {task.error && <p className="text-[11px] text-destructive">{task.error}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 pt-1 empty:hidden">
            {canStop && <Button size="xs" variant="ghost" disabled={busy} onClick={() => void act(task.id, "stop")}>Stop</Button>}
            {state === "uncertain" && <Button size="xs" variant="outline" disabled={busy} onClick={() => void act(task.id, "reconcile")}>Reconcile</Button>}
            {canKeep && <Button size="xs" variant="outline" disabled={busy || Boolean(busyId)} onClick={() => void keep(task.id)}>Keep this</Button>}
            {chosen && !isPlan && openChanges && <Button size="xs" variant="outline" onClick={() => openChanges()}>
              <Icon icon={GitPullRequestIcon} data-icon="inline-start" size={13} />Create PR
            </Button>}
          </div>
        </div>
      })}
    </div>
    {actionError && <p role="alert" className="border-t border-border/30 px-3 py-2 text-xs text-destructive">{actionError}</p>}
  </section>
}
