import { AlertCircleIcon, CheckmarkCircle02Icon, ComputerTerminal01Icon, HelpCircleIcon, StopCircleIcon, WifiDisconnected01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react-native"
import type { ReactNode } from "react"
import { Image, StyleSheet, Text, View, type TextStyle } from "react-native"
import { monoFont } from "@/chat/markdown"
import { useElapsedMs } from "@/chat/turn-work"
import { HeliosMark } from "@/ui/helios-mark"
import { darkTheme, useTheme, type Theme } from "@/ui/theme"
import { activityLogos } from "./logos"
import { activityLabels, type ActivityAgent, type ActivityKind, type ActivityState } from "./state"

export type IslandSize = "compact" | "expanded" | "minimal"

// The same states as widget.tsx, drawn in the app. iOS runs that one outside the app, so the two cannot share components.

function Logo({ agent, size, theme }: { agent?: ActivityAgent; size: number; theme: Theme }) {
  if (!agent) return <HugeiconsIcon icon={ComputerTerminal01Icon} size={size} color={theme.foreground} strokeWidth={1.7} />
  return <Image accessible={false} source={{ uri: `data:image/png;base64,${activityLogos[agent]}` }} style={{ width: size, height: size }}
    tintColor={agent === "codex" || agent === "cursor" ? theme.foreground : undefined} />
}

function Timer({ from, style }: { from: number; style: TextStyle }) {
  const seconds = Math.floor((useElapsedMs(from, undefined, true) ?? 0) / 1000)
  return <Text style={[styles.timer, style]}>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</Text>
}

function StatusSymbol({ kind, offline, size, theme }: { kind: ActivityKind; offline?: boolean; size: number; theme: Theme }) {
  const icon = offline ? WifiDisconnected01Icon : kind === "finished" ? CheckmarkCircle02Icon : kind === "failed" ? AlertCircleIcon : kind === "stopped" ? StopCircleIcon : HelpCircleIcon
  return <HugeiconsIcon icon={icon} size={size} color={offline || kind === "stopped" ? theme.muted : kind === "finished" ? theme.success : theme.attention} strokeWidth={1.7} />
}

function Pill({ label, theme, filled }: { label: string; theme: Theme; filled?: boolean }) {
  return (
    <View style={[styles.pill, { backgroundColor: filled ? theme.foreground : theme.secondary }]}>
      <Text style={[styles.text, styles.medium, { color: filled ? theme.background : theme.foreground }]}>{label}</Text>
    </View>
  )
}

function Lines({ state, theme }: { state: ActivityState; theme: Theme }) {
  return <>
    {Boolean(state.additions) && <Text style={[styles.small, { color: theme.additions }]}>+{state.additions}</Text>}
    {Boolean(state.deletions) && <Text style={[styles.small, { color: theme.deletions }]}>−{state.deletions}</Text>}
  </>
}

function Body({ state, theme, island }: { state: ActivityState; theme: Theme; island?: boolean }) {
  if (state.offline) {
    const minutes = Math.max(1, Math.round((Date.now() - state.updatedAt) / 60_000))
    return <Text style={[styles.text, { color: theme.muted }]}>Last update {minutes} min ago. Open Helios to reconnect.</Text>
  }
  switch (state.kind) {
    case "several": return (
      <View style={styles.rows}>
        {state.rows?.map(row => (
          <View key={row.title} style={styles.line}>
            <Logo agent={row.agent} size={18} theme={theme} />
            <Text numberOfLines={1} style={[styles.text, styles.fill, { color: theme.foreground }]}>{row.title}</Text>
            {row.kind === "working" && row.startedAt
              ? <Timer from={row.startedAt} style={{ ...styles.label, color: theme.muted }} />
              : <Text style={[styles.label, { color: row.kind === "finished" ? theme.success : row.kind === "working" || row.kind === "stopped" ? theme.muted : theme.attention }]}>{activityLabels[row.kind]}</Text>}
          </View>
        ))}
      </View>
    )
    case "working": return (
      <View style={styles.line}>
        <HeliosMark size={17} color={theme.mark} />
        <Text numberOfLines={1} style={[styles.text, styles.fill, { color: theme.foreground }]}>{state.text ?? "Working"}</Text>
        <Lines state={state} theme={theme} />
      </View>
    )
    case "approval": return (
      <View style={styles.line}>
        <View style={styles.fill}>
          {Boolean(state.text) && (
            <View style={[styles.command, { backgroundColor: theme.secondary }]}>
              <Text numberOfLines={1} style={[styles.commandText, { color: theme.foreground }]}>{state.text}</Text>
            </View>
          )}
        </View>
        <Pill label="Review" theme={theme} filled />
      </View>
    )
    default: return <>
      {Boolean(state.text) && <Text numberOfLines={2} style={[styles.text, { color: theme.foreground }]}>{state.text}</Text>}
      {!island && Boolean(state.files) && (
        <View style={styles.line}>
          <Text style={[styles.small, { color: theme.muted }]}>{state.files === 1 ? "1 file" : `${state.files} files`}</Text>
          <Lines state={state} theme={theme} />
          <View style={styles.fill} />
          <Pill label="Review" theme={theme} />
        </View>
      )}
    </>
  }
}

function Status({ state, theme }: { state: ActivityState; theme: Theme }) {
  if (state.kind === "several") return null
  return state.kind === "working" && state.startedAt && !state.offline
    ? <Timer from={state.startedAt} style={{ ...styles.title, ...styles.medium, color: theme.muted }} />
    : <StatusSymbol kind={state.kind} offline={state.offline} size={22} theme={theme} />
}

/** The logo and status sit beside the camera, and the text beneath it. */
function ExpandedIsland({ state, theme }: { state: ActivityState; theme: Theme }) {
  const several = state.kind === "several"
  return <>
    <View style={[styles.heading, styles.camera, several && styles.rowGap]}>
      {several ? <HeliosMark size={18} color={theme.mark} /> : <Logo agent={state.agent} size={24} theme={theme} />}
      <Text style={[styles.text, styles.title, styles.fill, { fontSize: 15, color: theme.foreground }]}>{several ? state.title : ""}</Text>
      {several ? <Text style={[styles.small, { color: theme.muted }]}>{state.subtitle}</Text> : <Status state={state} theme={theme} />}
    </View>
    {!several && (
      <View>
        <Text numberOfLines={1} style={[styles.title, { color: theme.foreground }]}>{state.title}</Text>
        <View style={styles.line}>
          <Text numberOfLines={1} style={[styles.small, styles.fill, { color: theme.muted }]}>{state.subtitle}</Text>
          {Boolean(state.files) && <>
            <Text style={[styles.small, { color: theme.muted }]}>{state.files === 1 ? "1 file" : `${state.files} files`}</Text>
            <Lines state={state} theme={theme} />
          </>}
        </View>
      </View>
    )}
    <Body state={state} theme={theme} island />
  </>
}

function Activity({ state, theme }: { state: ActivityState; theme: Theme }) {
  const several = state.kind === "several"
  return <>
    <View style={[styles.heading, several && styles.rowGap]}>
      {several ? <HeliosMark size={18} color={theme.mark} /> : <Logo agent={state.agent} size={26} theme={theme} />}
      <View style={styles.fill}>
        <Text numberOfLines={1} style={[styles.title, { color: theme.foreground }]}>{state.title}</Text>
        {Boolean(state.subtitle) && <Text numberOfLines={1} style={[styles.small, { color: theme.muted }]}>{state.subtitle}</Text>}
      </View>
      <Status state={state} theme={theme} />
    </View>
    <Body state={state} theme={theme} />
  </>
}

export function LockScreenCard({ state }: { state: ActivityState }) {
  const theme = useTheme()
  return <View style={[styles.card, { backgroundColor: theme.card }]}><Activity state={state} theme={theme} /></View>
}

export function DynamicIsland({ state, size }: { state: ActivityState; size: IslandSize }) {
  const theme = darkTheme
  if (size === "expanded") return <View style={[styles.island, styles.expanded]}><ExpandedIsland state={state} theme={theme} /></View>
  const first = state.rows?.[0]
  const kind = state.kind === "several" ? first?.kind ?? "working" : state.kind
  const agent = state.agent ?? first?.agent, startedAt = state.startedAt ?? first?.startedAt
  const working = kind === "working"
  const mark = <HeliosMark size={18} color={theme.mark} />
  const symbol = <StatusSymbol kind={kind} offline={state.offline} size={20} theme={theme} />
  if (size === "minimal") return <View style={[styles.island, styles.minimal]}>{working && !state.offline ? mark : symbol}</View>
  let trailing: ReactNode = symbol
  if (working && !state.offline) trailing = startedAt ? <Timer from={startedAt} style={{ ...styles.text, ...styles.medium, color: theme.foreground }} /> : <Logo agent={agent} size={20} theme={theme} />
  return (
    <View style={[styles.island, styles.compact]}>
      {working ? mark : <Logo agent={agent} size={20} theme={theme} />}
      {trailing}
    </View>
  )
}

const styles = StyleSheet.create({
  card: { alignSelf: "stretch", padding: 16, gap: 10, borderRadius: 24, borderCurve: "continuous" },
  island: { backgroundColor: "#000", borderCurve: "continuous" },
  compact: { width: 238, height: 37, borderRadius: 19, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  expanded: { alignSelf: "stretch", borderRadius: 44, padding: 22, gap: 10 },
  minimal: { width: 37, height: 37, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  heading: { flexDirection: "row", alignItems: "center", gap: 12 },
  line: { flexDirection: "row", alignItems: "center", gap: 8 },
  rowGap: { gap: 8 },
  camera: { height: 26 },
  rows: { gap: 10 },
  fill: { flex: 1, minWidth: 0 },
  title: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  text: { fontSize: 15, lineHeight: 21 },
  label: { fontSize: 14, lineHeight: 19 },
  small: { fontSize: 13, lineHeight: 18 },
  medium: { fontWeight: "500" },
  timer: { fontVariant: ["tabular-nums"] },
  command: { borderRadius: 10, borderCurve: "continuous", paddingHorizontal: 12, paddingVertical: 9 },
  commandText: { fontFamily: monoFont, fontSize: 13, lineHeight: 18 },
  pill: { borderRadius: 19, paddingHorizontal: 16, paddingVertical: 8 },
})
