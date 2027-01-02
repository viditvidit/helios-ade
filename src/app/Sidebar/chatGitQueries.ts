import { localWorkspaceAccess } from "@/features/Hub"
import type { Project, Session } from "@/features/Sessions"
import { projectKey, registeredProjectFolders, sideChatParent, summaryOf } from "@/features/Sessions"
import type { GitChanges } from "@/features/Workbench"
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
  const accessFor = (threadId: string, folder: string) => host === "local" && !workspaceFor ? localWorkspaceAccess :
    workspaceFor?.(threadId, undefined, undefined, { id: host, name: host, directory: folder, projectFolder: folder,
      projectDirectory: project.directory, projectId: projectKey(project), kind: host === "local" ? "local" : "device", available: true })
  const access = host === recordedHost && directory === recordedDirectory && receipt?.access ? receipt.access : accessFor(chat.id, directory)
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
  // Turns name files in other project folders by absolute path; read those checkouts too.
  // A remote chat's own access always reads its own checkout, so route the others by folder alone.
  const paths = summary.changedPaths ?? []
  const others = [...new Set(registeredProjectFolders(project).flatMap(folder => folder.hostId === host && folder.directory !== directory ? [folder.directory] : []))]
    .filter(folder => paths.some(path => path.startsWith(folder + "/") && !path.startsWith(directory + "/")))
  const changes: GitQuery[] = paths.length ? [directory, ...others].map(root => ({ path: "", directory: root, access: root === directory ? access : accessFor("", root), computerId: host, changes: true })) : []
  return { queries, changes, branchQuery, pullRequestQuery, indicator: pullRequestQuery ?? branchQuery, branch: branch && branch !== "HEAD" ? branch : undefined }
}

/** Uncommitted lines in the files a chat changed. A partly staged file adds its staged and unstaged edits. */
export function liveChatDiff(paths: readonly string[], checkouts: readonly { directory: string; changes?: GitChanges }[]) {
  let files = 0, additions = 0, deletions = 0
  checkouts.forEach(({ directory, changes }, index) => {
    // Relative paths belong to the chat's own checkout, which comes first.
    const own = new Set(paths.flatMap(path => path.startsWith(directory + "/") ? [path.slice(directory.length + 1)] : index === 0 ? [path] : []))
    for (const entry of changes?.entries ?? []) {
      if (!own.has(entry.path) && !(entry.previous_path && own.has(entry.previous_path))) continue
      files++
      for (const counts of [entry.staged_counts, entry.unstaged_counts]) {
        additions += counts?.additions ?? 0
        deletions += counts?.deletions ?? 0
      }
    }
  })
  return files ? { files, additions, deletions } : undefined
}

const sideChats = new WeakMap<Session[], Map<string, Session[]>>()
function sideChatsOf(project: Project, parentId: string) {
  let children = sideChats.get(project.sessions)
  if (!children) {
    sideChats.set(project.sessions, children = new Map())
    for (const chat of project.sessions) {
      const parent = sideChatParent(project, chat)
      if (parent) children.set(parent.id, [...children.get(parent.id) ?? [], chat])
    }
  }
  return children.get(parentId) ?? []
}

/** The chat, its side chats, and its delegated chats, parent first. */
export function chatFamily(project: Project, root: Session, delegations: readonly DelegationView[] = []) {
  const chats = new Set([root])
  for (const parent of chats) {
    for (const child of sideChatsOf(project, parent.id)) chats.add(child)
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

/** Worktrees made for a chat, its side chats, or the tasks they delegated. */
export function chatWorktreeCount(project: Project, session: Session, delegations: readonly DelegationView[], chatWorktree: WorkspaceRunner["chatWorktree"]) {
  const family = new Set([...chatFamily(project, session, delegations)].map(chat => chat.id))
  const trees = [
    ...[...family].flatMap(id => chatWorktree?.(id) ?? []).filter(tree => tree.state === "ready"),
    // Until its worktree exists, a task names its source checkout and has no base commit.
    ...delegations.filter(task => task.worktree && task.base && family.has(task.parentThreadId)),
  ]
  return new Set(trees.flatMap(tree => tree.directory ? [`${tree.computerId}:${tree.directory}`] : [])).size
}
