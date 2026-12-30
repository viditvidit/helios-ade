import type { ChatSummary } from "./chatSummary.ts"
import type { SavedThread } from "./hub.ts"
import { cursorPlanRequest, type Approval, type QueuedRun } from "./runtime.ts"
import { delegationWait, parentPauseReason, responseTurnRoots, type DelegationView } from "./delegation.ts"

export type ReplyReadState = { reviewStartedAt: number; readReplies: Record<string, number> }
export type ChatLifecycle = { state: "completed" | "reopened"; at: number; manual?: boolean; mergedHead?: string; branchHead?: string }
export type ChatPreferences = ReplyReadState & { pinnedChats: string[]; chatLifecycle: Record<string, ChatLifecycle> }

export function unreadSummaryAt(chatId: string, turn: ChatSummary["lastTurn"], state: ReplyReadState) {
  if (!turn || turn.pendingAdmission || turn.stopped || turn.error || (turn.runState && turn.runState !== "completed")) return
  if (!turn.runState && !turn.changedFiles && !turn.hasReply) return
  const finished = turn.finishedAt ?? turn.startedAt
  if (finished && finished > (state.readReplies[chatId] ?? state.reviewStartedAt)) return finished
}

type Chat = Pick<SavedThread, "id" | "parentThreadId" | "updatedAt" | "importInfo"> & { queued?: { held?: boolean } }

export function rootChat<T extends Chat>(sessions: T[], chat: T, delegations: readonly DelegationView[]) {
  const seen = new Set<string>()
  while (!seen.has(chat.id)) {
    seen.add(chat.id)
    const owner = delegations.find(task => task.child.id === chat.id)?.parentThreadId ?? chat.parentThreadId
    const info = chat.importInfo
    const parent = owner ? sessions.find(item => item.id === owner)
      : info?.parentNativeId && sessions.find(item => item.id !== chat.id && item.importInfo?.nativeId === info.parentNativeId &&
        item.importInfo?.sourceHost === info.sourceHost && item.importInfo?.sourceHome === info.sourceHome)
    if (!parent || seen.has(parent.id)) break
    chat = parent
  }
  return chat
}

export const activityStatuses = ["Temporary", "Pinned", "Needs Attention", "Review", "Working", "Completed"] as const
export type ActivityStatus = typeof activityStatuses[number]
export type ActivityRow<Project, Session> = {
  project: Project
  chat: Session
  source: Session
  status: ActivityStatus
  needsInput: boolean
  canComplete: boolean
  active: boolean
  stopped: boolean
  action?: string
  updatedAt: number
}

function priority(row: ActivityRow<unknown, unknown>) {
  if (row.needsInput) return -1
  if (row.status === "Needs Attention") return 0
  if (row.active) return 1
  if (row.status === "Review") return 2
  return 3
}

const idleCompletionMs = 48 * 60 * 60 * 1000

export function groupActivity<Session extends Chat, Project extends { sessions: Session[] }>(projects: Project[], archived: Set<string>, running: ReadonlySet<string>,
  approvals: ReadonlyMap<string, { approval: Approval; sending: boolean }>, planDecisions: ReadonlySet<string>, delegations: readonly DelegationView[], queue: readonly QueuedRun[],
  readState: ReplyReadState, lifecycle: ReadonlyMap<string, ChatLifecycle>, shelf: (chat: Session) => "Temporary" | "Pinned" | undefined, now: number,
  recentSessions: (sessions: Session[]) => Session[], summaryOf: (chat: Session) => ChatSummary,
  pausedThisSession: (id?: string) => boolean, applyShelf = true) {
  const rows: ActivityRow<Project, Session>[] = []
  let nextDeadline: number | undefined
  const heldTasks = delegations.filter(task => delegationWait(task) === "held" || task.continuation === "stopped")
  // A stopped child stays in view only while its parent waits to resume. Its run has the delegation's ID.
  const settledTasks = new Set(delegations.filter(task => !task.compare && task.result !== undefined && task.continuation !== "held").map(task => task.id))
  const childIds = new Set(delegations.map(task => task.child.id))
  const heldQueue = new Set(queue.filter(item => item.state === "held").map(item => item.threadId))
  const queued = new Set(queue.map(item => item.threadId))
  for (const project of projects) {
    const byRoot = new Map<string, ActivityRow<Project, Session>>()
    const chats = recentSessions(project.sessions).map(source => ({ source, chat: rootChat(project.sessions, source, delegations) }))
    const activityByRoot = new Map<string, number>()
    const busyRoots = new Set<string>()
    const visibleChats = chats.filter(({ source, chat }) => !archived.has(source.id) && !archived.has(chat.id) && !chat.parentThreadId)
    for (const { source, chat } of visibleChats) {
      const summary = summaryOf(source)
      const turn = summary.lastTurn
      const activity = Math.max(source.updatedAt ?? 0, summary.lastAcceptedPromptAt ?? 0, turn?.startedAt ?? 0, turn?.finishedAt ?? 0)
      activityByRoot.set(chat.id, Math.max(activityByRoot.get(chat.id) ?? 0, activity))
      if (running.has(source.id) || turn?.pendingAdmission || source.queued || queued.has(source.id)) busyRoots.add(chat.id)
    }
    for (const { source, chat } of visibleChats) {
      const state = lifecycle.get(chat.id)
      const manual = state?.state === "completed" && state.manual
      const summary = summaryOf(source)
      const turn = summary.lastTurn
      const request = approvals.get(source.id)
      const pending = !request?.sending ? request?.approval : undefined
      const planDecision = planDecisions.has(source.id)
      const needsInput = Boolean(pending || planDecision)
      const active = !manual && running.has(source.id) && turn?.runState !== "uncertain"
      const unread = Boolean(unreadSummaryAt(source.id, turn, readState))
      const own = chat === source

      const held = heldTasks.filter(task => task.parentThreadId === source.id)
      const roots = held.length && turn ? responseTurnRoots(summary.ancestry, delegations) : undefined
      const pausedTask = held.find(task => (task.continuation === "stopped" || task.continuationError === parentPauseReason) && roots && turn &&
        roots.get(task.parentRunId) === roots.get(turn.id))
      const blockedTask = held.find(task => task.state === "uncertain" || (task.continuation === "held" && task.continuationError !== parentPauseReason))
      const stopped = Boolean(turn?.stopped || turn?.runState === "interrupted" || pausedTask)
      const paused = stopped && !(turn && settledTasks.has(turn.id)) && pausedTask?.continuation !== "stopped" && (pausedThisSession(turn?.id) || pausedThisSession(pausedTask?.id))
      const uncertain = turn?.runState === "uncertain" || blockedTask?.state === "uncertain"
      const failed = turn?.error || turn?.runState === "failed"
      const heldFollowUp = source.queued?.held || heldQueue.has(source.id)
      const group = shelf(chat)
      const activityAt = activityByRoot.get(chat.id) ?? 0
      const busy = busyRoots.has(chat.id)
      const settledStop = stopped && !busy && turn?.runState !== "failed"
      const deadline = !group && !busy && activityAt ? activityAt + idleCompletionMs : undefined
      const status: ActivityStatus = manual ? "Completed"
        : needsInput || uncertain || paused || blockedTask || heldFollowUp ? "Needs Attention"
        : active ? "Working" : settledStop || (failed && !busy) || (deadline !== undefined && deadline <= now) ? "Completed"
        : unread ? "Review" : "Working"
      const showChild = status === "Needs Attention" || (status === "Working" && active) || (status === "Review" && !childIds.has(source.id))
      if (!own && !showChild) continue
      if (own && !turn && !source.importInfo && !active && !state && status !== "Needs Attention") continue
      if (deadline !== undefined && deadline > now && (status === "Working" || status === "Review")) {
        nextDeadline = Math.min(nextDeadline ?? deadline, deadline)
      }
      const count = turn?.changedFiles ?? 0
      const action = pending ? pending.questions ? "Answer question" : pending.method === cursorPlanRequest ? "Review plan" : "Review permission"
        : planDecision ? "Review plan"
        : uncertain ? "Check run status"
        : active ? "View progress"
        : stopped && paused ? "Review paused turn"
        : blockedTask ? "Review held delegation"
        : heldFollowUp ? "Review held follow-up"
        : count ? `Review ${count} changed ${count === 1 ? "file" : "files"}` : undefined
      const updatedAt = Math.max(source.updatedAt ?? turn?.finishedAt ?? turn?.startedAt ?? 0, manual ? state.at : 0)
      const row = { chat, source, project, status, needsInput: needsInput && !manual, active, stopped: stopped && !paused, action, updatedAt,
        canComplete: (status === "Working" && !active) || status === "Needs Attention" }
      const previous = byRoot.get(chat.id)
      if (previous && (priority(previous) < priority(row) || (priority(previous) === priority(row) && previous.updatedAt >= updatedAt))) continue
      byRoot.set(chat.id, row)
    }
    for (const row of byRoot.values()) {
      const group = row.status === "Needs Attention" || (row.status === "Completed" && lifecycle.has(row.chat.id)) ? undefined : shelf(row.chat)
      rows.push(applyShelf && group ? { ...row, status: group } : row)
    }
  }
  return { rows: rows.sort((a, b) => b.updatedAt - a.updatedAt), nextDeadline }
}

export type ChatPreferenceChange = { id: string; pinned?: boolean; readAt?: number; lifecycle?: ChatLifecycle | null }
