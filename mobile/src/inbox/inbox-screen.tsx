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
import { useGrouping } from "./use-grouping"

export function InboxScreen() {
  const theme = useTheme()
  const router = useRouter()
  const inbox = useInbox()
  const connection = useConnection()
  const [grouping, setGrouping] = useGrouping()
  const byProject = grouping === "projects"
  const [query, setQuery] = useState("")
  const [computerId, setComputerId] = useState<string>()
  const canStartChat = inbox.loaded && inbox.projects.length > 0 && inbox.computers.length > 0

  return (
    <>
      <InboxList query={query} onComputerChange={setComputerId} />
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
            <Stack.Toolbar.MenuAction icon="gauge.with.needle" onPress={() => router.push("/usage")}>
              Usage
            </Stack.Toolbar.MenuAction>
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
