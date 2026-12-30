import { DarkTheme, DefaultTheme, ThemeProvider } from "expo-router/react-navigation"
import { Stack } from "expo-router/stack"
import { StatusBar } from "expo-status-bar"
import { useEffect } from "react"
import { useColorScheme } from "react-native"
import { GestureHandlerRootView } from "react-native-gesture-handler"
import { KeyboardProvider } from "react-native-keyboard-controller"
import { clearAllDrafts } from "@/chat/drafts"
import { useConnection } from "@/hub"
import { usePairLink } from "@/pairing/pair-link"
import { useTheme } from "@/ui/theme"

export default function Layout() {
  const theme = useTheme()
  const connection = useConnection()
  const paired = connection.state !== "unpaired"
  // Pairing again after a removal keeps the chats and unsent messages behind it.
  const removed = connection.state === "blocked" && connection.reason === "removed"
  usePairLink(connection)

  useEffect(() => {
    if (!paired) clearAllDrafts()
  }, [paired])

  const base = useColorScheme() === "dark" ? DarkTheme : DefaultTheme
  const colors = { ...base.colors, background: theme.background, card: theme.background, text: theme.foreground, primary: theme.foreground, border: theme.border }
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <ThemeProvider value={{ ...base, colors }}>
          <Stack screenOptions={{ headerTransparent: process.env.EXPO_OS === "ios", headerShadowVisible: false, headerBackButtonDisplayMode: "minimal" }}>
            <Stack.Protected guard={paired} redirectTo={{ name: "pair" }}>
              <Stack.Screen name="index" />
              <Stack.Screen name="status/[status]" />
              <Stack.Screen name="chat/[id]" />
              <Stack.Screen name="changes/[id]" />
              <Stack.Screen name="delegation/[id]" />
              <Stack.Screen name="settings" />
              <Stack.Screen name="new" options={{ presentation: "modal" }} />
            </Stack.Protected>
            <Stack.Screen name="pair" options={{ headerShown: false, presentation: paired || removed ? "modal" : "card" }} />
          </Stack>
        </ThemeProvider>
        <StatusBar style="auto" />
      </KeyboardProvider>
    </GestureHandlerRootView>
  )
}
