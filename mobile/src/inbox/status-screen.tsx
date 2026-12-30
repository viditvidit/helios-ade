import { Stack } from "expo-router"
import { FlatList, Text } from "react-native"
import { useInbox, type TileStatus } from "@/hub"
import { useTheme } from "@/ui/theme"
import { ChatRow, closeOpenRow } from "./chat-row"
import { filterChats, statusLabels } from "./groups"

/** The chats behind one Activity tile. */
export function StatusScreen({ status, computerId }: { status: TileStatus; computerId?: string }) {
  const theme = useTheme()
  const inbox = useInbox()
  const chats = filterChats(inbox, computerId).filter(chat => chat.status === status)
  const computers = new Map(inbox.computers.map(item => [item.id, item]))
  return (
    <>
      <FlatList data={chats} keyExtractor={chat => chat.id} contentInsetAdjustmentBehavior="automatic" onScrollBeginDrag={closeOpenRow}
        contentContainerStyle={{ paddingVertical: 8 }}
        ListEmptyComponent={<Text style={{ padding: 40, textAlign: "center", fontSize: 16, color: theme.muted }}>No chats here</Text>}
        renderItem={({ item, index }) => <ChatRow chat={item} computer={computers.get(item.computerId)} last={index === chats.length - 1} />} />
      <Stack.Screen.Title>{statusLabels[status]}</Stack.Screen.Title>
    </>
  )
}
