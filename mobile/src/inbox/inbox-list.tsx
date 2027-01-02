import { ArrowDown01Icon, ArrowRight01Icon, Folder01Icon } from "@hugeicons/core-free-icons"
import { FlashList, type ListRenderItemInfo } from "@shopify/flash-list"
import { memo, useCallback, useMemo, useState } from "react"
import { ActivityIndicator, Pressable, Text, View } from "react-native"
import { hub, useConnection, useInbox, type InboxChat } from "@/hub"
import { Icon } from "@/ui/icon"
import { useTheme } from "@/ui/theme"
import { ChatRow, closeOpenRow } from "./chat-row"
import { ComputerTabs } from "./computer-tabs"
import { ConnectionStatus } from "./connection-status"
import { filterChats, projectSections, statusSections, type InboxSection } from "./groups"
import { StatusTiles } from "./status-tiles"
import { setExpanded, useInboxView } from "./use-grouping"

type GroupItem = { id: string; title: string; count: number; open?: boolean; group: string }
type InboxListItem = GroupItem | InboxChat

type InboxListProps = {
  query?: string
  /** The computer new chats start on, or undefined while every computer shows. */
  onComputerChange: (computerId?: string) => void
  /** The open chat, highlighted when the list sits beside it. */
  selected?: string
  /** Replaces the push a row does by default. */
  onOpen?: (chatId: string) => void
  /** Set outside a navigation screen, where nothing else keeps the last rows clear of the edge. */
  bottomInset?: number
}

/** Shared by the Chats screen and the sidebar. */
export function InboxList({ query = "", onComputerChange, selected, onOpen, bottomInset }: InboxListProps) {
  const theme = useTheme()
  const inbox = useInbox()
  const connection = useConnection()
  const live = connection.state === "live"
  const { grouping, sort, expanded } = useInboxView()
  const [computer, setComputer] = useState("all")
  const [refreshing, setRefreshing] = useState(false)

  const computerId = computer === "all" ? undefined : computer
  const chats = useMemo(() => filterChats(inbox, computerId, query, sort), [inbox, computerId, query, sort])
  const searching = Boolean(query.trim())
  const byProject = grouping === "projects"

  const sections = useMemo<InboxSection[]>(() => {
    if (byProject) return projectSections(inbox, chats, sort)
    if (searching) return chats.length ? [{ id: "results", title: "Results", count: chats.length, data: chats }] : []
    return statusSections(chats)
  }, [byProject, chats, inbox, searching, sort])

  const items = useMemo<InboxListItem[]>(() => {
    if (!inbox.loaded) return []
    const rows: InboxListItem[] = []
    for (const [index, section] of sections.entries()) {
      if (!byProject && section.id === "completed") continue
      const id = `${grouping}:${section.id}`
      const open = searching ? undefined : expanded[id] ?? (!byProject || index === 0)
      rows.push({ id, group: byProject ? "project" : section.id, title: section.title, count: section.count, open })
      if (open === false) continue
      for (const chat of section.data) rows.push(chat)
    }
    return rows
  }, [byProject, expanded, grouping, inbox.loaded, searching, sections])

  const computers = useMemo(() => new Map(inbox.computers.map(item => [item.id, item])), [inbox.computers])

  const handleRefresh = useCallback(() => {
    if (refreshing) return
    setRefreshing(true)
    void hub.refresh().catch(() => {}).finally(() => setRefreshing(false))
  }, [refreshing])

  const renderItem = useCallback(({ item }: ListRenderItemInfo<InboxListItem>) => {
    if ("group" in item) return <GroupHeader {...item} />
    return <ChatRow chat={item} computer={computers.get(item.computerId)} showProject={!byProject} groupedByStatus={!byProject && !searching} live={live} selected={item.id === selected} onOpen={onOpen} />
  }, [byProject, computers, live, onOpen, searching, selected])

  const hasAnyChats = inbox.chats.length > 0
  const showComputers = inbox.loaded && inbox.computers.length > 1
  const showTiles = inbox.loaded && hasAnyChats && !byProject && !onOpen && !searching

  const selectComputer = useCallback((next: string) => {
    setComputer(next)
    onComputerChange(next === "all" ? undefined : next)
  }, [onComputerChange])

  const header = useMemo(() => (
    <View style={{ paddingTop: 4 }}>
      <ConnectionStatus connection={connection} />
      {showComputers && (
        <ComputerTabs label="Computers" all computers={inbox.computers} selected={computer} onSelect={selectComputer} />
      )}
      {showTiles && <StatusTiles sections={sections} computerId={computerId} />}
    </View>
  ), [computer, computerId, connection, inbox.computers, sections, selectComputer, showComputers, showTiles])

  const empty = useMemo(() => {
    if (!inbox.loaded) {
      return (
        <View style={{ paddingVertical: 64, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator accessibilityLabel="Loading chats" color={theme.muted} />
        </View>
      )
    }
    const label = searching ? "No matching chats" : hasAnyChats ? "No open chats" : "No chats yet"
    return (
      <Text style={{ padding: 48, textAlign: "center", fontSize: 16, color: theme.muted }}>
        {label}
      </Text>
    )
  }, [hasAnyChats, inbox.loaded, searching, theme.muted])

  return (
    <FlashList
      data={items}
      maintainVisibleContentPosition={{ disabled: true }}
      keyExtractor={item => item.id}
      getItemType={item => "group" in item ? "section" : "chat"}
      renderItem={renderItem}
      extraData={useMemo(() => ({ live, selected, sidebarLayout: inbox.sidebarLayout, models: inbox.models }), [inbox.models, inbox.sidebarLayout, live, selected])}
      contentInsetAdjustmentBehavior={bottomInset === undefined ? "automatic" : "never"}
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      onScrollBeginDrag={closeOpenRow}
      refreshing={refreshing}
      onRefresh={handleRefresh}
      contentContainerStyle={{ paddingBottom: bottomInset ?? 110 }}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
    />
  )
}

const GroupHeader = memo(function GroupHeader({ id, group, title, count, open }: GroupItem) {
  const theme = useTheme()
  return (
    <Pressable
      disabled={open === undefined}
      onPress={() => { closeOpenRow(); setExpanded([id], !open) }}
      accessibilityRole={open === undefined ? "header" : "button"}
      accessibilityState={{ expanded: open }}
      accessibilityLabel={`${title}, ${count} ${count === 1 ? "chat" : "chats"}`}
      style={({ pressed }) => ({
        flexDirection: "row", alignItems: "center", gap: 9, minHeight: 44, marginTop: 8,
        paddingHorizontal: 20, paddingVertical: 8, opacity: pressed ? 0.6 : 1,
      })}
    >
      {group === "project" && <Icon icon={Folder01Icon} size={19} />}
      <Text numberOfLines={1} style={{ flex: 1, fontSize: 16, fontWeight: "600", color: theme.foreground }}>{title}</Text>
      <Text style={{ fontSize: 14, color: theme.muted, fontVariant: ["tabular-nums"] }}>{count}</Text>
      {open !== undefined && <Icon icon={open ? ArrowDown01Icon : ArrowRight01Icon} size={17} color="muted" />}
    </Pressable>
  )
})
