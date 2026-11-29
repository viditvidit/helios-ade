import { isTauri } from "@tauri-apps/api/core"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification"
import { useEffect, useRef } from "react"
import { projectKey, unreadReplyAt, type Project } from "@/features/Sessions"
import type { ApprovalActivity } from "@/features/Hub"
import type { Preferences } from "@/shared/PreferencesProvider"

const notificationAsked = "helios:notification-permission-asked"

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
    const notices: string[] = []
    for (const { request } of pending) {
      if (preferences.notifyForInput && previous && !previous.requests.has(request.id)) {
        notices.push(request.questions ? "An agent has a question." : "An agent is waiting for approval.")
      }
    }
    for (const project of projects) {
      for (const chat of project.sessions) {
        if (working.has(chat.id) || /^delegate-[0-9a-f]{40}$/.test(chat.id) || preferences.archivedChats.includes(chat.id) ||
          preferences.archivedChats.includes(chat.parentThreadId ?? "")) continue
        const key = JSON.stringify([projectKey(project), chat.id])
        const finishedAt = unreadReplyAt(chat.id, chat.turns.at(-1), preferences)
        if (!finishedAt) continue
        if (preferences.notifyForReply && previous && finishedAt > (replies.get(key) ?? 0)) notices.push("An agent reply is ready to review.")
        replies.set(key, finishedAt)
      }
    }
    seen.current = { requests: new Set([...previous?.requests ?? [], ...requests]), replies }
    if (!notices.length || document.hasFocus()) return
    void Promise.all([getCurrentWindow().isFocused(), isPermissionGranted()]).then(([focused, granted]) => {
      if (granted && !focused && !document.hasFocus()) sendNotification({
        title: "Helios",
        body: notices.length === 1 ? notices[0] : `${notices.length} new agent updates.`,
      })
    }).catch(console.error)
  }, [connecting, pending, preferences, projects, working])
}
