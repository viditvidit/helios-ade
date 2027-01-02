import { DarkTheme, DefaultTheme, ThemeProvider } from "expo-router/react-navigation"
import { Stack } from "expo-router/stack"
import { StatusBar } from "expo-status-bar"
import { useEffect } from "react"
import { useColorScheme, View } from "react-native"
import { GestureHandlerRootView } from "react-native-gesture-handler"
import { KeyboardProvider } from "react-native-keyboard-controller"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { clearAllDrafts } from "@/chat/drafts"
import { useConnection } from "@/hub"
import { Sidebar } from "@/inbox/sidebar"
import { LiveActivitySync } from "@/live-activity"
import { usePairLink } from "@/pairing/pair-link"
import { usePanes } from "@/ui/panes"
import { useTheme } from "@/ui/theme"
import { EdgeSwipe } from "@/workbench"

export { RouteError as ErrorBoundary } from "@/ui/error-boundary"

export default function Layout() {
  const theme = useTheme()
  const connection = useConnection()
  const insets = useSafeAreaInsets()
  const { sidebar } = usePanes()
  const paired = connection.state !== "unpaired"
  // Pairing again after a removal keeps the chats and unsent messages behind it.
  const removed = connection.state === "blocked" && connection.reason === "removed"
  usePairLink(connection)

  useEffect(() => {
    if (!paired) clearAllDrafts()
  }, [paired])

  // Keep both screens below the navigation bar throughout an interactive back swipe.
  const solidHeader = { headerTransparent: false, headerBlurEffect: undefined, headerStyle: { backgroundColor: theme.background } }
  const base = useColorScheme() === "dark" ? DarkTheme : DefaultTheme
  const colors = { ...base.colors, background: theme.background, card: theme.background, text: theme.foreground, primary: theme.foreground, border: theme.border }
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <ThemeProvider value={{ ...base, colors }}>
          {/* The insets clear the strip iPhone Duo keeps for the clock and camera. */}
          {/* The navigation stays in place as the window changes, so an open chat survives folding and unfolding. */}
          <View style={{ flex: 1, flexDirection: "row", backgroundColor: theme.background, paddingLeft: insets.left }}>
            {paired && sidebar && <Sidebar />}
            <View style={{ flex: 1 }}>
              <Stack screenOptions={{ headerTransparent: process.env.EXPO_OS === "ios", headerBlurEffect: "systemChromeMaterial", scrollEdgeEffects: { top: "hidden", bottom: "hidden", left: "hidden", right: "hidden" }, headerShadowVisible: false, headerBackButtonDisplayMode: "minimal" }}>
                <Stack.Protected guard={paired} redirectTo={{ name: "pair" }}>
                  <Stack.Screen name="index" options={solidHeader} />
                  <Stack.Screen name="status/[status]" />
                  <Stack.Screen name="chat/[id]" options={solidHeader} />
                  <Stack.Screen name="changes/[id]" options={solidHeader} />
                  <Stack.Screen name="files/[id]" />
                  <Stack.Screen name="scratchpad/[id]" />
                  <Stack.Screen name="settings" />
                  <Stack.Screen name="usage" />
                  <Stack.Screen name="new" options={{ presentation: "modal" }} />
                </Stack.Protected>
                <Stack.Screen name="pair" options={{ headerShown: false, presentation: paired || removed ? "modal" : "card" }} />
                {/* Sample content only, so it opens before pairing too. */}
                <Stack.Screen name="live-activities" />
              </Stack>
            </View>
            {insets.right > 0 && <EdgeSwipe width={insets.right} />}
          </View>
        </ThemeProvider>
        <LiveActivitySync />
        <StatusBar style="auto" />
      </KeyboardProvider>
    </GestureHandlerRootView>
  )
}
