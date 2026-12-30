import { Alert02Icon, ArrowRight01Icon, WifiOff01Icon } from "@hugeicons/core-free-icons"
import * as Haptics from "expo-haptics"
import { Pressable, StyleSheet, Text, View } from "react-native"
import type { Computer } from "@/hub"
import { computerIcon } from "@/inbox/computer-tabs"
import { Icon } from "@/ui/icon"
import { useTheme } from "@/ui/theme"
import { SheetModal } from "./composer-controls"

/** Quiet inline banner shown in a chat when its execution computer is offline. */
export function DeviceOfflineBanner({ computer, onPress }: { computer: Computer; onPress: () => void }) {
  const theme = useTheme()
  if (computer.available) return null

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${computer.name} is offline. View details`}
      accessibilityLiveRegion="polite"
      style={({ pressed }) => [
        styles.banner,
        { backgroundColor: theme.attentionBackground, borderColor: theme.border },
        pressed && styles.pressed,
      ]}
    >
      <Icon icon={WifiOff01Icon} size={16} color="attention" />
      <Text numberOfLines={1} style={[styles.bannerText, { color: theme.foreground }]}>
        {computer.name} is offline
      </Text>
      <Icon icon={ArrowRight01Icon} size={16} color="muted" />
    </Pressable>
  )
}

/** Sheet explaining why an offline computer stays pinned rather than falling back locally. */
export function DeviceOfflineSheet({
  visible,
  onClose,
  computer,
  onRetry,
  onStartOnAnotherComputer,
}: {
  visible: boolean
  onClose: () => void
  computer: Computer
  onRetry: () => void
  onStartOnAnotherComputer?: () => void
}) {
  const theme = useTheme()
  const kind = computer.kind === "server" ? "Server" : "Laptop"

  const handleRetry = () => {
    if (process.env.EXPO_OS === "ios") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    onClose()
    onRetry()
  }

  return (
    <SheetModal visible={visible} title={`${computer.name} is offline`} onClose={onClose}>
      <View style={styles.content}>
        <View style={[styles.summaryCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <View style={styles.summaryRow}>
            <Icon icon={computerIcon(computer)} size={20} color="attention" />
            <View style={styles.summaryMain}>
              <Text numberOfLines={1} style={[styles.computerName, { color: theme.foreground }]}>{computer.name}</Text>
              <Text style={[styles.computerKind, { color: theme.muted }]}>{kind}</Text>
            </View>
            <View style={[styles.badge, { backgroundColor: theme.attentionBackground }]}>
              <Text style={[styles.badgeText, { color: theme.attention }]}>Offline</Text>
            </View>
          </View>
          {Boolean(computer.warning) && (
            <View style={[styles.warningRow, { borderTopColor: theme.border }]}>
              <Icon icon={Alert02Icon} size={16} color="attention" />
              <Text style={[styles.warningText, { color: theme.attention }]}>{computer.warning}</Text>
            </View>
          )}
        </View>

        <Text style={[styles.description, { color: theme.muted }]}>
          {computer.name} is currently offline. Helios keeps execution on this computer rather than falling back locally, so existing chats and sessions stay where they belong.
        </Text>

        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retry connection"
            onPress={handleRetry}
            style={({ pressed }) => [
              styles.button,
              { backgroundColor: theme.foreground },
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.buttonText, { color: theme.background }]}>Retry connection</Text>
          </Pressable>

          {onStartOnAnotherComputer && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="New chat on another computer"
              onPress={() => {
                onClose()
                onStartOnAnotherComputer()
              }}
              style={({ pressed }) => [
                styles.button,
                { backgroundColor: theme.secondary, borderColor: theme.border, borderWidth: StyleSheet.hairlineWidth },
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.buttonText, { color: theme.foreground }]}>New chat on another computer</Text>
            </Pressable>
          )}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Keep reading"
            onPress={onClose}
            style={({ pressed }) => [styles.ghostButton, pressed && styles.pressed]}
          >
            <Text style={[styles.ghostText, { color: theme.muted }]}>Keep reading</Text>
          </Pressable>
        </View>
      </View>
    </SheetModal>
  )
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    marginHorizontal: 16,
    marginVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
  },
  bannerText: { flex: 1, fontSize: 13.5, lineHeight: 18, fontWeight: "500" },
  content: { padding: 6, gap: 14 },
  summaryCard: {
    borderRadius: 14,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  summaryRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  summaryMain: { flex: 1, minWidth: 0, gap: 2 },
  computerName: { fontSize: 15.5, lineHeight: 20, fontWeight: "600" },
  computerKind: { fontSize: 12.5, lineHeight: 17 },
  badge: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  badgeText: { fontSize: 12, lineHeight: 16, fontWeight: "600" },
  warningRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  warningText: { flex: 1, fontSize: 13.5, lineHeight: 18, fontWeight: "500" },
  description: { fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  actions: { gap: 8, paddingTop: 2 },
  button: {
    minHeight: 48,
    borderRadius: 14,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  buttonText: { fontSize: 15.5, lineHeight: 20, fontWeight: "600" },
  ghostButton: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
  },
  ghostText: { fontSize: 15, lineHeight: 20, fontWeight: "500" },
  pressed: { opacity: 0.65 },
})
