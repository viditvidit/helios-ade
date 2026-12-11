import { localWorkspaceAccess } from "@/features/Hub"
import type { Project, Session } from "@/features/Sessions"
import { projectKey, sideChatParent, summaryOf } from "@/features/Sessions"
import type { ChatGitWork } from "@/shared/PreferencesProvider"
import type { DelegationView } from "@/shared/delegation"
import type { WorkspaceRunner } from "@/shared/runner"
import type { GitQuery } from "./useChatGitStatus"

type LastChatRun = WorkspaceRunner["lastChatRun"]
/** The branch and pull request links a chat's rows can show, with where to read them. */
export function chatGitQueries(project: Project, chat: Session, lastChatRun?: LastChatRun, savedWork?: ChatGitWork, workspaceFor?: WorkspaceRunner["workspaceFor"]) {
  const receipt = lastChatRun?.(chat.id)
  const summary = summaryOf(chat)
  const recordedDirectory = receipt?.directory ?? summary.directory ?? chat.importInfo?.sourceDirectory ?? project.directory
  const recordedHost = receipt?.hostId ?? summary.computerId ?? chat.importInfo?.sourceHost ?? project.hostId ?? "local"
  const recordedBranch = summary.branchTurn && summary.branchTurn === summary.lastTurn?.id ? summary.branch : receipt?.branch ?? summary.runBranch ?? summary.branch
  const work = savedWork && (savedWork.createdAt >= (summary.lastTurn?.startedAt ?? 0) ||
    (recordedHost === savedWork.computerId && recordedDirectory === savedWork.directory && recordedBranch === savedWork.branch)) ? savedWork : undefined
  const directory = work?.directory ?? recordedDirectory
  const host = work?.computerId ?? recordedHost
  const access = host === recordedHost && directory === recordedDirectory && receipt?.access ? receipt.access :
    host === "local" ? localWorkspaceAccess :
    workspaceFor?.(chat.id, undefined, undefined, { id: host, name: host, directory, projectFolder: directory,
      projectDirectory: project.directory, projectId: projectKey(project), kind: "device", available: true })
  const pullRequests = work?.url ? [work.url] : !work || work.branch === recordedBranch ? summary.pullRequests : []
  const branch = work?.branch ?? recordedBranch
  const queries = new Map<string, GitQuery>()
  let branchQuery: GitQuery | undefined
  if (branch && !["main", "master", "HEAD"].includes(branch)) {
    branchQuery = { path: branch, directory, access, computerId: host }
    queries.set(JSON.stringify([receipt?.device ?? host, directory, branch]), branchQuery)
  }
  let pullRequestQuery: GitQuery | undefined
  for (const url of pullRequests) {
    pullRequestQuery = { path: url, directory, access, computerId: host }
    queries.set(url, pullRequestQuery)
  }
  // A linked pull request is the more specific status for the row's own icon.
  return { queries, branchQuery, pullRequestQuery, indicator: pullRequestQuery ?? branchQuery }
}

/** The chat, its side chats, and its delegated chats, parent first. */
export function chatFamily(project: Project, root: Session, delegations: readonly DelegationView[] = []) {
  const chats = new Set([root])
  for (const parent of chats) {
    for (const child of project.sessions) if (sideChatParent(project, child)?.id === parent.id) chats.add(child)
    for (const task of delegations) if (task.parentThreadId === parent.id) {
      const child = project.sessions.find(chat => chat.id === task.child.id)
      if (child) chats.add(child)
    }
  }
  return chats
}

/** The Git rows shown by a chat's sidebar hover, using each chat's recorded route. */
export function chatHoverGitQueries(project: Project, session: Session, lastChatRun: LastChatRun, savedWork: Record<string, ChatGitWork>, workspaceFor: WorkspaceRunner["workspaceFor"]) {
  const queries = new Map<string, GitQuery>()
  for (const chat of chatFamily(project, session)) {
    const own = chatGitQueries(project, chat, lastChatRun, savedWork[chat.id], workspaceFor).queries
    for (const [key, query] of own) {
      if (chat.id === session.id || !key.startsWith("https://")) queries.set(key, query)
    }
  }
  return queries
}
