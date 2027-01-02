import { Stack } from "expo-router"
import { Text, View } from "react-native"
import { InboxScreen } from "@/inbox/inbox-screen"
import { HeliosTitle } from "@/ui/helios-mark"
import { setSidebar, usePanes } from "@/ui/panes"
import { sidebarLeft } from "@/ui/toolbar-icons"
import { useTheme } from "@/ui/theme"

/** The chat list, or an empty pane when the sidebar already shows the list. */
export { RouteError as ErrorBoundary } from "@/ui/error-boundary"

export default function Index() {
  const { wide, sidebar } = usePanes()
  return (
    <>
      {sidebar ? <NoChat /> : <InboxScreen />}
      {!sidebar && (
        <Stack.Toolbar placement="left">
          {wide && <Stack.Toolbar.Button icon={sidebarLeft} accessibilityLabel="Show sidebar" onPress={() => setSidebar(true)} />}
          <Stack.Toolbar.View hidesSharedBackground><HeliosTitle /></Stack.Toolbar.View>
        </Stack.Toolbar>
      )}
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
