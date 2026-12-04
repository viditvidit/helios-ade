import { pausedThisSession, unreadSummaryAt, summaryOf, type ReplyReadState, recentSessions, workbenchParent, type Project, type Session } from "@/features/Sessions"
import type { ChatLifecycle, Preferences } from "@/shared/PreferencesProvider"
import { cursorPlanRequest, type Approval, type QueuedRun } from "@/shared/runtime"
import { delegationWait, parentPauseReason, responseTurnRoots, type DelegationView } from "@/shared/delegation"

export const activityStatuses = ["Temporary", "Pinned", "Needs Attention", "Review", "Working", "Reopened", "Completed"] as const
export type ActivityStatus = typeof activityStatuses[number]
export type ActivityRow = {
  project: Project
  chat: Session
  source: Session
  status: ActivityStatus
  canComplete: boolean
  active: boolean
  stopped: boolean
  action: string
  updatedAt: number
}

export function activityRoot(project: Project, chat: Session, delegations: readonly DelegationView[]) {
  const seen = new Set([chat.id])
  for (let parent = workbenchParent(project, chat, delegations); parent && !seen.has(parent.id); parent = workbenchParent(project, parent, delegations)) {
    chat = parent
    seen.add(chat.id)
  }
  return chat
}

function priority(row: ActivityRow) {
  if (row.status === "Needs Attention") return 0
  if (row.active) return 1
  if (row.status === "Review") return 2
  return 3
}

export function activityGroups(projects: Project[], archived: Set<string>, running: ReadonlySet<string>,
  approvals: ReadonlyMap<string, { approval: Approval; sending: boolean }>, planDecisions: ReadonlySet<string>, delegations: readonly DelegationView[], queue: readonly QueuedRun[],
  readState: ReplyReadState & Pick<Preferences, "chatGitWork">, lifecycle: ReadonlyMap<string, ChatLifecycle>, shelf: (chat: Session) => "Temporary" | "Pinned" | undefined) {
  const rows: ActivityRow[] = []
  const heldTasks = delegations.filter(task => delegationWait(task) === "held" || task.continuation === "stopped")
  const childIds = new Set(delegations.map(task => task.child.id))
  const heldQueue = new Set(queue.filter(item => item.state === "held").map(item => item.threadId))
  const queued = new Set(queue.map(item => item.threadId))
  for (const project of projects) {
    const byRoot = new Map<string, ActivityRow>()
    const chats = recentSessions(project.sessions).map(source => ({ source, chat: activityRoot(project, source, delegations) }))
    const rootsWithWork = new Set(chats.flatMap(({ source, chat }) => {
      const summary = summaryOf(source)
      return summary.hasFileChanges || summary.lastTurn?.changedFiles || summary.pullRequests.length || source.files.length ||
        readState.chatGitWork[source.id] ? [chat.id] : []
    }))
    for (const { source, chat } of chats) {
      if (archived.has(source.id)) continue
      if (chat.parentThreadId || archived.has(chat.id)) continue
      const state = lifecycle.get(chat.id)
      const manual = state?.state === "completed" && state.manual
      const summary = summaryOf(source)
      const turn = summary.lastTurn
      const request = approvals.get(source.id)
      const pending = !request?.sending ? request?.approval : undefined
      const planDecision = planDecisions.has(source.id)
      const active = !manual && running.has(source.id) && turn?.runState !== "uncertain" &&
        !(state?.state === "completed" && turn?.pendingAdmission)
      const unread = Boolean(unreadSummaryAt(source.id, turn, readState))
      const own = chat === source

      const held = heldTasks.filter(task => task.parentThreadId === source.id)
      const roots = held.length && turn ? responseTurnRoots(summary.ancestry, delegations) : undefined
      const pausedTask = held.find(task => (task.continuation === "stopped" || task.continuationError === parentPauseReason) && roots && turn &&
        roots.get(task.parentRunId) === roots.get(turn.id))
      const blockedTask = held.find(task => task.state === "uncertain" || (task.continuation === "held" && task.continuationError !== parentPauseReason))
      const stopped = Boolean(turn?.stopped || turn?.runState === "interrupted" || pausedTask)
      const paused = stopped && pausedTask?.continuation !== "stopped" && (pausedThisSession(turn?.id) || pausedThisSession(pausedTask?.id))
      const uncertain = turn?.runState === "uncertain" || blockedTask?.state === "uncertain"
      const failed = turn?.error || turn?.runState === "failed"
      const heldFollowUp = source.queued?.held || heldQueue.has(source.id)
      const conversationDone = own && !rootsWithWork.has(chat.id) && !running.has(source.id) && !turn?.pendingAdmission &&
        !turn?.error && !stopped && !blockedTask && !source.queued && !queued.has(source.id) &&
        (turn?.runState === "completed" || (!turn?.runState && turn?.hasReply))
      const status: ActivityStatus = manual ? "Completed" : pending || planDecision || uncertain ? "Needs Attention"
        : active ? "Working" : paused ? "Needs Attention" : stopped ? "Completed"
        : failed || blockedTask || heldFollowUp ? "Needs Attention" : unread ? "Review"
        : state?.state === "completed" ? "Completed" : state?.state === "reopened" ? "Reopened" : conversationDone ? "Completed" : "Working"
      const showChild = status === "Needs Attention" || (status === "Working" && active) || (status === "Review" && !childIds.has(source.id))
      if (!own && !showChild) continue
      if (own && !turn && !source.importInfo && !active && !state && status !== "Needs Attention") continue
      const count = turn?.changedFiles ?? 0
      const action = pending ? pending.questions ? "Answer question" : pending.method === cursorPlanRequest ? "Review plan" : "Review permission"
        : planDecision ? "Review plan"
        : uncertain ? "Check run status"
        : active ? "View progress"
        : stopped ? paused ? "Review paused turn" : "Stopped"
        : failed ? "Review error"
        : blockedTask ? "Review held delegation"
        : heldFollowUp ? "Review held follow-up"
        : count ? `Review ${count} changed ${count === 1 ? "file" : "files"}` : summary.preview
      const updatedAt = Math.max(source.updatedAt ?? turn?.finishedAt ?? turn?.startedAt ?? 0, manual ? state.at : 0)
      const row = { chat, source, project, status, active, stopped: stopped && !paused, action, updatedAt,
        canComplete: status === "Working" || status === "Needs Attention" || status === "Reopened" }
      const previous = byRoot.get(chat.id)
      if (previous && (priority(previous) < priority(row) || (priority(previous) === priority(row) && previous.updatedAt >= updatedAt))) continue
      byRoot.set(chat.id, row)
    }
    for (const row of byRoot.values()) {
      const group = row.status === "Needs Attention" || lifecycle.get(row.chat.id)?.state === "reopened" ? undefined : shelf(row.chat)
      rows.push(group ? { ...row, status: group } : row)
    }
  }
  return rows.sort((a, b) => b.updatedAt - a.updatedAt)
}
