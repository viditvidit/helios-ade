import { pausedThisSession, unreadReplyAt, type ReplyReadState, recentSessions, workbenchParent, type Project, type Session, type Turn } from "@/features/Sessions"
import { proseParagraph } from "./previewText"
import { cursorPlanRequest, type Approval, type QueuedRun } from "@/shared/runtime"
import { delegationWait, parentPauseReason, responseTurnRoots, type DelegationView } from "@/shared/delegation"

export const activityStatuses = ["Temporary", "Pinned", "Needs Attention", "Review", "Working", "Completed"] as const
export type ActivityStatus = typeof activityStatuses[number]
export type ActivityRow = {
  project: Project
  chat: Session
  source: Session
  status: ActivityStatus
  stopped: boolean
  action: string
  updatedAt: number
}

function messagePreview(turn: Turn | undefined) {
  if (!turn) return ""
  // Newest reply text first; fall back to the prompt when no reply has readable prose.
  for (let index = turn.parts.length - 1; index >= 0; index--) {
    const part = turn.parts[index]
    if (part.type !== "text" || part.phase === "reasoning" || !part.text.trim()) continue
    const paragraph = proseParagraph(part.text)
    if (paragraph) return paragraph
  }
  return turn.prompt
}

export function activityGroups(projects: Project[], archived: Set<string>, running: ReadonlySet<string>,
  approvals: ReadonlyMap<string, { approval: Approval; sending: boolean }>, delegations: readonly DelegationView[], queue: readonly QueuedRun[], readState: ReplyReadState, shelf: (chat: Session) => "Temporary" | "Pinned" | undefined = () => undefined) {
  const rows: ActivityRow[] = []
  const heldTasks = delegations.filter(task => delegationWait(task) === "held" || task.continuation === "stopped")
  const heldQueue = new Set(queue.filter(item => item.state === "held").map(item => item.threadId))
  for (const project of projects) {
    const byRoot = new Map<string, ActivityRow>()
    for (const source of recentSessions(project.sessions)) {
      if (archived.has(source.id)) continue
      const turn = source.turns.at(-1)
      const pending = approvals.get(source.id)
      const held = heldTasks.filter(task => task.parentThreadId === source.id)
      const roots = held.length && turn ? responseTurnRoots(source.turns, delegations) : undefined
      const pausedTask = held.find(task => (task.continuation === "stopped" || task.continuationError === parentPauseReason) && roots && turn &&
        roots.get(task.parentRunId) === roots.get(turn.id))
      const blockedTask = held.find(task => task.state === "uncertain" || (task.continuation === "held" && task.continuationError !== parentPauseReason))
      let status: ActivityStatus, action: string
      let stopped = false
      if (pending && !pending.sending) {
        status = "Needs Attention"
        action = pending.approval.questions ? "Answer question" : pending.approval.method === cursorPlanRequest ? "Review plan" : "Review permission"
      } else if (turn?.runState === "uncertain" || blockedTask?.state === "uncertain") {
        status = "Needs Attention"
        action = "Check run status"
      } else if (running.has(source.id)) {
        status = "Working"
        action = "View progress"
      } else if (turn?.stopped || turn?.runState === "interrupted" || pausedTask) {
        const paused = pausedTask?.continuation !== "stopped" && (pausedThisSession(turn?.id) || pausedThisSession(pausedTask?.id))
        status = paused ? "Needs Attention" : "Completed"
        stopped = !paused
        action = paused ? "Review paused turn" : "Stopped"
      } else if (turn?.error || turn?.runState === "failed") {
        status = "Needs Attention"
        action = "Review error"
      } else if (blockedTask) {
        status = "Needs Attention"
        action = "Review held delegation"
      } else if (source.queued?.held || heldQueue.has(source.id)) {
        status = "Needs Attention"
        action = "Review held follow-up"
      } else {
        if (!turn && !source.importInfo) continue
        status = unreadReplyAt(source.id, turn, readState) ? "Review" : "Completed"
        const count = turn?.fileChanges?.length ?? 0
        action = count ? `Review ${count} changed ${count === 1 ? "file" : "files"}` : messagePreview(turn)
      }
      const chat = workbenchParent(project, source, delegations) ?? source
      if (chat.parentThreadId || archived.has(chat.id)) continue
      // Finished side chats remain reachable from the parent without replacing its last reply.
      if (chat !== source && (status === "Completed" || (status === "Review" && delegations.some(task => task.child.id === source.id)))) continue
      const updatedAt = source.updatedAt ?? turn?.finishedAt ?? turn?.startedAt ?? 0
      const previous = byRoot.get(chat.id)
      if (previous && (activityStatuses.indexOf(previous.status) < activityStatuses.indexOf(status) ||
        (previous.status === status && previous.updatedAt >= updatedAt))) continue
      byRoot.set(chat.id, { chat, source, project, status, stopped, action, updatedAt })
    }
    // Temporary and pinned chats have their own groups; one that needs an answer still surfaces under Needs Attention.
    rows.push(...[...byRoot.values()].map(row => {
      const group = row.status === "Needs Attention" ? undefined : shelf(row.chat)
      return group ? { ...row, status: group } : row
    }))
  }
  return rows.sort((a, b) => b.updatedAt - a.updatedAt)
}
