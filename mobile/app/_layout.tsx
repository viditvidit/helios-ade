import { DarkTheme, DefaultTheme, ThemeProvider } from "expo-router/react-navigation"
import { Stack } from "expo-router/stack"
import { StatusBar } from "expo-status-bar"
import { useColorScheme } from "react-native"
import { GestureHandlerRootView } from "react-native-gesture-handler"
import { KeyboardProvider } from "react-native-keyboard-controller"
import { useTheme } from "@/ui/theme"

export default function Layout() {
  const theme = useTheme()
  const base = useColorScheme() === "dark" ? DarkTheme : DefaultTheme
  const colors = { ...base.colors, background: theme.background, card: theme.background, text: theme.foreground, primary: theme.foreground, border: theme.border }
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <ThemeProvider value={{ ...base, colors }}>
          <Stack screenOptions={{ headerTransparent: process.env.EXPO_OS === "ios", headerShadowVisible: false, headerBackButtonDisplayMode: "minimal" }}>
            <Stack.Screen name="index" />
            <Stack.Screen name="status/[status]" />
            <Stack.Screen name="chat/[id]" />
            <Stack.Screen name="new" options={{ presentation: "modal" }} />
          </Stack>
        </ThemeProvider>
        <StatusBar style="auto" />
      </KeyboardProvider>
    </GestureHandlerRootView>
  )
}
