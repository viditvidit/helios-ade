import { localWorkspaceAccess } from "@/features/Hub"
import type { Project, Session } from "@/features/Sessions"
import { summaryOf } from "@/features/Sessions"
import type { WorkspaceRunner } from "@/shared/runner"
import type { GitQuery } from "./useChatGitStatus"

type LastChatRun = WorkspaceRunner["lastChatRun"]
/** The branch and pull request links a chat's rows can show, with where to read them. */
export function chatGitQueries(project: Project, chat: Session, lastChatRun?: LastChatRun) {
  const receipt = lastChatRun?.(chat.id)
  const directory = receipt?.directory ?? chat.importInfo?.sourceDirectory ?? project.directory
  const host = receipt?.hostId ?? chat.importInfo?.sourceHost ?? project.hostId ?? "local"
  const access = receipt?.access ?? (host === "local" ? localWorkspaceAccess : undefined)
  const summary = summaryOf(chat)
  const { pullRequests } = summary
  const branch = summary.branchTurn && summary.branchTurn === summary.lastTurn?.id ? summary.branch : receipt?.branch ?? summary.branch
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
  return { queries, indicator: pullRequestQuery ?? branchQuery }
}
