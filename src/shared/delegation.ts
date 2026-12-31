import type { SavedThread, SavedTurn } from "./hub.js"
import type { RunState, RunSteer, RunView } from "./runtime.js"

export const parentPauseReason = "Paused from the parent chat."
export const delegationContinuationId = (id: string) => `${id}-result`

export type DelegationInput = {
  id: string
  threadId: string
  prompt: string
  continueTaskId?: string | null
  computerId?: string
  projectFolder?: string
  modelId?: string
  reasoningEffort?: string
  mode?: "plan" | "build"
  worktree?: boolean
}

export type CompareTarget = {
  modelId: string
  computerId?: string
  projectFolder?: string
  reasoningEffort?: string
}

export type CompareInput = {
  id: string
  threadId: string
  prompt: string
  attachments?: import("./chatAttachments.js").ChatAttachment[]
  mode?: "plan" | "build"
  agentMode?: string
  permission?: import("./runner.js").ChatPermission
  reasoningEffort?: string
  fast?: boolean
  visualReplies?: import("./runtime.js").VisualReplies
  targets: CompareTarget[]
}

export type CompareMeta = {
  groupId: string
  order: number
  mode: "plan" | "build"
  chosen?: boolean
  closed?: boolean
  chosenAt?: number
}

export type DelegationView = {
  id: string
  parentThreadId: string
  parentRunId: string
  parentPosition?: NonNullable<RunSteer["position"]> & { steerCount: number }
  compare?: CompareMeta
  prompt?: string
  finishedAt?: number
  projectDirectory: string
  child: SavedThread
  computerId: string
  projectFolder?: string
  directory: string
  worktree: boolean
  base?: string
  state: RunState | "queued" | "preparing"
  waitReason?: string
  error?: string
  result?: string
  inlineResult?: true
  continuation?: "ready" | "held" | "sent" | "discarded" | "stopped"
  continuationError?: string
  /** Set when the project's delegation policy filled in the target. `applied` names the fields it chose. */
  policy?: { mode: "suggest" | "read-only" | "auto"; applied: string[] }
}

export function delegationWait(task: DelegationView): "waiting" | "held" | undefined {
  if (task.state === "queued" || task.state === "preparing" || task.state === "starting" || task.state === "running") return "waiting"
  if (task.state === "uncertain" || task.continuation === "held") return "held"
  if (task.continuation === "ready" && !task.inlineResult) return "waiting"
}

export function responseTurnRoots(turns: readonly Pick<SavedTurn, "id" | "continuationOf">[], tasks: readonly DelegationView[]) {
  const returns = new Map(tasks.map(task => [delegationContinuationId(task.id), task.parentRunId]))
  const roots = new Map<string, string>()
  for (const turn of turns) {
    const parent = turn.continuationOf ?? returns.get(turn.id)
    roots.set(turn.id, parent ? roots.get(parent) ?? parent : turn.id)
  }
  return roots
}

export function delegatedResponseInProgress(run: RunView, runs: readonly RunView[], delegations: readonly DelegationView[]) {
  const tasks = delegations.filter(task => task.parentThreadId === run.threadId)
  if (!tasks.length) return false
  const chatRuns = runs.filter(other => other.threadId === run.threadId && !other.assignmentId)
  const roots = responseTurnRoots(chatRuns, tasks)
  const root = roots.get(run.id)
  return tasks.some(task => roots.get(task.parentRunId) === root && (task.state === "uncertain" || delegationWait(task) === "waiting")) ||
    chatRuns.some(other => roots.get(other.id) === root && (other.state === "starting" || other.state === "running"))
}

/** Auto is the default for delegated builds, so cards name only the other modes. */
export function delegatedPermissionLabel({ mode, permission }: Pick<SavedThread, "mode" | "permission">) {
  if (mode === "plan") return "Plan"
  switch (permission) {
    case "workspace-auto":
    case "auto": return undefined
    case "auto-review": return "Auto-review"
    case "full": return "Full access"
    default: return "Ask"
  }
}

export type DelegationAction = "stop" | "pause" | "reconcile" | "resume" | "discard"
export type DelegationAccess = {
  views: () => DelegationView[]
  run: (task: DelegationView) => import("./runtime.js").RunView | undefined
  childRuns?: (threadId: string) => readonly import("./runtime.js").RunView[]
  action: (id: string, action: DelegationAction) => Promise<unknown>
  startCompare?: (input: CompareInput) => Promise<DelegationView[]>
  keepCompare?: (id: string) => Promise<{ delegation: DelegationView }>
  judgePrompt?: (threadId: string, groupId: string) => Promise<{ prompt: string }>
}
