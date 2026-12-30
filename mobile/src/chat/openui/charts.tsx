import { accents, type Accent, type generativeUiSchemas as schemas } from "@helios/shared/generativeUiSchemas"
import type { ComponentRenderProps } from "@openuidev/react-lang"
import { useId, useState } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Stop, Text as SvgText } from "react-native-svg"
import type { z } from "zod"
import { useTheme } from "@/ui/theme"
import { accentColor, finite, numberFormat, percentFormat, useSurfaceStyle, withUnit } from "./parts"

type Props<S extends { props: z.ZodObject }> = ComponentRenderProps<z.infer<S["props"]>>

function smoothPath(points: { x: number; y: number }[]): string {
  if (!points.length) return ""
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)]
    const p1 = points[i]
    const p2 = points[i + 1]
    const p3 = points[Math.min(points.length - 1, i + 2)]
    const cp1x = p1.x + (p2.x - p0.x) / 6
    const cp1y = p1.y + (p2.y - p0.y) / 6
    const cp2x = p2.x - (p3.x - p1.x) / 6
    const cp2y = p2.y - (p3.y - p1.y) / 6
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`
  }
  return d
}

export function Sparkline({ values, color }: { values: number[]; color: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "")
  if (values.length < 2) return null
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max === min ? 2 : max - min
  const lo = max === min ? min - 1 : min
  const points = values.map((value, index) => ({
    x: 1 + (index / (values.length - 1)) * 98,
    y: 25 - ((value - lo) / span) * 22,
  }))
  const line = smoothPath(points)
  const area = `${line} L ${points.at(-1)!.x.toFixed(1)} 28 L ${points[0].x.toFixed(1)} 28 Z`

  return (
    <Svg viewBox="0 0 100 28" width="100%" height={28} preserveAspectRatio="none">
      <Defs>
        <LinearGradient id={`spark-${id}`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={color} stopOpacity={0.28} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Path d={area} fill={`url(#spark-${id})`} />
      <Path d={line} fill="none" stroke={color} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  )
}

export function BarChartView({ props }: Props<typeof schemas.barChart>) {
  const theme = useTheme()
  const surface = useSurfaceStyle()
  const [all, setAll] = useState(false)
  const valid = (props.data ?? []).filter(item => item?.label && Number.isFinite(item.value))
  if (!valid.length) return null
  const data = all ? valid : valid.slice(0, 12)
  const max = Math.max(0, ...data.map(item => item.value)) || 1
  const unit = withUnit(props.unit)
  const barColor = accentColor(theme, props.color as Accent | undefined)

  return (
    <View style={[styles.surface, surface, styles.barList]}>
      {data.map((item, index) => {
        const pct = Math.max(0, Math.min(100, (item.value / max) * 100))
        return (
          <View key={index} style={styles.barRow}>
            <View style={styles.barHeader}>
              <Text numberOfLines={1} style={[styles.barLabel, { color: theme.muted }]}>{item.label}</Text>
              <Text style={[styles.barValue, { color: theme.foreground }]}>
                {numberFormat.format(item.value)}{unit}
              </Text>
            </View>
            <View style={[styles.barTrack, { backgroundColor: theme.secondary }]}>
              {item.value > 0 && <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: barColor }]} />}
            </View>
          </View>
        )
      })}
      {valid.length > 12 && (
        <Pressable onPress={() => setAll(value => !value)} style={({ pressed }) => [styles.moreBtn, pressed && styles.pressed]}>
          <Text style={[styles.moreText, { color: theme.muted }]}>
            {all ? "Show fewer" : `Show ${valid.length - 12} more`}
          </Text>
        </Pressable>
      )}
    </View>
  )
}

function niceTicks(min: number, max: number, count = 4): number[] {
  const range = max - min || 1
  const rawStep = range / (count - 1)
  const magnitude = 10 ** Math.floor(Math.log10(rawStep))
  const residual = rawStep / magnitude
  const step = (residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 5 ? 5 : 10) * magnitude
  const start = Math.floor(min / step) * step
  const ticks: number[] = []
  for (let value = start; value <= max + step * 0.5; value += step) ticks.push(Number(value.toPrecision(10)))
  return ticks.length >= 2 ? ticks : [min, max]
}

export function LineChartView({ props }: Props<typeof schemas.lineChart>) {
  const theme = useTheme()
  const surface = useSurfaceStyle()
  const id = useId().replace(/[^a-zA-Z0-9]/g, "")
  const [width, setWidth] = useState(0)
  const [active, setActive] = useState<number>()

  const labels = props.labels ?? []
  const valid = (props.series ?? []).filter(item => item?.name && finite(item.values).length)
  const series = valid.slice(0, accents.length)
  if (!labels.length || !series.length) return null

  const allValues = series.flatMap(item => finite(item.values))
  const minVal = Math.min(0, ...allValues)
  const maxVal = Math.max(0, ...allValues)
  const ticks = niceTicks(minVal, maxVal)
  const lo = ticks[0]
  const hi = ticks.at(-1)! === lo ? lo + 1 : ticks.at(-1)!
  const unit = withUnit(props.unit)

  const height = 176
  const top = 10
  const bottom = 24
  const left = 38
  const right = 12
  const innerW = Math.max(1, width - left - right)
  const innerH = height - top - bottom

  const xAt = (index: number) => labels.length === 1 ? left + innerW / 2 : left + (index / (labels.length - 1)) * innerW
  const yAt = (value: number) => top + innerH - ((value - lo) / (hi - lo)) * innerH
  const labelStep = Math.max(1, Math.ceil(labels.length / Math.max(1, Math.floor(innerW / 60))))

  return (
    <View style={[styles.surface, surface, styles.chartCard]}>
      <View style={styles.legendRow}>
        {series.map((item, index) => (
          <View key={index} style={styles.legendItem}>
            <View style={[styles.legendLine, { backgroundColor: accentColor(theme, undefined, index) }]} />
            <Text style={[styles.legendText, { color: theme.muted }]}>{item.name}</Text>
          </View>
        ))}
        {valid.length > series.length && (
          <Text style={[styles.legendText, { color: theme.muted }]}>+{valid.length - series.length} more</Text>
        )}
        {Boolean(props.unit) && <Text style={[styles.legendUnit, { color: theme.muted }]}>{props.unit}</Text>}
      </View>

      <Pressable
        onLayout={event => setWidth(Math.round(event.nativeEvent.layout.width))}
        onPress={event => {
          if (!width) return
          const tapX = event.nativeEvent.locationX
          const best = labels.reduce((prev, _, i) => Math.abs(xAt(i) - tapX) < Math.abs(xAt(prev) - tapX) ? i : prev, 0)
          setActive(current => current === best ? undefined : best)
        }}
      >
        {width > 0 && (
          <Svg width={width} height={height}>
            <Defs>
              {series.length === 1 && (
                <LinearGradient id={`line-${id}`} x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={theme.chart.indigo} stopOpacity={0.22} />
                  <Stop offset="1" stopColor={theme.chart.indigo} stopOpacity={0} />
                </LinearGradient>
              )}
            </Defs>
            {ticks.map(tick => {
              const y = yAt(tick)
              return (
                <G key={tick}>
                  <Line x1={left} x2={width - right} y1={y} y2={y} stroke={theme.border} strokeWidth={1} strokeDasharray={tick === 0 ? undefined : "2 3"} />
                  <SvgText x={left - 6} y={y + 3.5} textAnchor="end" fontSize={10.5} fill={theme.muted}>
                    {numberFormat.format(tick)}
                  </SvgText>
                </G>
              )
            })}
            {labels.map((label, i) => i % labelStep === 0 && (
              <SvgText key={i} x={xAt(i)} y={height - 6} textAnchor="middle" fontSize={10.5} fill={theme.muted}>
                {label}
              </SvgText>
            ))}
            {active !== undefined && (
              <Line x1={xAt(active)} x2={xAt(active)} y1={top} y2={height - bottom} stroke={theme.muted} strokeOpacity={0.45} strokeWidth={1} />
            )}
            {series.map((item, index) => {
              const color = accentColor(theme, undefined, index)
              const values = item.values.slice(0, labels.length)
              const points = values.flatMap((value, i) => Number.isFinite(value) ? [{ x: xAt(i), y: yAt(value), i }] : [])
              if (!points.length) return null
              const d = smoothPath(points)
              const focusIndex = active ?? points.at(-1)!.i
              const focusPoint = points.find(p => p.i === focusIndex)
              const base = yAt(Math.max(lo, 0))
              return (
                <G key={index}>
                  {series.length === 1 && points.length > 1 && (
                    <Path d={`${d} L ${points.at(-1)!.x.toFixed(1)} ${base.toFixed(1)} L ${points[0].x.toFixed(1)} ${base.toFixed(1)} Z`} fill={`url(#line-${id})`} />
                  )}
                  <Path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  {focusPoint && <Circle cx={focusPoint.x} cy={focusPoint.y} r={3.5} fill={color} stroke={theme.card} strokeWidth={2} />}
                </G>
              )
            })}
          </Svg>
        )}
      </Pressable>

      {active !== undefined && (
        <View style={[styles.tooltip, { borderTopColor: theme.border }]}>
          <Text style={[styles.tooltipLabel, { color: theme.foreground }]}>{labels[active]}</Text>
          <View style={styles.tooltipValues}>
            {series.map((item, index) => (
              <View key={index} style={styles.legendItem}>
                <View style={[styles.dot, { backgroundColor: accentColor(theme, undefined, index) }]} />
                <Text style={[styles.legendText, { color: theme.muted }]}>{item.name}: </Text>
                <Text style={[styles.tooltipNumber, { color: theme.foreground }]}>
                  {Number.isFinite(item.values[active]) ? `${numberFormat.format(item.values[active])}${unit}` : "–"}
                </Text>
              </View>
            ))}
          </View>
        </View>
      )}
    </View>
  )
}

export function BreakdownView({ props }: Props<typeof schemas.breakdown>) {
  const theme = useTheme()
  const surface = useSurfaceStyle()
  const items = (props.items ?? [])
    .filter(item => item?.label && Number.isFinite(item.value) && item.value > 0)
    .sort((a, b) => b.value - a.value)
  if (!items.length) return null

  const shown = items.length > accents.length ? items.slice(0, accents.length - 1) : items
  const rest = items.slice(shown.length).reduce((sum, item) => sum + item.value, 0)
  const parts = [
    ...shown.map((item, index) => ({ ...item, color: accentColor(theme, undefined, index) })),
    ...(rest ? [{ label: "Other", value: rest, color: theme.muted }] : []),
  ]
  const total = parts.reduce((sum, item) => sum + item.value, 0)
  const unit = withUnit(props.unit)
  if (!total) return null

  return (
    <View style={[styles.surface, surface, styles.breakdown]}>
      <View style={styles.segmentBar}>
        {parts.map((item, index) => (
          <View
            key={index}
            style={[
              styles.segment,
              {
                flexGrow: item.value / total,
                backgroundColor: item.color,
                borderTopLeftRadius: index === 0 ? 5 : 0,
                borderBottomLeftRadius: index === 0 ? 5 : 0,
                borderTopRightRadius: index === parts.length - 1 ? 5 : 0,
                borderBottomRightRadius: index === parts.length - 1 ? 5 : 0,
              },
            ]}
          />
        ))}
      </View>
      <View style={styles.breakdownList}>
        {parts.map((item, index) => (
          <View key={index} style={styles.breakdownRow}>
            <View style={[styles.dot, { backgroundColor: item.color }]} />
            <Text numberOfLines={1} style={[styles.breakdownLabel, { color: theme.muted }]}>{item.label}</Text>
            <Text style={[styles.breakdownPct, { color: theme.foreground }]}>
              {percentFormat.format(item.value / total)}
              {!(unit === "%" && Math.round(total) === 100) && (
                <Text style={{ color: theme.muted, fontWeight: "400" }}>
                  {" · "}{numberFormat.format(item.value)}{unit}
                </Text>
              )}
            </Text>
          </View>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  surface: {
    borderRadius: 12,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
  },
  barList: { padding: 12, gap: 10 },
  barRow: { gap: 4 },
  barHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 8 },
  barLabel: { flex: 1, fontSize: 13, lineHeight: 18 },
  barValue: { fontSize: 13, lineHeight: 18, fontWeight: "600", fontVariant: ["tabular-nums"] },
  barTrack: { height: 6, borderRadius: 3, overflow: "hidden" },
  barFill: { height: 6, borderRadius: 3 },
  moreBtn: { alignSelf: "flex-start", paddingVertical: 4 },
  moreText: { fontSize: 12.5, fontWeight: "500" },
  pressed: { opacity: 0.65 },
  chartCard: { padding: 12, gap: 8 },
  legendRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  legendLine: { width: 12, height: 2.5, borderRadius: 2 },
  legendText: { fontSize: 12, lineHeight: 16 },
  legendUnit: { marginLeft: "auto", fontSize: 12, lineHeight: 16 },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
  tooltip: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8, gap: 4 },
  tooltipLabel: { fontSize: 12.5, fontWeight: "600" },
  tooltipValues: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  tooltipNumber: { fontSize: 12, fontWeight: "600", fontVariant: ["tabular-nums"] },
  breakdown: { padding: 12, gap: 10 },
  segmentBar: { flexDirection: "row", height: 10, gap: 2, overflow: "hidden", borderRadius: 5 },
  segment: { minWidth: 3, flexBasis: 0 },
  breakdownList: { gap: 6 },
  breakdownRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  breakdownLabel: { flex: 1, fontSize: 13, lineHeight: 18 },
  breakdownPct: { fontSize: 13, lineHeight: 18, fontWeight: "600", fontVariant: ["tabular-nums"] },
})
