import { FlashList, type ListRenderItemInfo } from "@shopify/flash-list"
import { Stack } from "expo-router"
import { useCallback, useMemo, useState } from "react"
import { ActivityIndicator, Text, View } from "react-native"
import { hub, useConnection, useInbox, type InboxChat, type TileStatus } from "@/hub"
import { useTheme } from "@/ui/theme"
import { ChatRow, closeOpenRow } from "./chat-row"
import { activityGroup, filterChats, statusLabels } from "./groups"
import { useInboxView } from "./use-grouping"

/** The chats behind one Activity tile. */
export function StatusScreen({ status, computerId }: { status: TileStatus; computerId?: string }) {
  const theme = useTheme()
  const inbox = useInbox()
  const { sort } = useInboxView()
  const connection = useConnection()
  const live = connection.state === "live"
  const [refreshing, setRefreshing] = useState(false)

  const chats = useMemo(
    () => (inbox.loaded ? filterChats(inbox, computerId, "", sort).filter(chat => activityGroup(chat) === status) : []),
    [computerId, inbox, sort, status],
  )
  const computers = useMemo(() => new Map(inbox.computers.map(item => [item.id, item])), [inbox.computers])

  const handleRefresh = useCallback(() => {
    if (refreshing) return
    setRefreshing(true)
    void hub.refresh().catch(() => {}).finally(() => setRefreshing(false))
  }, [refreshing])

  const renderItem = useCallback(({ item }: ListRenderItemInfo<InboxChat>) => (
    <ChatRow chat={item} computer={computers.get(item.computerId)} showProject live={live} />
  ), [computers, live])

  return (
    <>
      <FlashList
        data={chats}
        keyExtractor={chat => chat.id}
        renderItem={renderItem}
        extraData={live}
        contentInsetAdjustmentBehavior="automatic"
        onScrollBeginDrag={closeOpenRow}
        refreshing={refreshing}
        onRefresh={handleRefresh}
        contentContainerStyle={{ paddingVertical: 8 }}
        ListEmptyComponent={
          !inbox.loaded ? (
            <View style={{ paddingVertical: 64, alignItems: "center" }}>
              <ActivityIndicator accessibilityLabel="Loading chats" color={theme.muted} />
            </View>
          ) : (
            <Text style={{ padding: 40, textAlign: "center", fontSize: 16, color: theme.muted }}>No chats here</Text>
          )
        }
      />
      <Stack.Screen.Title>{statusLabels[status]}</Stack.Screen.Title>
    </>
  )
}
