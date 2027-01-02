import { PlusSignIcon } from "@hugeicons/core-free-icons"
import { Stack, useRouter } from "expo-router"
import { useState } from "react"
import { Pressable, Text } from "react-native"
import { useConnection, useInbox } from "@/hub"
import { FloatingBar } from "@/ui/floating-bar"
import { Icon } from "@/ui/icon"
import { Surface } from "@/ui/surface"
import { useTheme } from "@/ui/theme"
import { confirmUnpair } from "./connection-status"
import { InboxList } from "./inbox-list"
import { activityGroups } from "./groups"
import { groupingOptions, setExpanded, setInboxView, sortOptions, useInboxView } from "./use-grouping"

export function InboxScreen() {
  const theme = useTheme()
  const router = useRouter()
  const inbox = useInbox()
  const connection = useConnection()
  const { grouping, sort, compact } = useInboxView()
  function foldAll(open: boolean) {
    const ids = grouping === "projects" ? inbox.projects.map(project => project.id) : activityGroups
    setExpanded(ids.map(id => `${grouping}:${id}`), open)
  }
  const [query, setQuery] = useState("")
  const [computerId, setComputerId] = useState<string>()
  const canStartChat = inbox.loaded && inbox.projects.length > 0 && inbox.computers.length > 0

  return (
    <>
      <InboxList query={query} onComputerChange={setComputerId} />
      <Stack.Screen options={{ title: "" }} />
      <Stack.SearchBar
        placeholder="Search chats"
        placement="integratedButton"
        allowToolbarIntegration={false}
        onChangeText={event => setQuery(event.nativeEvent.text)}
        onCancelButtonPress={() => setQuery("")}
      />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon="ellipsis">
          <Stack.Toolbar.Menu inline title="View">
            {groupingOptions.map(({ value, label }) => (
              <Stack.Toolbar.MenuAction key={value} isOn={grouping === value} onPress={() => setInboxView({ grouping: value })}>{label}</Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
          <Stack.Toolbar.Menu title="Sort by" icon="arrow.up.arrow.down">
            {sortOptions.map(({ value, label }) => (
              <Stack.Toolbar.MenuAction key={value} isOn={sort === value} onPress={() => setInboxView({ sort: value })}>{label}</Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
          <Stack.Toolbar.Menu inline>
            <Stack.Toolbar.MenuAction isOn={compact} onPress={() => setInboxView({ compact: !compact })}>Compact rows</Stack.Toolbar.MenuAction>
            {!query.trim() && <Stack.Toolbar.MenuAction onPress={() => foldAll(false)}>Collapse all</Stack.Toolbar.MenuAction>}
            {!query.trim() && <Stack.Toolbar.MenuAction onPress={() => foldAll(true)}>Expand all</Stack.Toolbar.MenuAction>}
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
