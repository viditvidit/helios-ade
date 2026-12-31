import { ArrowRight01Icon, WifiOff01Icon } from "@hugeicons/core-free-icons"
import * as Haptics from "expo-haptics"
import { Pressable, StyleSheet, Text, View } from "react-native"
import type { Computer } from "@/hub"
import { computerIcon } from "@/inbox/computer-tabs"
import { BottomSheet } from "@/ui/bottom-sheet"
import { Icon } from "@/ui/icon"
import { SheetButton, SheetRow } from "@/ui/sheet-row"
import { useTheme } from "@/ui/theme"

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
    <BottomSheet visible={visible} title={`${computer.name} is offline`} onClose={onClose}>
      <SheetRow
        title={computer.name}
        subtitle={computer.warning ?? kind}
        subtitleColor={computer.warning ? "attention" : "muted"}
        icon={<Icon icon={computerIcon(computer)} size={21} color="attention" />}
      />
      <Text style={[styles.description, { color: theme.muted }]}>
        Helios keeps this chat on {computer.name} instead of moving it to another computer. You can keep reading it here.
      </Text>
      <View style={styles.actions}>
        <SheetButton label="Retry connection" onPress={handleRetry} />
        {onStartOnAnotherComputer && (
          <SheetButton quiet label="New chat on another computer" onPress={() => { onClose(); onStartOnAnotherComputer() }} />
        )}
      </View>
    </BottomSheet>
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
  description: { fontSize: 15, lineHeight: 22, paddingHorizontal: 22, paddingTop: 4 },
  actions: { gap: 10, paddingTop: 20 },
  pressed: { opacity: 0.65 },
})
