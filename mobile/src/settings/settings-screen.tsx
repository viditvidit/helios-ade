import {
  Alert02Icon,
  ArrowRight01Icon,
  LaptopIcon,
  QrCodeIcon,
  RefreshIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons"
import * as Haptics from "expo-haptics"
import { useRouter } from "expo-router"
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import { hub, useConnection, useInbox, type Connection } from "@/hub"
import { computerIcon } from "@/inbox/computer-tabs"
import { confirmUnpair } from "@/inbox/connection-status"
import { useGrouping, type Grouping } from "@/inbox/use-grouping"
import { Icon } from "@/ui/icon"
import { useTheme, type Theme } from "@/ui/theme"

const groupingOptions: { value: Grouping; label: string; detail: string }[] = [
  { value: "activity", label: "Activity", detail: "Needs attention, working, and review" },
  { value: "projects", label: "Projects", detail: "Grouped by repository" },
]

function connectionBadge(connection: Connection, theme: Theme): { label: string; detail?: string; fg: string; bg: string } {
  switch (connection.state) {
    case "live":
      return { label: "Live", fg: theme.success, bg: theme.successBackground }
    case "connecting":
      return { label: "Connecting", fg: theme.muted, bg: theme.secondary }
    case "offline":
      return {
        label: "Offline",
        detail: connection.reason === "network" ? "No network" : `Can’t reach ${connection.hubName}`,
        fg: theme.attention,
        bg: theme.attentionBackground,
      }
    case "blocked":
      return connection.reason === "removed"
        ? { label: "Removed", detail: "This phone was removed on the computer", fg: theme.destructive, bg: theme.destructiveBackground }
        : { label: "Update required", detail: "Update Helios to reconnect", fg: theme.attention, bg: theme.attentionBackground }
    case "unpaired":
      return { label: "Not paired", fg: theme.muted, bg: theme.secondary }
  }
}

export function SettingsScreen() {
  const theme = useTheme()
  const router = useRouter()
  const connection = useConnection()
  const inbox = useInbox()
  const [grouping, setGrouping] = useGrouping()

  const badge = connectionBadge(connection, theme)
  const canRetry = connection.state === "offline" || (connection.state === "blocked" && connection.reason === "version")

  const retry = () => {
    if (process.env.EXPO_OS === "ios") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    hub.retryConnection()
  }

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ flex: 1, backgroundColor: theme.background }}
      contentContainerStyle={styles.container}
    >
      <View style={styles.section}>
        <Text accessibilityRole="header" style={[styles.heading, { color: theme.muted }]}>Paired computer</Text>
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          {connection.state === "unpaired" ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Pair a computer"
              onPress={() => router.push("/pair")}
              style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.secondary }]}
            >
              <Icon icon={QrCodeIcon} size={18} color="foreground" />
              <Text style={[styles.rowMain, styles.rowTitle, { color: theme.foreground }]}>Pair a computer</Text>
              <Icon icon={ArrowRight01Icon} size={18} color="muted" />
            </Pressable>
          ) : (
            <>
              <View style={styles.row}>
                <Icon icon={LaptopIcon} size={18} color="foreground" />
                <View style={styles.rowMain}>
                  <Text numberOfLines={1} style={[styles.rowTitle, { color: theme.foreground }]}>{connection.hubName}</Text>
                  {Boolean(badge.detail) && (
                    <Text style={[styles.rowSub, { color: theme.muted }]}>{badge.detail}</Text>
                  )}
                </View>
                <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                  <Text style={[styles.badgeText, { color: badge.fg }]}>{badge.label}</Text>
                </View>
              </View>

              {canRetry && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Retry connection"
                  onPress={retry}
                  style={({ pressed }) => [
                    styles.row,
                    styles.rowBorder,
                    { borderTopColor: theme.border },
                    pressed && { backgroundColor: theme.secondary },
                  ]}
                >
                  <Icon icon={RefreshIcon} size={18} color="foreground" />
                  <Text style={[styles.rowMain, styles.rowTitle, { color: theme.foreground }]}>Retry connection</Text>
                </Pressable>
              )}

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Pair another computer"
                onPress={() => router.push("/pair")}
                style={({ pressed }) => [
                  styles.row,
                  styles.rowBorder,
                  { borderTopColor: theme.border },
                  pressed && { backgroundColor: theme.secondary },
                ]}
              >
                <Icon icon={QrCodeIcon} size={18} color="foreground" />
                <Text style={[styles.rowMain, styles.rowTitle, { color: theme.foreground }]}>Pair another computer</Text>
                <Icon icon={ArrowRight01Icon} size={18} color="muted" />
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Unpair ${connection.hubName}`}
                onPress={() => confirmUnpair(connection.hubName)}
                style={({ pressed }) => [
                  styles.row,
                  styles.rowBorder,
                  { borderTopColor: theme.border },
                  pressed && { backgroundColor: theme.secondary },
                ]}
              >
                <Text style={[styles.rowTitle, { color: theme.destructive }]}>Unpair this phone</Text>
              </Pressable>
            </>
          )}
        </View>
      </View>

      <View style={styles.section}>
        <Text accessibilityRole="header" style={[styles.heading, { color: theme.muted }]}>Computers</Text>
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          {!inbox.loaded && !inbox.computers.length ? (
            <View style={styles.emptyRow}>
              <ActivityIndicator size="small" color={theme.muted} accessibilityLabel="Loading computers" />
              <Text style={[styles.rowSub, { color: theme.muted }]}>Loading computers…</Text>
            </View>
          ) : !inbox.computers.length ? (
            <View style={styles.emptyRow}>
              <Text style={[styles.rowSub, { color: theme.muted }]}>No computers yet</Text>
            </View>
          ) : (
            inbox.computers.map((computer, index) => {
              const kind = computer.kind === "server" ? "Server" : "Laptop"
              return (
                <View
                  key={computer.id}
                  style={[index > 0 && styles.rowBorder, index > 0 && { borderTopColor: theme.border }]}
                >
                  <View style={styles.row}>
                    <Icon icon={computerIcon(computer)} size={18} color={computer.available ? "foreground" : "muted"} />
                    <View style={styles.rowMain}>
                      <Text numberOfLines={1} style={[styles.rowTitle, { color: theme.foreground }]}>{computer.name}</Text>
                      <Text style={[styles.rowSub, { color: theme.muted }]}>{kind}</Text>
                    </View>
                    <View
                      style={[
                        styles.badge,
                        { backgroundColor: computer.available ? theme.successBackground : theme.attentionBackground },
                      ]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          { color: computer.available ? theme.success : theme.attention },
                        ]}
                      >
                        {computer.available ? "Available" : "Offline"}
                      </Text>
                    </View>
                  </View>
                  {Boolean(computer.warning) && (
                    <View style={styles.warningRow}>
                      <Icon icon={Alert02Icon} size={15} color="attention" />
                      <Text style={[styles.warningText, { color: theme.attention }]}>{computer.warning}</Text>
                    </View>
                  )}
                </View>
              )
            })
          )}
        </View>
      </View>

      <View style={styles.section}>
        <Text accessibilityRole="header" style={[styles.heading, { color: theme.muted }]}>Agents</Text>
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Usage, limits and reset times for each account"
            onPress={() => router.push("/usage")}
            style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.secondary }]}
          >
            <View style={styles.rowMain}>
              <Text style={[styles.rowTitle, { color: theme.foreground }]}>Usage</Text>
              <Text style={[styles.rowSub, { color: theme.muted }]}>Limits and reset times for each account</Text>
            </View>
            <Icon icon={ArrowRight01Icon} size={18} color="muted" />
          </Pressable>
        </View>
      </View>

      <View style={styles.section}>
        <Text accessibilityRole="header" style={[styles.heading, { color: theme.muted }]}>Inbox</Text>
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          {groupingOptions.map((option, index) => {
            const selected = grouping === option.value
            return (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                onPress={() => {
                  if (process.env.EXPO_OS === "ios") void Haptics.selectionAsync().catch(() => {})
                  setGrouping(option.value)
                }}
                style={({ pressed }) => [
                  styles.row,
                  index > 0 && styles.rowBorder,
                  index > 0 && { borderTopColor: theme.border },
                  pressed && { backgroundColor: theme.secondary },
                ]}
              >
                <View style={styles.rowMain}>
                  <Text style={[styles.rowTitle, { color: theme.foreground }]}>{option.label}</Text>
                  <Text style={[styles.rowSub, { color: theme.muted }]}>{option.detail}</Text>
                </View>
                {selected && <Icon icon={Tick02Icon} size={18} color="foreground" />}
              </Pressable>
            )
          })}
        </View>
      </View>

      <View style={styles.section}>
        <Text accessibilityRole="header" style={[styles.heading, { color: theme.muted }]}>Lock Screen</Text>
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Live Activities, start one with sample content"
            onPress={() => router.push("/live-activities")}
            style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.secondary }]}
          >
            <View style={styles.rowMain}>
              <Text style={[styles.rowTitle, { color: theme.foreground }]}>Live Activities</Text>
              <Text style={[styles.rowSub, { color: theme.muted }]}>Start one with sample content</Text>
            </View>
            <Icon icon={ArrowRight01Icon} size={18} color="muted" />
          </Pressable>
        </View>
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 40, gap: 22 },
  section: { gap: 8 },
  heading: { fontSize: 13, lineHeight: 17, fontWeight: "600", paddingHorizontal: 12 },
  card: {
    borderRadius: 16,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  emptyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth },
  rowMain: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { fontSize: 15.5, lineHeight: 20, fontWeight: "500" },
  rowSub: { fontSize: 13, lineHeight: 18 },
  badge: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  badgeText: { fontSize: 12, lineHeight: 16, fontWeight: "600" },
  warningRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingLeft: 46,
    paddingRight: 16,
    paddingBottom: 11,
    marginTop: -4,
  },
  warningText: { flex: 1, fontSize: 13, lineHeight: 17, fontWeight: "500" },
})
