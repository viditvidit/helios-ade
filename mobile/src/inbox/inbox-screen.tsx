import { ArrowDown01Icon, ArrowRight01Icon, Folder01Icon, PlusSignIcon } from "@hugeicons/core-free-icons"
import { FlashList, type ListRenderItemInfo } from "@shopify/flash-list"
import { Stack, useRouter } from "expo-router"
import { memo, useCallback, useMemo, useState } from "react"
import { ActivityIndicator, Pressable, Text, View } from "react-native"
import { hub, useConnection, useInbox, type InboxChat } from "@/hub"
import { FloatingBar } from "@/ui/floating-bar"
import { Icon } from "@/ui/icon"
import { Surface } from "@/ui/surface"
import { useTheme } from "@/ui/theme"
import { ChatRow, closeOpenRow } from "./chat-row"
import { ComputerTabs } from "./computer-tabs"
import { confirmUnpair, ConnectionStatus } from "./connection-status"
import { activitySections, filterChats, projectSections, type InboxSection } from "./groups"
import { StatusTiles } from "./status-tiles"
import { useGrouping } from "./use-grouping"

type InboxListItem =
  | { kind: "section"; id: string; title: string }
  | { kind: "project"; id: string; title: string; count: number; open: boolean }
  | { kind: "chat"; id: string; chat: InboxChat; last: boolean }

export function InboxScreen() {
  const theme = useTheme()
  const router = useRouter()
  const inbox = useInbox()
  const connection = useConnection()
  const live = connection.state === "live"
  const [grouping, setGrouping] = useGrouping()
  const [computer, setComputer] = useState("all")
  const [query, setQuery] = useState("")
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
    return activitySections(chats)
  }, [byProject, chats, defaultProjectId, inbox, searching, toggled])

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
        rows.push({ kind: "section", id: `section:${section.id}`, title: section.title })
      }
      section.data.forEach((chat, index) => {
        rows.push({ kind: "chat", id: chat.id, chat, last: index === section.data.length - 1 })
      })
    }
    return rows
  }, [byProject, defaultProjectId, inbox.loaded, searching, sections, toggled])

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
      return <SectionLabel title={item.title} />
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
    return <ChatRow chat={item.chat} computer={computers.get(item.chat.computerId)} showProject={!byProject} last={item.last} live={live} />
  }, [byProject, computers, live, toggleProject])

  const hasAnyChats = inbox.chats.length > 0
  const showComputers = inbox.loaded && inbox.computers.length > 1
  const showTiles = inbox.loaded && hasAnyChats && !byProject && !searching
  const canStartChat = inbox.loaded && inbox.projects.length > 0 && inbox.computers.length > 0

  const header = useMemo(() => (
    <View style={{ paddingTop: 4 }}>
      <ConnectionStatus connection={connection} />
      {showComputers && (
        <ComputerTabs label="Computers" all computers={inbox.computers} selected={computer} onSelect={setComputer} />
      )}
      {showTiles && <StatusTiles chats={chats} computerId={computerId} />}
    </View>
  ), [chats, computer, computerId, connection, inbox.computers, showComputers, showTiles])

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
    <>
      <FlashList
        data={items}
        keyExtractor={item => item.id}
        getItemType={item => item.kind}
        renderItem={renderItem}
        extraData={useMemo(() => ({ live, sidebarLayout: inbox.sidebarLayout, models: inbox.models }), [inbox.models, inbox.sidebarLayout, live])}
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={closeOpenRow}
        refreshing={refreshing}
        onRefresh={handleRefresh}
        contentContainerStyle={{ paddingBottom: 110 }}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
      />
      <Stack.Screen.Title large>Chats</Stack.Screen.Title>
      <Stack.SearchBar
        placeholder="Search chats"
        placement="integratedButton"
        allowToolbarIntegration={false}
        onChangeText={event => setQuery(event.nativeEvent.text)}
        onCancelButtonPress={() => setQuery("")}
      />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon="ellipsis">
          <Stack.Toolbar.Menu inline title="Group by">
            <Stack.Toolbar.MenuAction isOn={!byProject} onPress={() => setGrouping("activity")}>Activity</Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction isOn={byProject} onPress={() => setGrouping("projects")}>Projects</Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
          <Stack.Toolbar.Menu inline>
            <Stack.Toolbar.MenuAction icon="gearshape" onPress={() => router.push("/settings")}>
              Settings
            </Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
          {connection.state !== "unpaired" && (
            <Stack.Toolbar.Menu inline>
              <Stack.Toolbar.MenuAction
                icon="xmark.circle"
                destructive
                onPress={() => confirmUnpair(connection.hubName)}
              >
                Unpair
              </Stack.Toolbar.MenuAction>
            </Stack.Toolbar.Menu>
          )}
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      {canStartChat && (
        <FloatingBar>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New chat"
            onPress={() => router.push({ pathname: "/new", params: computerId ? { computer: computerId } : {} })}
          >
            <Surface style={{ minHeight: 52, borderRadius: 26, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingVertical: 12 }}>
              <Icon icon={PlusSignIcon} size={22} />
              <Text style={{ fontSize: 17, color: theme.muted }}>New chat</Text>
            </Surface>
          </Pressable>
        </FloatingBar>
      )}
    </>
  )
}

const SectionLabel = memo(function SectionLabel({ title }: { title: string }) {
  const theme = useTheme()
  return (
    <Text accessibilityRole="header" style={{ paddingHorizontal: 20, paddingTop: 26, paddingBottom: 4, fontSize: 15, color: theme.muted }}>
      {title}
    </Text>
  )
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
