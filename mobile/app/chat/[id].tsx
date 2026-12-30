import { Stack, useIsFocused, useLocalSearchParams, useRouter } from "expo-router"
import { useEffect } from "react"
import { Text, View } from "react-native"
import { Composer, Transcript } from "@/chat"
import { hub, useChat } from "@/hub"
import { confirmDelete } from "@/inbox/confirm-delete"
import { FloatingBar } from "@/ui/floating-bar"
import { useTheme } from "@/ui/theme"

export default function Chat() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const theme = useTheme()
  const detail = useChat(id)
  const focused = useIsFocused()
  const unread = detail?.chat.status === "review"
  useEffect(() => { if (focused && unread) hub.markRead(id) }, [focused, unread, id])

  if (!detail) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ color: theme.muted, fontSize: 16 }}>This chat is no longer available.</Text>
        <Stack.Screen.Title>Chat</Stack.Screen.Title>
      </View>
    )
  }
  const { chat } = detail
  const working = chat.status === "working"
  const completed = chat.status === "completed"
  return (
    <>
      <Transcript detail={detail} onAnswer={answer => hub.answer(id, answer)} />
      <Stack.Screen.Title>{chat.title}</Stack.Screen.Title>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon="ellipsis" title="Chat actions">
          <Stack.Toolbar.MenuAction icon={chat.pinned ? "pin.slash" : "pin"} onPress={() => hub.setPinned(id, !chat.pinned)}>
            {chat.pinned ? "Unpin" : "Pin"}
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon={completed ? "arrow.uturn.backward" : "checkmark"} disabled={working} onPress={() => hub.setCompleted(id, !completed)}>
            {completed ? "Reopen" : "Mark completed"}
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon="trash" destructive onPress={() => confirmDelete(chat, () => { router.back(); hub.deleteChat(id) })}>
            Delete
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      <FloatingBar>
        <Composer placeholder="Follow up" onSend={prompt => hub.send(id, prompt)} onStop={working ? () => hub.stop(id) : undefined} />
      </FloatingBar>
    </>
  )
}
