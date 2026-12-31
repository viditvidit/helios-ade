import { ArrowRight01Icon } from "@hugeicons/core-free-icons"
import { groupUsage, percentLeft, tightestLimit, usageLevel, usageLevelLabel } from "@helios/shared/usageData"
import { usePathname, useRouter } from "expo-router"
import { useMemo } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { useConnection, useUsage } from "@/hub"
import { AgentIcon } from "@/ui/agent-icon"
import { Icon } from "@/ui/icon"
import { useTheme } from "@/ui/theme"
import { levelColor } from "./usage-ring"

/** What is left on each account, above the chats. Opens the Usage screen. */
export function UsageSummary() {
  const theme = useTheme()
  const router = useRouter()
  const pathname = usePathname()
  const live = useConnection().state === "live"
  const { accounts, refreshing, error } = useUsage()
  const readings = useMemo(() => groupUsage(accounts ?? []).flatMap(agent => agent.accounts.flatMap(account => {
    const limit = tightestLimit(account.limits)
    return limit ? [{ id: account.id, agent: agent.id, name: account.name, left: percentLeft(limit.remaining), level: usageLevel(limit.remaining) }] : []
  })), [accounts])

  const note = refreshing ? "Checking…" : !live ? "Connect to check" : error ? "Couldn’t check" : "No limits reported"
  const spoken = readings.map(({ name, left, level }) => [`${name} ${left}% left`, usageLevelLabel[level]].filter(Boolean).join(", ")).join("; ")

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Usage. ${spoken || note}`}
      onPress={() => { if (pathname !== "/usage") router.push("/usage") }}
      style={({ pressed }) => [styles.card, { backgroundColor: theme.card }, pressed && styles.pressed]}
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color: theme.foreground }]}>Usage</Text>
        <Text style={[styles.note, { color: theme.muted }]}>{readings.length ? "Lowest limit left" : note}</Text>
        <Icon icon={ArrowRight01Icon} size={18} color="muted" />
      </View>
      {readings.length > 0 && (
        <View style={styles.readings}>
          {readings.map(({ id, agent, left, level }) => (
            <View key={id} style={styles.reading}>
              <AgentIcon agent={agent} size={18} />
              <Text style={[styles.percent, { color: level === "ok" ? theme.foreground : theme[levelColor[level]] }]}>{left}%</Text>
            </View>
          ))}
        </View>
      )}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 20, marginTop: 10, padding: 16, gap: 12, borderRadius: 20, borderCurve: "continuous" },
  header: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { flex: 1, fontSize: 16 },
  note: { fontSize: 14 },
  readings: { flexDirection: "row", flexWrap: "wrap", columnGap: 20, rowGap: 10 },
  reading: { flexDirection: "row", alignItems: "center", gap: 7 },
  percent: { fontSize: 16, fontWeight: "500", fontVariant: ["tabular-nums"] },
  pressed: { opacity: 0.6 },
})
