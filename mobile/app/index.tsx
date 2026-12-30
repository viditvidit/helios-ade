import { Stack } from "expo-router"
import { Text, View } from "react-native"
import { InboxScreen } from "@/inbox/inbox-screen"
import { SidebarButton } from "@/inbox/sidebar-button"
import { usePanes } from "@/ui/panes"
import { useTheme } from "@/ui/theme"

/** The chat list, or an empty pane when the sidebar already shows the list. */
export default function Index() {
  const { wide, sidebar } = usePanes()
  return (
    <>
      {sidebar ? <NoChat /> : <InboxScreen />}
      {wide && !sidebar && <SidebarButton />}
    </>
  )
}

function NoChat() {
  const theme = useTheme()
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24 }}>
      <Text style={{ fontSize: 16, color: theme.muted }}>Choose a chat</Text>
      <Stack.Screen options={{ title: "" }} />
    </View>
  )
}
