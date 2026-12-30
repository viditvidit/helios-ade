import { ArrowDown01Icon, ArrowRight01Icon, Folder01Icon, PlusSignIcon } from "@hugeicons/core-free-icons"
import { Stack, useRouter } from "expo-router"
import { useMemo, useState } from "react"
import { Pressable, SectionList, Text, View } from "react-native"
import { useInbox } from "@/hub"
import { FloatingBar } from "@/ui/floating-bar"
import { Icon } from "@/ui/icon"
import { Surface } from "@/ui/surface"
import { useTheme } from "@/ui/theme"
import { ChatRow, closeOpenRow } from "./chat-row"
import { ComputerTabs } from "./computer-tabs"
import { activitySections, filterChats, projectSections, type InboxSection } from "./groups"
import { StatusTiles } from "./status-tiles"
import { useGrouping } from "./use-grouping"

export function InboxScreen() {
  const theme = useTheme()
  const router = useRouter()
  const inbox = useInbox()
  const [grouping, setGrouping] = useGrouping()
  const [computer, setComputer] = useState("all")
  const [query, setQuery] = useState("")
  // Only the most recent project starts open.
  const [toggled, setToggled] = useState<Record<string, boolean>>(() => {
    const recent = filterChats(inbox, undefined)[0]
    return recent ? { [recent.projectId]: true } : {}
  })
  const computerId = computer === "all" ? undefined : computer
  const chats = useMemo(() => filterChats(inbox, computerId, query), [inbox, computerId, query])
  const searching = Boolean(query.trim())
  const isOpen = (id: string) => searching || Boolean(toggled[id])
  const byProject = grouping === "projects"
  // A search also finds completed chats, which Activity otherwise keeps behind their tile.
  const sections = byProject ? projectSections(inbox, chats, isOpen)
    : searching ? (chats.length ? [{ id: "results", title: "Results", count: chats.length, data: chats }] : [])
    : activitySections(chats)
  const computers = new Map(inbox.computers.map(item => [item.id, item]))

  return (
    <>
      <SectionList sections={sections} keyExtractor={chat => chat.id} contentInsetAdjustmentBehavior="automatic" stickySectionHeadersEnabled={false}
        keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" onScrollBeginDrag={closeOpenRow} contentContainerStyle={{ paddingBottom: 110 }}
        ListHeaderComponent={
          <View style={{ paddingTop: 6 }}>
            <ComputerTabs label="Computers" all computers={inbox.computers} selected={computer} onSelect={setComputer} />
            {!byProject && !searching && <StatusTiles chats={chats} computerId={computerId} />}
          </View>
        }
        ListEmptyComponent={
          <Text style={{ padding: 40, textAlign: "center", fontSize: 16, color: theme.muted }}>{searching ? "No matching chats" : "No open chats"}</Text>
        }
        renderSectionHeader={({ section }) => byProject
          ? <ProjectHeader section={section} open={isOpen(section.id)} onToggle={() => setToggled(current => ({ ...current, [section.id]: !current[section.id] }))} />
          : <Text accessibilityRole="header" style={{ paddingHorizontal: 20, paddingTop: 26, paddingBottom: 4, fontSize: 15, color: theme.muted }}>{section.title}</Text>}
        renderItem={({ item, index, section }) =>
          <ChatRow chat={item} computer={computers.get(item.computerId)} last={index === section.data.length - 1} />} />
      <Stack.Screen.Title large>Chats</Stack.Screen.Title>
      <Stack.SearchBar placeholder="Search chats" placement="integratedButton" allowToolbarIntegration={false} onChangeText={event => setQuery(event.nativeEvent.text)} onCancelButtonPress={() => setQuery("")} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon="ellipsis" title="Group by">
          <Stack.Toolbar.MenuAction isOn={!byProject} onPress={() => setGrouping("activity")}>Activity</Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction isOn={byProject} onPress={() => setGrouping("projects")}>Projects</Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      <FloatingBar>
        <Pressable accessibilityRole="button" accessibilityLabel="New chat"
          onPress={() => router.push({ pathname: "/new", params: computerId ? { computer: computerId } : {} })}>
          <Surface style={{ height: 52, borderRadius: 26, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18 }}>
            <Icon icon={PlusSignIcon} size={22} />
            <Text style={{ fontSize: 17, color: theme.muted }}>New chat</Text>
          </Surface>
        </Pressable>
      </FloatingBar>
    </>
  )
}

function ProjectHeader({ section, open, onToggle }: { section: InboxSection; open: boolean; onToggle: () => void }) {
  const theme = useTheme()
  return (
    <Pressable onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${section.title}, ${section.count} chats`}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 54, marginTop: 6, paddingHorizontal: 20, opacity: pressed ? 0.6 : 1 })}>
      <Icon icon={Folder01Icon} size={22} />
      <Text style={{ flex: 1, fontSize: 17, fontWeight: "600", color: theme.foreground }}>{section.title}</Text>
      <Text style={{ fontSize: 15, color: theme.muted, fontVariant: ["tabular-nums"] }}>{section.count}</Text>
      <Icon icon={open ? ArrowDown01Icon : ArrowRight01Icon} size={18} color="muted" />
    </Pressable>
  )
}
