import { ArrowDown01Icon, ArrowRight01Icon, Folder01Icon } from "@hugeicons/core-free-icons"
import { FlashList, type ListRenderItemInfo } from "@shopify/flash-list"
import { memo, useCallback, useMemo, useState } from "react"
import { ActivityIndicator, Pressable, Text, View } from "react-native"
import { hub, useConnection, useInbox, type InboxChat } from "@/hub"
import { Icon } from "@/ui/icon"
import { useTheme } from "@/ui/theme"
import { UsageSummary } from "@/usage"
import { ChatRow, closeOpenRow } from "./chat-row"
import { ComputerTabs } from "./computer-tabs"
import { ConnectionStatus } from "./connection-status"
import { activitySections, filterChats, projectSections, statusSections, type InboxSection } from "./groups"
import { StatusTiles } from "./status-tiles"
import { useGrouping } from "./use-grouping"

type InboxListItem =
  | { kind: "section"; id: string; title: string; open?: boolean }
  | { kind: "project"; id: string; title: string; count: number; open: boolean }
  | { kind: "chat"; id: string; chat: InboxChat; last: boolean }

type InboxListProps = {
  query?: string
  /** Lists every status as a group that folds, as the desktop sidebar does, instead of tiles above the recent chats. */
  grouped?: boolean
  /** The computer new chats start on, or undefined while every computer shows. */
  onComputerChange: (computerId?: string) => void
  /** The open chat, highlighted when the list sits beside it. */
  selected?: string
  /** Replaces the push a row does by default. */
  onOpen?: (chatId: string) => void
  /** Set outside a navigation screen, where nothing else keeps the last rows clear of the edge. */
  bottomInset?: number
}

/** Activity or Projects, shared by the Chats screen and the sidebar. */
export function InboxList({ query = "", grouped = false, onComputerChange, selected, onOpen, bottomInset }: InboxListProps) {
  const theme = useTheme()
  const inbox = useInbox()
  const connection = useConnection()
  const live = connection.state === "live"
  const [grouping] = useGrouping()
  const [computer, setComputer] = useState("all")
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  const [refreshing, setRefreshing] = useState(false)

  const computerId = computer === "all" ? undefined : computer
  const chats = useMemo(() => filterChats(inbox, computerId, query), [inbox, computerId, query])
  const defaultProjectId = useMemo(() => filterChats(inbox, undefined)[0]?.projectId, [inbox])
  const searching = Boolean(query.trim())
  const byProject = grouping === "projects"

  const sections = useMemo<InboxSection[]>(() => {
    const isOpen = (id: string) => searching || (toggled[id] ?? id === defaultProjectId)
    if (byProject) return projectSections(inbox, chats, isOpen)
    if (searching) return chats.length ? [{ id: "results", title: "Results", count: chats.length, data: chats }] : []
    return grouped ? statusSections(chats) : activitySections(chats)
  }, [byProject, chats, defaultProjectId, grouped, inbox, searching, toggled])

  const items = useMemo<InboxListItem[]>(() => {
    if (!inbox.loaded) return []
    const rows: InboxListItem[] = []
    for (const section of sections) {
      if (byProject) {
        rows.push({
          kind: "project",
          id: `project:${section.id}`,
          title: section.title,
          count: section.count,
          open: searching || (toggled[section.id] ?? section.id === defaultProjectId),
        })
      } else {
        const open = !grouped || searching || (toggled[section.id] ?? true)
        rows.push({ kind: "section", id: `section:${section.id}`, title: section.title, open: grouped ? open : undefined })
        if (!open) continue
      }
      section.data.forEach((chat, index) => {
        rows.push({ kind: "chat", id: chat.id, chat, last: index === section.data.length - 1 })
      })
    }
    return rows
  }, [byProject, defaultProjectId, grouped, inbox.loaded, searching, sections, toggled])

  const computers = useMemo(() => new Map(inbox.computers.map(item => [item.id, item])), [inbox.computers])

  const toggleProject = useCallback((projectId: string) => {
    setToggled(current => {
      const wasOpen = current[projectId] ?? projectId === defaultProjectId
      return { ...current, [projectId]: !wasOpen }
    })
  }, [defaultProjectId])

  const handleRefresh = useCallback(() => {
    if (refreshing) return
    setRefreshing(true)
    void hub.refresh().catch(() => {}).finally(() => setRefreshing(false))
  }, [refreshing])

  const renderItem = useCallback(({ item }: ListRenderItemInfo<InboxListItem>) => {
    if (item.kind === "section") {
      const { id, open } = item
      return <SectionLabel title={item.title} open={open} onToggle={open === undefined ? undefined : () => setToggled(current => ({ ...current, [id.slice("section:".length)]: !open }))} />
    }
    if (item.kind === "project") {
      return (
        <ProjectHeader
          id={item.id.slice("project:".length)}
          title={item.title}
          count={item.count}
          open={item.open}
          onToggle={toggleProject}
        />
      )
    }
    return <ChatRow chat={item.chat} computer={computers.get(item.chat.computerId)} showProject={!byProject} last={item.last} live={live} selected={item.chat.id === selected} onOpen={onOpen} />
  }, [byProject, computers, live, onOpen, selected, toggleProject])

  const hasAnyChats = inbox.chats.length > 0
  const showComputers = inbox.loaded && inbox.computers.length > 1
  const showTiles = inbox.loaded && hasAnyChats && !grouped && !byProject && !searching

  const showUsage = inbox.loaded && !searching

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
      {showTiles && <StatusTiles chats={chats} computerId={computerId} />}
      {showUsage && <UsageSummary />}
    </View>
  ), [chats, computer, computerId, connection, inbox.computers, selectComputer, showComputers, showTiles, showUsage])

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
      keyExtractor={item => item.id}
      getItemType={item => item.kind}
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

const SectionLabel = memo(function SectionLabel({ title, open, onToggle }: { title: string; open?: boolean; onToggle?: () => void }) {
  const theme = useTheme()
  const label = (
    <Text accessibilityRole={onToggle ? undefined : "header"} style={{ paddingHorizontal: 20, paddingTop: onToggle ? 14 : 26, paddingBottom: onToggle ? 8 : 4, fontSize: 15, color: open === false ? theme.foreground : theme.muted }}>
      {title}
    </Text>
  )
  if (!onToggle) return label
  return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ expanded: open }} onPress={onToggle} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>{label}</Pressable>
})

const ProjectHeader = memo(function ProjectHeader({ id, title, count, open, onToggle }: {
  id: string
  title: string
  count: number
  open: boolean
  onToggle: (id: string) => void
}) {
  const theme = useTheme()
  return (
    <Pressable
      onPress={() => onToggle(id)}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={`${title}, ${count} ${count === 1 ? "chat" : "chats"}`}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        minHeight: 54,
        marginTop: 6,
        paddingHorizontal: 20,
        paddingVertical: 10,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Icon icon={Folder01Icon} size={22} />
      <Text style={{ flex: 1, fontSize: 17, fontWeight: "600", color: theme.foreground }}>{title}</Text>
      <Text style={{ fontSize: 15, color: theme.muted, fontVariant: ["tabular-nums"] }}>{count}</Text>
      <Icon icon={open ? ArrowDown01Icon : ArrowRight01Icon} size={18} color="muted" />
    </Pressable>
  )
})
