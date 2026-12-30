import {
  ArrowRight01Icon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  MinusSignCircleIcon,
} from "@hugeicons/core-free-icons"
import { severities, type generativeUiSchemas as schemas } from "@helios/shared/generativeUiSchemas"
import { readNumber } from "@helios/shared/tableNumbers"
import type { ComponentRenderProps } from "@openuidev/react-lang"
import { useContext, useState } from "react"
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import type { z } from "zod"
import { Icon, type ThemeColor } from "@/ui/icon"
import { useTheme } from "@/ui/theme"
import { GenerativeUiSend, InlineText, monoFont, numberFormat, Panel } from "./parts"

type Props<S extends { props: z.ZodObject }> = ComponentRenderProps<z.infer<S["props"]>>

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const tally = (counts: [number, string][]) => counts.filter(([count]) => count).map(([count, label]) => `${count} ${label}`).join(", ")
const changeFormat = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero" })

export function FindingsView({ props }: Props<typeof schemas.findings>) {
  const theme = useTheme()
  const send = useContext(GenerativeUiSend)
  const [asked, setAsked] = useState<Record<number, boolean>>({})
  const items = (props.items ?? []).filter(item => item?.title)
  if (!items.length) return null
  const fixed = items.filter(item => item.fixed).length
  const summary = [
    tally(severities.map(severity => [items.filter(item => item.severity === severity).length, severity])),
    fixed ? `${fixed} fixed` : "",
  ].filter(Boolean).join(" · ")

  return (
    <Panel title={props.title ?? `${items.length} ${items.length === 1 ? "finding" : "findings"}`} summary={summary}>
      {items.map((item, index) => {
        const severity = severities.includes(item.severity) ? item.severity : "low"
        const badgeColor = item.fixed ? theme.success : severity === "high" ? theme.destructive : severity === "medium" ? theme.attention : theme.muted
        return (
          <View key={index} style={[styles.row, { borderTopColor: theme.border }]}>
            <View style={styles.findingTop}>
              <Text style={[styles.severity, { color: badgeColor }]}>{item.fixed ? "Fixed" : capitalized(severity)}</Text>
              <View style={styles.rowBody}>
                <Text selectable style={[styles.itemTitle, { color: theme.foreground }]}>
                  <InlineText text={item.title} />
                </Text>
                {Boolean(item.detail) && (
                  <Text selectable style={[styles.itemDetail, { color: theme.muted }]}>
                    <InlineText text={item.detail!} />
                  </Text>
                )}
                {Boolean(item.file) && (
                  <Text selectable style={[styles.fileLine, { color: theme.fileMention }]}>{item.file}</Text>
                )}
              </View>
              {item.fixed ? (
                <Text style={[styles.wasText, { color: theme.muted }]}>was {severity}</Text>
              ) : send && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Fix this: ${item.title}`}
                  onPress={() => {
                    setAsked(current => ({ ...current, [index]: true }))
                    send(`Fix this finding: ${item.title}${item.file ? ` (${item.file})` : ""}`)
                  }}
                  style={({ pressed }) => [
                    styles.smallBtn,
                    { borderColor: theme.border, backgroundColor: asked[index] ? theme.secondary : "transparent", opacity: pressed ? 0.65 : 1 },
                  ]}
                >
                  {asked[index] && <Icon icon={CheckmarkCircle02Icon} size={13} color="success" />}
                  <Text style={[styles.smallBtnText, { color: theme.foreground }]}>Fix this</Text>
                </Pressable>
              )}
            </View>
          </View>
        )
      })}
    </Panel>
  )
}

const checkMeta: Record<"passed" | "failed" | "not run", { icon: typeof CheckmarkCircle02Icon; color: ThemeColor; label: string }> = {
  passed: { icon: CheckmarkCircle02Icon, color: "success", label: "Passed" },
  failed: { icon: CancelCircleIcon, color: "destructive", label: "Failed" },
  "not run": { icon: MinusSignCircleIcon, color: "muted", label: "Not run" },
}

export function ChecksView({ props }: Props<typeof schemas.checks>) {
  const theme = useTheme()
  const [open, setOpen] = useState<Record<number, boolean>>({})
  const items = (props.items ?? []).filter(item => item?.name && Object.hasOwn(checkMeta, item.status))
  if (!items.length) return null
  const count = (status: keyof typeof checkMeta) => items.filter(item => item.status === status).length
  const summary = tally([[count("passed"), "passed"], [count("failed"), "failed"], [count("not run"), "not run"]])

  return (
    <Panel title={props.title ?? "Checks"} summary={summary}>
      {items.map((item, index) => {
        const meta = checkMeta[item.status]
        return (
          <View key={index} style={[styles.row, { borderTopColor: theme.border }]}>
            <View style={styles.checkRow}>
              <View style={styles.checkIcon}>
                <Icon icon={meta.icon} size={16} color={meta.color} />
              </View>
              <View style={styles.rowBody}>
                <Text selectable style={[styles.itemTitle, { color: item.status === "not run" ? theme.muted : theme.foreground, fontWeight: item.status === "not run" ? "400" : "500" }]}>
                  {item.name}
                </Text>
                {Boolean(item.detail) && (
                  <Text selectable style={[styles.itemDetail, { color: theme.muted }]}>
                    <InlineText text={item.detail!} />
                  </Text>
                )}
              </View>
              <View style={styles.checkRight}>
                {item.status !== "passed" && <Text style={[styles.checkStatus, { color: theme[meta.color] }]}>{meta.label}</Text>}
                {item.status !== "not run" && Boolean(item.duration) && (
                  <Text style={[styles.duration, { color: theme.muted }]}>{item.duration}</Text>
                )}
                {Boolean(item.output) && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: Boolean(open[index]) }}
                    onPress={() => setOpen(current => ({ ...current, [index]: !current[index] }))}
                    style={({ pressed }) => [styles.smallBtn, { borderColor: theme.border, opacity: pressed ? 0.65 : 1 }]}
                  >
                    <Text style={[styles.smallBtnText, { color: theme.foreground }]}>
                      {open[index] ? "Hide" : "Output"}
                    </Text>
                  </Pressable>
                )}
              </View>
            </View>
            {Boolean(item.output) && open[index] && (
              <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false}
                style={[styles.outputBox, { backgroundColor: theme.secondary }]} contentContainerStyle={styles.outputScroll}>
                <Text selectable style={[styles.outputText, { color: theme.foreground }]}>{item.output}</Text>
              </ScrollView>
            )}
          </View>
        )
      })}
    </Panel>
  )
}

export function CompareView({ props }: Props<typeof schemas.compare>) {
  const theme = useTheme()
  const items = (props.items ?? []).filter(item => item?.label && item.before != null && item.after != null)
  if (!items.length) return null
  const show = (value: string | number) => typeof value === "number" ? numberFormat.format(value) : value

  return (
    <Panel title={props.title ?? "Before and after"} summary={props.better ? `${capitalized(props.better)} is better` : undefined}>
      {items.map((item, index) => {
        const before = readNumber(item.before)
        const after = readNumber(item.after)
        const numbers = before && after && before.unit === after.unit ? [before.value, after.value] : undefined
        if (!numbers) {
          return (
            <View key={index} style={[styles.row, { borderTopColor: theme.border }]}>
              <Text style={[styles.itemDetail, { color: theme.muted }]}>{item.label}</Text>
              <View style={styles.compareTextRow}>
                <Text selectable style={[styles.compareMuted, { color: theme.muted }]}>
                  <InlineText text={show(item.before)} />
                </Text>
                <Icon icon={ArrowRight01Icon} size={13} color="muted" />
                <Text selectable style={[styles.itemTitle, { color: theme.foreground }]}>
                  <InlineText text={show(item.after)} />
                </Text>
              </View>
            </View>
          )
        }
        const [from, to] = numbers
        const delta = from ? (to - from) / Math.abs(from) : undefined
        const better = !props.better || to === from ? undefined : props.better === "lower" ? to < from : to > from
        const deltaColor = better === undefined ? theme.muted : better ? theme.success : theme.attention
        const scale = Math.max(from, to)

        return (
          <View key={index} style={[styles.row, { borderTopColor: theme.border }]}>
            <View style={styles.compareNumRow}>
              <Text style={[styles.compareLabel, { color: theme.foreground }]}>{item.label}</Text>
              <Text style={[styles.compareValues, { color: theme.foreground }]}>
                <Text style={{ color: theme.muted }}>{show(item.before)} → </Text>
                <Text style={{ fontWeight: "600" }}>{show(item.after)}</Text>
              </Text>
              <Text style={[styles.delta, { color: deltaColor }]}>
                {delta === undefined ? "–" : changeFormat.format(delta).replace("-", "−")}
              </Text>
            </View>
            {Math.min(from, to) >= 0 && scale > 0 && (
              <View style={styles.compareBars}>
                <View style={[styles.compareBar, { width: `${Math.max(1, (from / scale) * 100)}%`, backgroundColor: theme.border }]} />
                <View style={[styles.compareBar, { width: `${Math.max(1, (to / scale) * 100)}%`, backgroundColor: theme.chart.indigo }]} />
              </View>
            )}
          </View>
        )
      })}
    </Panel>
  )
}

const styles = StyleSheet.create({
  row: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingVertical: 10, gap: 6 },
  findingTop: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  severity: { width: 54, fontSize: 12.5, lineHeight: 19, fontWeight: "600", flexShrink: 0 },
  rowBody: { flex: 1, minWidth: 0, gap: 2 },
  itemTitle: { fontSize: 14, lineHeight: 19, fontWeight: "500" },
  itemDetail: { fontSize: 12.5, lineHeight: 17 },
  fileLine: { fontFamily: monoFont, fontSize: 12, lineHeight: 16, marginTop: 2 },
  wasText: { fontSize: 12, lineHeight: 19 },
  smallBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  smallBtnText: { fontSize: 12, lineHeight: 16, fontWeight: "500" },
  checkRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  checkIcon: { marginTop: 2 },
  checkRight: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 },
  checkStatus: { fontSize: 12, lineHeight: 18, fontWeight: "500" },
  duration: { fontSize: 12, lineHeight: 18, fontVariant: ["tabular-nums"] },
  outputBox: { borderRadius: 8, marginTop: 2 },
  outputScroll: { paddingHorizontal: 10, paddingVertical: 8 },
  outputText: { fontFamily: monoFont, fontSize: 12, lineHeight: 17 },
  compareTextRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  compareMuted: { fontSize: 14, lineHeight: 19 },
  compareNumRow: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  compareLabel: { flex: 1, fontSize: 13.5, lineHeight: 19 },
  compareValues: { fontSize: 13, lineHeight: 19, fontVariant: ["tabular-nums"] },
  delta: { minWidth: 48, textAlign: "right", fontSize: 13, lineHeight: 19, fontWeight: "600", fontVariant: ["tabular-nums"] },
  compareBars: { gap: 4, marginTop: 2 },
  compareBar: { height: 4, borderRadius: 2 },
})
