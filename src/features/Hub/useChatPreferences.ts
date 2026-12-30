import { useEffect, useRef, useState } from "react"
import { usePublishNotices } from "@/shared/ChatNotices"
import type { ChatPreferenceChange, ChatPreferences } from "@/shared/chatActivity"
import { usePreference, useReadPreferences } from "@/shared/PreferencesProvider"
import type { HubClient } from "./client"

function changes(next: ChatPreferences, prior?: ChatPreferences) {
  const pins = new Set(next.pinnedChats)
  const previous = new Set(prior?.pinnedChats)
  const ids = new Set([...pins, ...previous, ...Object.keys(next.readReplies),
    ...Object.keys(next.chatLifecycle), ...Object.keys(prior?.chatLifecycle ?? {})])
  const result: ChatPreferenceChange[] = []
  for (const id of ids) {
    const change: ChatPreferenceChange = { id }
    if (pins.has(id) !== previous.has(id)) change.pinned = pins.has(id)
    if (next.readReplies[id] > (prior?.readReplies[id] ?? 0)) change.readAt = next.readReplies[id]
    if (JSON.stringify(next.chatLifecycle[id]) !== JSON.stringify(prior?.chatLifecycle[id])) change.lifecycle = next.chatLifecycle[id] ?? null
    if (Object.keys(change).length > 1) result.push(change)
  }
  return result
}

// The main window also observes detached windows through the shared preference store.
export function useChatPreferences(client?: HubClient) {
  const read = useReadPreferences()
  const update = usePreference(state => state.update)
  const pins = usePreference(state => state.preferences.pinnedChats)
  const lifecycle = usePreference(state => state.preferences.chatLifecycle)
  const replies = usePreference(state => state.preferences.readReplies)
  const sync = useRef<() => void>(undefined)
  const [error, setError] = useState("")
  usePublishNotices("chat-preferences", error ? [{ id: "chat-preferences", tone: "warning", text: error,
    action: { label: "Retry", run: () => client?.preferencesChanged?.() } }] : [])

  useEffect(() => {
    if (!client) return
    let local: ChatPreferences = read()
    const seed = { seed: true, reviewStartedAt: local.reviewStartedAt, changes: changes(local) }
    let initial = true
    let busy = false
    let refresh = false
    let closed = false
    const pending: ChatPreferenceChange[] = []
    async function flush() {
      if (busy || closed) return
      busy = true
      try {
        while (!closed && (initial || pending.length || refresh)) {
          const count = initial ? 0 : pending.length
          refresh = false
          const body = initial ? seed : count ? { changes: pending.slice() } : undefined
          const saved = await client!.api<ChatPreferences>("/chat-preferences", body)
          initial = false
          pending.splice(0, count)
          if (closed || pending.length || refresh) continue
          setError("")
          // Keep an edit made while the request was in flight. Its patch goes out on the next render.
          const current = read()
          if (changes(current, local).length) continue
          if (saved.reviewStartedAt !== local.reviewStartedAt || changes(local, saved).length || changes(saved, local).length) {
            local = saved
            update(saved)
          }
        }
      } catch (error) {
        if (!closed) setError(`Couldn’t sync chat preferences. ${String(error)}`)
      } finally { busy = false }
    }
    sync.current = () => {
      const next = read()
      pending.push(...changes(next, local))
      local = next
      void flush()
    }
    client.preferencesChanged = () => { refresh = true; void flush() }
    void flush()
    return () => { closed = true; client.preferencesChanged = undefined; sync.current = undefined }
  }, [client, read, update])

  useEffect(() => { sync.current?.() }, [pins, replies, lifecycle])
}
