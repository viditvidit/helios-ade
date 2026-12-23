import { isTauri } from "@tauri-apps/api/core"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification"
import { useEffect, useRef } from "react"
import { projectKey, unreadSummaryAt, summaryOf, type Project } from "@/features/Sessions"
import type { ApprovalActivity } from "@/features/Hub"
import type { Preferences } from "@/shared/PreferencesProvider"
import { participantDisplayLabel } from "@/shared/runtime"

const notificationAsked = "helios:notification-permission-asked"
const preview = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, 300)

export function pendingChatInput(projects: Project[], approvals: ReadonlyMap<string, ApprovalActivity>, archived: readonly string[]) {
  const owners = new Map(projects.flatMap(project => project.sessions.map(chat => [chat.id, { chat, project }] as const)))
  return [...approvals].flatMap(([id, request]) => {
    const owner = owners.get(id)
    return owner && !request.sending && !archived.includes(id) && !archived.includes(owner.chat.parentThreadId ?? "")
      ? [{ ...owner, request: request.approval, startedAt: summaryOf(owner.chat).ancestry.find(turn => turn.id === request.approval.runId)?.startedAt ?? 0 }]
      : []
  }).sort((a, b) => a.startedAt - b.startedAt)
}

export function useDesktopActivity(projects: Project[], pending: ReturnType<typeof pendingChatInput>, preferences: Omit<Preferences, "sidebarVisible">, working: ReadonlySet<string>, connecting: boolean, mac: boolean) {
  const seen = useRef<{ requests: Set<string>; replies: Map<string, number> }>(undefined)
  const count = pending.length
  // Ask macOS once, on first launch, so the system prompt appears before a notification is wanted.
  useEffect(() => {
    if (!isTauri() || !mac) return
    try { if (localStorage.getItem(notificationAsked)) return; localStorage.setItem(notificationAsked, "1") } catch { return }
    void isPermissionGranted().then(granted => { if (!granted) return requestPermission() }).catch(console.error)
  }, [mac])
  useEffect(() => {
    if (isTauri() && mac) void getCurrentWindow().setBadgeCount(count || undefined).catch(console.error)
  }, [count, mac])

  useEffect(() => {
    if (!isTauri() || connecting) return
    const previous = seen.current
    const requests = new Set(pending.map(({ request }) => request.id))
    const replies = new Map(previous?.replies)
    const notices: { title: string; body: string }[] = []
    for (const { request, chat } of pending) {
      if (preferences.notifyForInput && previous && !previous.requests.has(request.id)) {
        const turn = summaryOf(chat).ancestry.find(turn => turn.id === request.runId)
        const agent = participantDisplayLabel(request.participantName ?? turn?.participantName, request.providerKind ?? turn?.providerKind)
        const questions = request.questions
        if (questions?.length) {
          const body = `${questions[0].question}${questions.length > 1 ? ` (+${questions.length - 1} more)` : ""}`
          notices.push({ title: `Helios · ${agent} asked a question`, body: preview(body) })
        } else {
          notices.push({ title: `Helios · ${agent}`, body: "Needs approval" })
        }
      }
    }
    for (const project of projects) {
      for (const chat of project.sessions) {
        if (working.has(chat.id) || /^delegate-[0-9a-f]{40}$/.test(chat.id) || preferences.archivedChats.includes(chat.id) ||
          preferences.archivedChats.includes(chat.parentThreadId ?? "")) continue
        const key = JSON.stringify([projectKey(project), chat.id])
        const summary = summaryOf(chat)
        const turn = summary.lastTurn
        const finishedAt = unreadSummaryAt(chat.id, turn, preferences)
        if (!finishedAt || !turn) continue
        if (preferences.notifyForReply && previous && finishedAt > (replies.get(key) ?? 0)) {
          const body = summary.notification
          notices.push({ title: `Helios · ${participantDisplayLabel(turn.participantName, turn.providerKind)}`, body: preview(body || "Reply ready to review.") })
        }
        replies.set(key, finishedAt)
      }
    }
    seen.current = { requests: new Set([...previous?.requests ?? [], ...requests]), replies }
    if (!notices.length || document.hasFocus()) return
    void Promise.all([getCurrentWindow().isFocused(), isPermissionGranted()]).then(([focused, granted]) => {
      if (granted && !focused && !document.hasFocus()) {
        for (const notice of notices) sendNotification(notice)
      }
    }).catch(console.error)
  }, [connecting, pending, preferences, projects, working])
}
