import type { ErrorBoundaryProps } from "expo-router"
import { Component, type ReactNode } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { useTheme } from "./theme"

type Props = { children: ReactNode; fallback: ReactNode; /** Drawing is tried again when this changes. */ resetKey: unknown }

/** Keeps one piece of content that cannot be drawn from closing the app. */
export class ContentBoundary extends Component<Props, { failed: boolean; key: unknown }> {
  state = { failed: false, key: this.props.resetKey }

  static getDerivedStateFromError() { return { failed: true } }

  static getDerivedStateFromProps({ resetKey }: Props, { key }: { key: unknown }) {
    return key === resetKey ? null : { failed: false, key: resetKey }
  }

  render() { return this.state.failed ? this.props.fallback : this.props.children }
}

/** What a route shows when it fails to draw. Routes export it as `ErrorBoundary`. */
export function RouteError({ error, retry }: ErrorBoundaryProps) {
  const theme = useTheme()
  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.foreground }]}>This screen couldn’t open</Text>
      <Text selectable numberOfLines={6} style={[styles.detail, { color: theme.muted }]}>{error.message}</Text>
      <Pressable accessibilityRole="button" onPress={() => { void retry() }} style={({ pressed }) => [styles.button, { backgroundColor: theme.foreground }, pressed && styles.pressed]}>
        <Text style={[styles.label, { color: theme.background }]}>Try again</Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, padding: 32 },
  title: { fontSize: 19, lineHeight: 26, fontWeight: "600" },
  detail: { fontSize: 14, lineHeight: 20, textAlign: "center" },
  button: { minHeight: 44, justifyContent: "center", borderRadius: 14, borderCurve: "continuous", paddingHorizontal: 22, marginTop: 8 },
  label: { fontSize: 16, fontWeight: "600" },
  pressed: { opacity: 0.6 },
})
