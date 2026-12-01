import { localWorkspaceAccess } from "@/features/Hub"
import type { Project, Session } from "@/features/Sessions"
import { visibleConversationTurns } from "@/shared/conversationHistory"
import type { WorkspaceRunner } from "@/shared/runner"
import type { GitQuery } from "./useChatGitStatus"

type LastChatRun = WorkspaceRunner["lastChatRun"]
// Saved turns are replaced rather than edited, so a chat's scan can be reused until its turns change.
const scans = new WeakMap<Session["turns"], { branch: { branch?: string; branchTurn?: string }; pullRequests: Set<string> }>()

const workedOn = /\bgh\s+pr\s+(?:create|edit|ready|merge|close|reopen|comment|review)\b/

function scan(turns: Session["turns"]) {
  let result = scans.get(turns)
  if (result) return result
  let branch: string | undefined
  let branchTurn: string | undefined
  for (const turn of turns) {
    for (const part of turn.parts) {
      if (part.type !== "tool") continue
      for (const match of part.output.matchAll(/^(?:On branch ([^\s]+)|Switched to (?:a new )?branch '([^']+)'|## ([^\s]+?)\.\.\.[^\s]+)(?:\s|$|\.\.\.)/gm)) {
        branchTurn = turn.id
        branch = match[1] ?? match[2] ?? match[3]
      }
    }
  }
  // Only pull requests the chat worked on count: ones its own `gh pr` commands created or changed. Reading or mentioning one does not.
  const pullRequests = new Set<string>()
  for (const turn of visibleConversationTurns(turns.filter(turn => !turn.replacesTurnId || !turn.pendingAdmission))) {
    for (const part of turn.parts) {
      if (part.type !== "tool" || part.status === "failed" || !workedOn.test([part.name, ...(part.action?.targets ?? [])].join(" "))) continue
      for (const match of part.output.matchAll(/https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+\b/gi)) {
        pullRequests.delete(match[0])
        pullRequests.add(match[0])
      }
    }
  }
  scans.set(turns, result = { branch: { branch, branchTurn }, pullRequests })
  return result
}

/** The branch and pull request links a chat's rows can show, with where to read them. */
export function chatGitQueries(project: Project, chat: Session, lastChatRun?: LastChatRun) {
  const receipt = lastChatRun?.(chat.id)
  const directory = receipt?.directory ?? chat.importInfo?.sourceDirectory ?? project.directory
  const host = receipt?.hostId ?? chat.importInfo?.sourceHost ?? project.hostId ?? "local"
  const access = receipt?.access ?? (host === "local" ? localWorkspaceAccess : undefined)
  const { branch: git, pullRequests } = scan(chat.turns)
  const branch = git.branchTurn && git.branchTurn === chat.turns.at(-1)?.id ? git.branch : receipt?.branch ?? git.branch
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
