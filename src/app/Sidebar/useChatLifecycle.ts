import { useEffect } from "react"
import { summaryOf, type Project } from "@/features/Sessions"
import { useWorkspacePreferences, type ChatLifecycle } from "@/shared/PreferencesProvider"

export function useChatLifecycle(projects: Project[]) {
  const { preferences, update } = useWorkspacePreferences()
  const { chatLifecycle } = preferences
  const lifecycle = new Map<string, ChatLifecycle>()
  const reopened: string[] = []

  for (const project of projects) {
    for (const chat of project.sessions) {
      const state = chatLifecycle[chat.id]
      if (state?.state !== "completed" || !state.manual) continue
      if ((summaryOf(chat).lastAcceptedPromptAt ?? 0) > state.at) reopened.push(chat.id)
      else lifecycle.set(chat.id, state)
    }
  }

  useEffect(() => {
    if (!reopened.length) return
    update(current => {
      const next = { ...current.chatLifecycle }
      for (const id of reopened) {
        if (next[id] === chatLifecycle[id]) delete next[id]
      }
      return { chatLifecycle: next }
    })
  })

  function markCompleted(ids: readonly string[]) {
    if (!ids.length) return
    const at = Date.now()
    update(current => {
      const next = { ...current.chatLifecycle }
      for (const id of ids) next[id] = { state: "completed", at, manual: true }
      return { chatLifecycle: next }
    })
  }

  return { lifecycle, markCompleted }
}
