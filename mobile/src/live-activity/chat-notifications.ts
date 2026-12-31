import { requireOptionalNativeModule } from "expo"
import { router } from "expo-router"
import { useEffect, useRef } from "react"
import { AppState } from "react-native"
import type { InboxChat } from "@/hub"

const notifications = requireOptionalNativeModule("ExpoNotificationScheduler")
  ? require("expo-notifications") as typeof import("expo-notifications") : undefined

async function permission() {
  if (!notifications) return false
  if (process.env.EXPO_OS === "android") {
    await notifications.setNotificationChannelAsync("chats", { name: "Chats", importance: notifications.AndroidImportance.DEFAULT })
  }
  const current = await notifications.getPermissionsAsync()
  if (current.status !== "undetermined" || AppState.currentState !== "active") return current.granted
  return (await notifications.requestPermissionsAsync()).granted
}

/** Alert on new events only. Opening the phone or closing the desktop just sets the baseline. */
export function useChatNotifications(chats: InboxChat[], enabled: boolean, clear: boolean) {
  const previous = useRef<Map<string, InboxChat["status"]> | undefined>(undefined)
  const permitted = useRef<Promise<boolean> | undefined>(undefined)
  useEffect(() => {
    if (!notifications) return
    notifications.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: enabled, shouldShowList: enabled, shouldPlaySound: false, shouldSetBadge: false }),
    })
    if (clear) void notifications.getPresentedNotificationsAsync().then(items => Promise.all(items
      .filter(item => item.request.identifier.startsWith("chat-"))
      .map(item => notifications.dismissNotificationAsync(item.request.identifier)))).catch(() => {})
    if (!enabled) return
    permitted.current = permission().catch(() => false)
    const active = AppState.addEventListener("change", state => {
      if (state === "active") permitted.current = permission().catch(() => false)
    })
    const listener = notifications.addNotificationResponseReceivedListener(response => {
      const id = response.notification.request.content.data?.chatId
      if (typeof id === "string") router.navigate({ pathname: "/chat/[id]", params: { id } })
    })
    return () => { listener.remove(); active.remove(); permitted.current = undefined }
  }, [enabled, clear])

  useEffect(() => {
    const before = previous.current
    previous.current = enabled ? new Map(chats.map(chat => [chat.id, chat.status])) : undefined
    const allowed = permitted.current
    if (!notifications || !before || !allowed) return
    for (const chat of chats) {
      const last = before.get(chat.id)
      if (last === chat.status) continue
      const title = chat.status === "attention" ? "A chat needs your attention"
        : chat.status === "review" && (last === "working" || last === "attention") ? "A reply is ready" : undefined
      if (!title) continue
      void allowed.then(async granted => {
        if (!granted || allowed !== permitted.current || previous.current?.get(chat.id) !== chat.status) return
        const id = await notifications.scheduleNotificationAsync({
          identifier: "chat-" + chat.id, content: { title, data: { chatId: chat.id } },
          trigger: process.env.EXPO_OS === "android" ? { channelId: "chats" } : null,
        })
        if (allowed !== permitted.current) await notifications.dismissNotificationAsync(id)
      }).catch(() => {})
    }
  }, [chats, enabled])
}
