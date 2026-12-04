import { useEffect } from "react"
import { summaryOf, unreadSummaryAt, type Project } from "@/features/Sessions"
import { usePreferences, type ChatLifecycle } from "@/shared/PreferencesProvider"
import type { WorkspaceRunner } from "@/shared/runner"
import type { QueuedRun } from "@/shared/runtime"
import { chatGitQueries } from "./chatGitQueries"
import { chatGitStatus, useChatGitReads, type GitQuery } from "./useChatGitStatus"

function rows(query: GitQuery | undefined, after: number) {
  const entry = query && chatGitStatus(query)
  return entry?.data !== undefined && entry.checkedAt >= after ? entry.data.trim().split("\n").map(line => line.split("\t")) : []
}

export function useChatLifecycle(projects: Project[], runner: WorkspaceRunner | undefined, running: ReadonlySet<string>,
  needsInput: ReadonlySet<string>, queue: readonly QueuedRun[]) {
  const { preferences, update } = usePreferences()
  const queued = new Set(queue.map(item => item.threadId))
  const lifecycle = new Map<string, ChatLifecycle>()
  const updates = new Map<string, ChatLifecycle | undefined>()
  const branches = new Map<string, { head?: string; mergedHead?: string }>()
  const reads: { query: GitQuery; after?: number }[] = []

  for (const project of projects) {
    for (const chat of project.sessions) {
      if (chat.parentThreadId || preferences.archivedChats.includes(chat.id)) continue
      const summary = summaryOf(chat)
      const turn = summary.lastTurn
      const old = preferences.chatLifecycle[chat.id]
      const work = preferences.chatGitWork[chat.id]
      let state: ChatLifecycle | undefined = old
      const acceptedAt = summary.lastAcceptedPromptAt
      if (state?.state === "completed" && acceptedAt !== undefined && acceptedAt > state.at) {
        state = { ...state, state: "reopened", at: acceptedAt, manual: undefined }
      }
      if (state?.state === "completed" && !state.manual && work && work.createdAt > state.at) state = undefined

      if (runner && !chat.temporary && !preferences.expiresAt[chat.id] &&
        (summary.hasHistory || chat.importInfo || work)) {
        const git = chatGitQueries(project, chat, runner.lastChatRun, work, runner.workspaceFor)
        const after = Math.max(turn?.finishedAt ?? turn?.startedAt ?? 0, work?.createdAt ?? 0)
        const explicit = rows(git.pullRequestQuery, after).find(row => row[2] === git.pullRequestQuery?.path)
        const branchQuery = git.branchQuery ?? (explicit?.[0] && git.pullRequestQuery
          ? { ...git.pullRequestQuery, path: explicit[0] } : undefined)
        for (const query of [git.pullRequestQuery, branchQuery]) if (query) reads.push({ query, after })
        const data = rows(branchQuery, after)
        const metadata = data.find(row => row[0] === "@branch")
        const head = metadata?.[1] || undefined
        const gitState = metadata?.[2]
        const prs = data.filter(row => row[0] === branchQuery?.path && row[2]?.startsWith("https://github.com/"))
        if (explicit && explicit[0] === branchQuery?.path) prs.push(explicit)
        const openPr = prs.some(row => row[1] === "open" || row[1] === "draft")
        if (state?.state === "completed" && !state.manual &&
          (openPr || gitState === "dirty" || (head && state.mergedHead !== head && gitState === "open"))) state = undefined
        const mergedPr = prs.find(row => row[1] === "merged" && row[3] &&
          (head ? row[3] === head : gitState === "missing") &&
          (state?.state !== "reopened" || Date.parse(row[4]) > state.at))

        // With no earlier branch read, an already merged tip could predate reopening.
        if (state?.state === "reopened" && !state.branchHead && head) {
          state = { ...state, branchHead: head, mergedHead: gitState === "merged" ? head : state.mergedHead }
        }
        const gitMerged = gitState === "merged" && head && head !== state?.mergedHead
        const mergedHead = !openPr && gitState !== "dirty" && gitState !== "default"
          ? (gitMerged ? head : mergedPr?.[3]) : undefined
        branches.set(chat.id, { head, mergedHead: gitState === "merged" ? head : mergedPr?.[3] })
        const canComplete = !running.has(chat.id) && !needsInput.has(chat.id) && !queued.has(chat.id) &&
          !turn?.pendingAdmission && turn?.runState !== "uncertain" &&
          !unreadSummaryAt(chat.id, turn, preferences)
        if (state?.state !== "completed" && canComplete && mergedHead) {
          state = { state: "completed", at: Date.now(), mergedHead, branchHead: head }
        }
      }
      if (state) lifecycle.set(chat.id, state)
      if (state !== old) updates.set(chat.id, state)
    }
  }

  useChatGitReads(reads)
  useEffect(() => {
    if (!updates.size) return
    update(current => {
      const next = { ...current.chatLifecycle }
      for (const [id, state] of updates) {
        if (next[id] !== preferences.chatLifecycle[id]) continue
        if (state) next[id] = state
        else delete next[id]
      }
      return { chatLifecycle: next }
    })
  })

  function markCompleted(ids: readonly string[]) {
    if (!ids.length) return
    const at = Date.now()
    update(current => {
      const chatLifecycle = { ...current.chatLifecycle }
      for (const id of ids) {
        const branch = branches.get(id)
        chatLifecycle[id] = {
          state: "completed", at, manual: true,
          branchHead: branch?.head ?? chatLifecycle[id]?.branchHead,
          mergedHead: branch?.mergedHead ?? chatLifecycle[id]?.mergedHead,
        }
      }
      return { chatLifecycle }
    })
  }

  return { lifecycle, markCompleted }
}
