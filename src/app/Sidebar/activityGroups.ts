import { pausedThisSession, summaryOf, type ReplyReadState, recentSessions, type Project, type Session } from "@/features/Sessions"
import type { ChatLifecycle } from "@/shared/PreferencesProvider"
import type { Approval, QueuedRun } from "@/shared/runtime"
import type { DelegationView } from "@/shared/delegation"
import { groupActivity, rootChat, type ActivityRow as Row } from "@/shared/chatActivity"

export { activityStatuses, type ActivityStatus } from "@/shared/chatActivity"
export type ActivityRow = Row<Project, Session>

export function activityRoot(project: Project, chat: Session, delegations: readonly DelegationView[]) {
  return rootChat(project.sessions, chat, delegations)
}

export function activityGroups(projects: Project[], archived: Set<string>, running: ReadonlySet<string>,
  approvals: ReadonlyMap<string, { approval: Approval; sending: boolean }>, planDecisions: ReadonlySet<string>, delegations: readonly DelegationView[], queue: readonly QueuedRun[],
  readState: ReplyReadState, lifecycle: ReadonlyMap<string, ChatLifecycle>, shelf: (chat: Session) => "Temporary" | "Pinned" | undefined, now: number) {
  return groupActivity<Session, Project>(projects, archived, running, approvals, planDecisions, delegations, queue,
    readState, lifecycle, shelf, now, recentSessions, summaryOf, pausedThisSession)
}
