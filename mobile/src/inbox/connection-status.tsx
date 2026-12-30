import * as Haptics from "expo-haptics"
import { useEffect, useRef, useState } from "react"
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from "react-native"
import { clearAllDrafts } from "@/chat/drafts"
import { hub, type Connection } from "@/hub"
import { errorMessage } from "@/pairing/pair-link"
import { useTheme } from "@/ui/theme"

const showDelayMs = 1000

export function confirmUnpair(hubName: string, onDone?: () => void) {
  Alert.alert(
    `Unpair ${hubName}?`,
    "Saved chats, drafts and unsent messages will be removed from this phone.",
    [
      { text: "Cancel", style: "cancel" },
      {
        text: "Unpair",
        style: "destructive",
        onPress: () => {
          clearAllDrafts()
          void hub.unpair()
            .then(() => onDone?.())
            .catch(err => Alert.alert("Couldn’t unpair", errorMessage(err, "Try again.")))
        },
      },
    ],
  )
}

type VisibleConnection =
  | { state: "connecting"; hubName: string }
  | Extract<Connection, { state: "offline" | "blocked" }>

/** Delays showing brief reconnects (< ~1s) while keeping hard blocks and active retries immediate. */
export function useVisibleConnection(connection: Connection): VisibleConnection | null {
  const [visible, setVisible] = useState<VisibleConnection | null>(() =>
    connection.state === "blocked" ? connection : null,
  )
  const visibleRef = useRef(visible)
  visibleRef.current = visible

  useEffect(() => {
    if (connection.state === "live" || connection.state === "unpaired") {
      setVisible(null)
      return
    }
    const next: VisibleConnection = connection.state === "offline" || connection.state === "blocked"
      ? connection
      : { state: "connecting", hubName: connection.hubName }
    if (next.state === "blocked" || visibleRef.current !== null) {
      setVisible(next)
      return
    }
    const timer = setTimeout(() => setVisible(next), showDelayMs)
    return () => clearTimeout(timer)
  }, [connection])

  return visible
}

/** Quiet single-line connection state for the inbox header. Renders nothing while live. */
export function ConnectionStatus({ connection }: { connection: Connection }) {
  const theme = useTheme()
  const visible = useVisibleConnection(connection)
  if (!visible) return null

  const retry = () => {
    if (process.env.EXPO_OS === "ios") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    hub.retryConnection()
  }

  if (visible.state === "blocked") {
    const removed = visible.reason === "removed"
    const message = removed
      ? `Removed from ${visible.hubName}`
      : `Update Helios to reconnect to ${visible.hubName}`
    const actionLabel = removed ? "Pair again" : "Retry"
    const onPress = removed ? () => confirmUnpair(visible.hubName) : retry

    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${message}. ${actionLabel}`}
        accessibilityLiveRegion="polite"
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <View style={[styles.dot, { backgroundColor: removed ? theme.destructive : theme.attention }]} />
        <Text style={[styles.text, { color: removed ? theme.destructive : theme.attention }]}>
          {message}
        </Text>
        <Text style={[styles.action, { color: theme.foreground }]}>{actionLabel}</Text>
      </Pressable>
    )
  }

  if (visible.state === "connecting") {
    return (
      <Pressable
        onPress={retry}
        accessibilityRole="button"
        accessibilityLabel={`Connecting to ${visible.hubName}. Tap to retry`}
        accessibilityLiveRegion="polite"
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <ActivityIndicator size="small" color={theme.muted} style={styles.spinner} />
        <Text style={[styles.text, { color: theme.muted }]}>
          Connecting to {visible.hubName}…
        </Text>
      </Pressable>
    )
  }

  const message = visible.reason === "network"
    ? "Offline · No network"
    : `Offline · Can’t reach ${visible.hubName}`

  return (
    <Pressable
      onPress={retry}
      accessibilityRole="button"
      accessibilityLabel={`${message}. Tap to retry`}
      accessibilityLiveRegion="polite"
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={[styles.dot, { backgroundColor: theme.attention }]} />
      <Text style={[styles.text, { color: theme.muted }]}>{message}</Text>
      <Text style={[styles.action, { color: theme.foreground }]}>Retry</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 20,
    paddingVertical: 6,
  },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
  spinner: { transform: [{ scale: 0.72 }], marginHorizontal: -3 },
  text: { fontSize: 14, lineHeight: 20, flexShrink: 1 },
  action: { fontSize: 14, lineHeight: 20, fontWeight: "600" },
  pressed: { opacity: 0.6 },
})
