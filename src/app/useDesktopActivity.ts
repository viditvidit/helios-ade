import { isTauri } from "@tauri-apps/api/core"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification"
import { useEffect, useRef } from "react"
import { projectKey, projectName, unreadReplyAt, type Project } from "@/features/Sessions"
import type { ApprovalActivity } from "@/features/Hub"
import type { Preferences } from "@/shared/PreferencesProvider"
import { acpPermissionSummary, approvalFields, isAcpPermission } from "@/shared/approvalDetails"
import { cursorPlanRequest, participantLabel } from "@/shared/runtime"

const notificationAsked = "helios:notification-permission-asked"
const preview = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, 300)

export function pendingChatInput(projects: Project[], approvals: ReadonlyMap<string, ApprovalActivity>, archived: readonly string[]) {
  const owners = new Map(projects.flatMap(project => project.sessions.map(chat => [chat.id, { chat, project }] as const)))
  return [...approvals].flatMap(([id, request]) => {
    const owner = owners.get(id)
    return owner && !request.sending && !archived.includes(id) && !archived.includes(owner.chat.parentThreadId ?? "")
      ? [{ ...owner, request: request.approval, startedAt: owner.chat.turns.find(turn => turn.id === request.approval.runId)?.startedAt ?? 0 }]
      : []
  }).sort((a, b) => a.startedAt - b.startedAt)
}

export function useDesktopActivity(projects: Project[], pending: ReturnType<typeof pendingChatInput>, preferences: Preferences, working: ReadonlySet<string>, connecting: boolean, mac: boolean) {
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
    for (const { request, project, chat } of pending) {
      if (preferences.notifyForInput && previous && !previous.requests.has(request.id)) {
        const turn = chat.turns.find(turn => turn.id === request.runId)
        const agent = participantLabel(request.participantName ?? turn?.participantName, request.providerKind ?? turn?.providerKind)
        const questions = request.questions
        const fields = approvalFields(request.details)
        const summary = isAcpPermission(request) ? acpPermissionSummary(request, fields) : undefined
        const details = summary?.command ?? summary?.action ?? (typeof fields.command === "string" ? fields.command : undefined) ??
          (typeof fields.reason === "string" ? fields.reason : undefined)
        const plan = request.method === cursorPlanRequest ? request.details.match(/^#\s+(.+)$/m)?.[1] ?? request.details : undefined
        const body = questions?.length ? `${questions[0].question}${questions.length > 1 ? ` (+${questions.length - 1} more)` : ""}` :
          plan ?? details ?? "Open Helios to review the request."
        notices.push({ title: `${projectName(project)} · ${agent} ${questions?.length ? "asked a question" : "needs approval"}`, body: preview(body) })
      }
    }
    for (const project of projects) {
      for (const chat of project.sessions) {
        if (working.has(chat.id) || /^delegate-[0-9a-f]{40}$/.test(chat.id) || preferences.archivedChats.includes(chat.id) ||
          preferences.archivedChats.includes(chat.parentThreadId ?? "")) continue
        const key = JSON.stringify([projectKey(project), chat.id])
        const turn = chat.turns.at(-1)
        const finishedAt = unreadReplyAt(chat.id, turn, preferences)
        if (!finishedAt || !turn) continue
        if (preferences.notifyForReply && previous && finishedAt > (replies.get(key) ?? 0)) {
          const body = turn.parts.flatMap(part => part.type === "text" && !part.phase
            ? [part.text.replace(/```(?:openui(?:-lang)?|mermaid)[\s\S]*?```/g, "").trim()] : []).filter(Boolean).at(-1)
          notices.push({ title: `${projectName(project)} · ${participantLabel(turn.participantName, turn.providerKind)} finished`, body: preview(body || "Reply ready to review.") })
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
