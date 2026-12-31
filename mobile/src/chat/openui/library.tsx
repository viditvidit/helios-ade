import {
  Alert02Icon,
  AlertCircleIcon,
  ArrowRight01Icon,
  CheckmarkCircle02Icon,
  CircleIcon,
  GitPullRequestIcon,
  InformationCircleIcon,
} from "@hugeicons/core-free-icons"
import { generativeUiRoot, generativeUiSchemas as schemas, type Accent } from "@helios/shared/generativeUiSchemas"
import { numberColumns } from "@helios/shared/tableNumbers"
import { createLibrary, defineComponent, useStateField, type ComponentRenderProps } from "@openuidev/react-lang"
import { Fragment, type ReactNode, useContext, useState } from "react"
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native"
import type { z } from "zod"
import { FileTypeIcon } from "@/ui/file-type-icon"
import { Icon, type ThemeColor } from "@/ui/icon"
import { useTheme } from "@/ui/theme"
import { BarChartView, BreakdownView, LineChartView, Sparkline } from "./charts"
import {
  accentColor,
  computeTableColumnWidths,
  finite,
  GenerativeUiSend,
  InlineText,
  InsideCard,
  numberFormat,
  openGitHubRef,
  parseGitHubRef,
  TagLabel,
  toneBackground,
  toneColor,
  useSurfaceStyle,
} from "./parts"
import { ChecksView, CompareView, FindingsView } from "./review-views"

type Props<S extends { props: z.ZodObject }> = ComponentRenderProps<z.infer<S["props"]>>

const toneIcon = {
  neutral: InformationCircleIcon,
  success: CheckmarkCircle02Icon,
  warning: Alert02Icon,
  error: AlertCircleIcon,
}
const toneIconColor: Record<keyof typeof toneIcon, ThemeColor> = {
  neutral: "muted",
  success: "success",
  warning: "attention",
  error: "destructive",
}

function Children({ items, render, loose }: { items: unknown[]; render: (value: unknown) => ReactNode; loose?: boolean }) {
  return (
    <View style={loose ? styles.stackLoose : styles.stackTight}>
      {items.map((item, index) => <Fragment key={index}>{render(item)}</Fragment>)}
    </View>
  )
}

function StackView({ props, renderNode }: Props<typeof schemas.stack>) {
  return <Children items={props.children ?? []} render={renderNode} loose />
}

function TabsView({ props, renderNode }: Props<typeof schemas.tabs>) {
  const theme = useTheme()
  const items = props.items ?? []
  const [selected, setSelected] = useState(0)
  if (!items.length) return null
  const active = Math.min(selected, items.length - 1)

  return (
    <View style={styles.tabsWrap}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsBar}>
        {items.map((item, index) => {
          const isSelected = index === active
          return (
            <Pressable
              key={index}
              accessibilityRole="tab"
              accessibilityState={{ selected: isSelected }}
              onPress={() => setSelected(index)}
              style={[
                styles.tabPill,
                { backgroundColor: isSelected ? theme.secondary : "transparent", borderColor: isSelected ? theme.border : "transparent" },
              ]}
            >
              <Text style={[styles.tabLabel, { color: isSelected ? theme.foreground : theme.muted, fontWeight: isSelected ? "600" : "500" }]}>
                {item.label}
              </Text>
            </Pressable>
          )
        })}
      </ScrollView>
      <Children items={items[active]?.children ?? []} render={renderNode} />
    </View>
  )
}

function CardView({ props, renderNode }: Props<typeof schemas.card>) {
  const theme = useTheme()
  const titleColor = props.color ? accentColor(theme, props.color as Accent) : theme.foreground
  return (
    <InsideCard.Provider value={true}>
      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <View style={styles.cardHeader}>
          <Text style={[styles.cardTitle, { color: titleColor }]}>{props.title}</Text>
          {Boolean(props.description) && (
            <Text style={[styles.cardDesc, { color: theme.muted }]}>{props.description}</Text>
          )}
        </View>
        <Children items={props.children ?? []} render={renderNode} />
      </View>
    </InsideCard.Provider>
  )
}

function TextView({ props }: Props<typeof schemas.text>) {
  const theme = useTheme()
  return (
    <Text selectable style={[styles.text, { color: props.muted ? theme.muted : theme.foreground }]}>
      <InlineText text={props.text} />
    </Text>
  )
}

function CalloutView({ props }: Props<typeof schemas.callout>) {
  const theme = useTheme()
  const surface = useSurfaceStyle()
  const tone = props.tone ?? "neutral"
  const bg = toneBackground(theme, tone)
  return (
    <View style={[styles.callout, surface, bg ? { backgroundColor: bg, borderColor: "transparent" } : undefined]}>
      <View style={styles.calloutIcon}>
        <Icon icon={toneIcon[tone]} size={16} color={toneIconColor[tone]} />
      </View>
      <View style={styles.flex1}>
        <Text selectable style={[styles.calloutTitle, { color: theme.foreground }]}>{props.title}</Text>
        {Boolean(props.text) && (
          <Text selectable style={[styles.calloutBody, { color: theme.muted }]}>
            <InlineText text={props.text!} />
          </Text>
        )}
      </View>
    </View>
  )
}

function StatsView({ props }: Props<typeof schemas.stats>) {
  const theme = useTheme()
  const surface = useSurfaceStyle()
  const items = props.items ?? []
  if (!items.length) return null
  return (
    <View style={styles.statsGrid}>
      {items.map((item, index) => {
        const color = accentColor(theme, item.color as Accent | undefined, index)
        const trend = finite(item.trend)
        return (
          <View key={index} style={[styles.statTile, surface]}>
            <View style={styles.statLabelRow}>
              {Boolean(item.color) && <View style={[styles.statDot, { backgroundColor: color }]} />}
              <Text numberOfLines={2} style={[styles.statLabel, { color: theme.muted }]}>{item.label}</Text>
            </View>
            <Text selectable style={[styles.statValue, { color: theme.foreground }]}>{item.value}</Text>
            {Boolean(item.detail) && (
              <Text style={[styles.statDetail, { color: toneColor(theme, item.tone) }]}>{item.detail}</Text>
            )}
            {trend.length > 1 && (
              <View style={styles.sparkWrap}>
                <Sparkline values={trend} color={color} />
              </View>
            )}
          </View>
        )
      })}
    </View>
  )
}

function TableView({ props }: Props<typeof schemas.table>) {
  const theme = useTheme()
  const surface = useSurfaceStyle()
  const [boxWidth, setBoxWidth] = useState(0)
  const columns = props.columns ?? []
  const rows = props.rows ?? []
  if (!columns.length) return null
  const numbers = numberColumns(columns, rows)
  const plainRows = rows.map(row => columns.map((_, index) => {
    const cell = row?.[index]
    if (typeof cell === "number") return numberFormat.format(cell)
    if (typeof cell === "object" && cell !== null && "tag" in cell) return cell.tag
    return typeof cell === "string" ? cell : ""
  }))
  const colWidths = computeTableColumnWidths(
    columns,
    plainRows,
    boxWidth,
    numbers.map(col => col?.shares ? 56 : 0),
  )

  return (
    <View
      onLayout={event => setBoxWidth(Math.round(event.nativeEvent.layout.width))}
      style={[styles.tableBox, surface]}
    >
      {Boolean(props.caption) && <Text style={[styles.tableCaption, { color: theme.muted }]}>{props.caption}</Text>}
      <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false}>
        <View>
          <View style={[styles.tableRow, { borderBottomColor: theme.border }]}>
            {columns.map((column, index) => (
              <View key={index} style={[styles.tableCell, { width: colWidths[index] }, numbers[index]?.numeric && styles.tableCellNum]}>
                <Text numberOfLines={2} style={[styles.tableHeaderText, { color: theme.muted }, numbers[index]?.numeric && styles.textRight]}>
                  {column}
                </Text>
              </View>
            ))}
          </View>
          {rows.map((row, rowIndex) => (
            <View key={rowIndex} style={[styles.tableRow, rowIndex < rows.length - 1 && { borderBottomColor: theme.border }, rowIndex === rows.length - 1 && styles.tableLastRow]}>
              {columns.map((_, index) => {
                const cell = row?.[index]
                const { numeric, shares } = numbers[index] ?? { numeric: false }
                const share = shares?.[rowIndex]
                const isTag = typeof cell === "object" && cell !== null && "tag" in cell
                return (
                  <View key={index} style={[styles.tableCell, { width: colWidths[index] }, numeric && styles.tableCellNum]}>
                    <View style={numeric ? styles.tableNumInner : undefined}>
                      {isTag ? (
                        <TagLabel label={cell.tag} color={cell.color as Accent | undefined} index={index} />
                      ) : (
                        <Text selectable style={[styles.tableCellText, { color: theme.foreground }, numeric && styles.textRight]}>
                          {typeof cell === "number" ? numberFormat.format(cell) : typeof cell === "string" ? <InlineText text={cell} /> : ""}
                        </Text>
                      )}
                      {share !== undefined && (
                        <View style={styles.miniBarTrack}>
                          {share > 0 && <View style={[styles.miniBarFill, { width: `${Math.max(4, share * 100)}%`, backgroundColor: theme.chart.indigo }]} />}
                        </View>
                      )}
                    </View>
                  </View>
                )
              })}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  )
}

function StepsView({ props }: Props<typeof schemas.steps>) {
  const theme = useTheme()
  const surface = useSurfaceStyle()
  const items = props.items ?? []
  if (!items.length) return null
  return (
    <View style={[styles.stepsBox, surface]}>
      {items.map((item, index) => {
        const last = index === items.length - 1
        const done = item.status === "done"
        const current = item.status === "current"
        const pending = item.status === "pending"
        return (
          <View key={index} style={styles.stepRow}>
            <View style={styles.stepRail}>
              <View style={[
                styles.stepBadge,
                done ? { backgroundColor: theme.successBackground }
                  : current ? { backgroundColor: theme.chart.indigo }
                  : pending ? { borderWidth: 1, borderColor: theme.border }
                  : { backgroundColor: theme.secondary },
              ]}>
                {done ? (
                  <Icon icon={CheckmarkCircle02Icon} size={14} color="success" />
                ) : (
                  <Text style={[styles.stepNumber, { color: current ? "#ffffff" : pending ? theme.muted : theme.foreground }]}>
                    {index + 1}
                  </Text>
                )}
              </View>
              {!last && <View style={[styles.stepConnector, { backgroundColor: done ? theme.success : theme.border }]} />}
            </View>
            <View style={[styles.stepContent, !last && styles.stepSpaced]}>
              <Text selectable style={[styles.stepTitle, { color: pending ? theme.muted : theme.foreground }]}>
                <InlineText text={item.title} />
              </Text>
              {Boolean(item.detail) && (
                <Text selectable style={[styles.stepDetail, { color: theme.muted }]}>
                  <InlineText text={item.detail!} />
                </Text>
              )}
            </View>
          </View>
        )
      })}
    </View>
  )
}

function TagsView({ props }: Props<typeof schemas.tags>) {
  const items = (props.items ?? []).filter(item => item?.label)
  if (!items.length) return null
  return (
    <View style={styles.tagsRow}>
      {items.map((item, index) => (
        <TagLabel key={index} label={item.label} color={item.color as Accent | undefined} index={index} />
      ))}
    </View>
  )
}

function ChecklistView({ props }: Props<typeof schemas.checklist>) {
  const theme = useTheme()
  const surface = useSurfaceStyle()
  const [toggled, setToggled] = useState<Record<number, boolean>>({})
  const items = (props.items ?? []).filter(item => item?.label)
  if (!items.length) return null

  return (
    <View style={[styles.checkBox, surface]}>
      {items.map((item, index) => {
        const done = toggled[index] ?? Boolean(item.done)
        return (
          <Pressable
            key={index}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: done }}
            onPress={() => setToggled(current => ({ ...current, [index]: !done }))}
            style={({ pressed }) => [styles.checkItem, pressed && styles.pressed]}
          >
            <View style={styles.checkIconTop}>
              <Icon icon={done ? CheckmarkCircle02Icon : CircleIcon} size={17} color={done ? "success" : "muted"} />
            </View>
            <View style={styles.flex1}>
              <Text style={[styles.checkLabel, { color: done ? theme.muted : theme.foreground }]}>
                <InlineText text={item.label} />
              </Text>
              {Boolean(item.detail) && (
                <Text style={[styles.stepDetail, { color: theme.muted }]}>
                  <InlineText text={item.detail!} />
                </Text>
              )}
            </View>
          </Pressable>
        )
      })}
    </View>
  )
}

function ChoicesView({ props }: Props<typeof schemas.choices>) {
  const theme = useTheme()
  const surface = useSurfaceStyle()
  const send = useContext(GenerativeUiSend)
  const [sent, setSent] = useState<number>()
  const options = props.options ?? []
  if (!options.length) return null
  const described = options.some(option => option.description)

  return (
    <View style={styles.choicesWrap}>
      {Boolean(props.prompt) && <Text style={[styles.choicesPrompt, { color: theme.foreground }]}>{props.prompt}</Text>}
      <View style={described ? styles.choiceCards : styles.choicePills}>
        {options.map((option, index) => {
          const picked = sent === index
          return described ? (
            <Pressable
              key={index}
              disabled={!send}
              accessibilityRole="button"
              accessibilityState={{ disabled: !send, selected: picked }}
              onPress={() => { setSent(index); send?.(option.message || option.label) }}
              style={({ pressed }) => [
                styles.choiceCard,
                surface,
                picked && { backgroundColor: theme.secondary },
                { opacity: !send ? 0.5 : pressed ? 0.72 : 1 },
              ]}
            >
              <View style={styles.flex1}>
                <Text style={[styles.choiceTitle, { color: theme.foreground }]}>{option.label}</Text>
                {Boolean(option.description) && (
                  <Text style={[styles.stepDetail, { color: theme.muted }]}>{option.description}</Text>
                )}
              </View>
              <View style={styles.calloutIcon}>
                <Icon icon={picked ? CheckmarkCircle02Icon : ArrowRight01Icon} size={16} color={picked ? "success" : "muted"} />
              </View>
            </Pressable>
          ) : (
            <Pressable
              key={index}
              disabled={!send}
              accessibilityRole="button"
              accessibilityState={{ disabled: !send, selected: picked }}
              onPress={() => { setSent(index); send?.(option.message || option.label) }}
              style={({ pressed }) => [
                styles.choicePill,
                { borderColor: theme.border, backgroundColor: picked ? theme.secondary : theme.background, opacity: !send ? 0.5 : pressed ? 0.72 : 1 },
              ]}
            >
              {picked && <Icon icon={CheckmarkCircle02Icon} size={14} color="success" />}
              <Text style={[styles.choicePillText, { color: theme.foreground }]}>{option.label}</Text>
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

function FormView({ props }: Props<typeof schemas.form>) {
  const theme = useTheme()
  const surface = useSurfaceStyle()
  const send = useContext(GenerativeUiSend)
  const [values, setValues] = useState<Record<string, string>>({})
  const [submitted, setSubmitted] = useState(false)
  const fields = props.fields ?? []
  if (!fields.length) return null

  const missingRequired = fields.some(field => field.required && !(values[field.name]?.trim()))
  const submit = () => {
    if (!send || missingRequired) return
    const lines = fields.map(field => `- ${field.label}: ${values[field.name]?.trim() || "(blank)"}`)
    setSubmitted(true)
    send(`${props.submitLabel}\n\n${lines.join("\n")}`)
  }

  return (
    <View style={[styles.formBox, surface]}>
      {fields.map(field => {
        const value = values[field.name] ?? ""
        const update = (next: string) => setValues(current => ({ ...current, [field.name]: next }))
        return (
          <View key={field.name} style={styles.fieldWrap}>
            <Text style={[styles.fieldLabel, { color: theme.foreground }]}>{field.label}</Text>
            {field.kind === "select" ? (
              <View style={styles.choicePills}>
                {(field.options ?? []).map(option => {
                  const selected = value === option
                  return (
                    <Pressable
                      key={option}
                      onPress={() => update(option)}
                      style={[
                        styles.choicePill,
                        { borderColor: selected ? theme.foreground : theme.border, backgroundColor: selected ? theme.secondary : "transparent" },
                      ]}
                    >
                      <Text style={[styles.choicePillText, { color: theme.foreground }]}>{option}</Text>
                    </Pressable>
                  )
                })}
              </View>
            ) : (
              <TextInput
                value={value}
                onChangeText={update}
                placeholder={field.placeholder}
                placeholderTextColor={theme.muted}
                multiline={field.kind === "textarea"}
                style={[
                  styles.formInput,
                  field.kind === "textarea" && styles.formTextarea,
                  { color: theme.foreground, borderColor: theme.border, backgroundColor: theme.background },
                ]}
              />
            )}
          </View>
        )
      })}
      <Pressable
        disabled={!send || missingRequired}
        onPress={submit}
        style={({ pressed }) => [
          styles.submitBtn,
          { backgroundColor: theme.foreground, opacity: !send || missingRequired ? 0.35 : pressed ? 0.75 : 1 },
        ]}
      >
        <Text style={[styles.submitText, { color: theme.background }]}>
          {submitted ? "Sent" : props.submitLabel}
        </Text>
      </Pressable>
    </View>
  )
}

function PickerView({ props }: Props<typeof schemas.picker>) {
  const theme = useTheme()
  const field = useStateField("value", props.value)
  const options = (props.options ?? []).filter((option): option is string => typeof option === "string" && Boolean(option))
  if (!options.length) return null
  const current = typeof field.value === "string" && options.includes(field.value) ? field.value : options[0]

  return (
    <View style={styles.pickerRow}>
      {Boolean(props.label) && <Text style={[styles.pickerLabel, { color: theme.muted }]}>{props.label}</Text>}
      <View style={[styles.pickerGroup, { backgroundColor: theme.secondary }]}>
        {options.map(option => {
          const active = option === current
          return (
            <Pressable
              key={option}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              onPress={() => field.setValue(option)}
              style={[styles.pickerItem, active && { backgroundColor: theme.background }]}
            >
              <Text style={[styles.pickerItemText, { color: active ? theme.foreground : theme.muted }]}>{option}</Text>
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

function ActionsView({ props }: Props<typeof schemas.actions>) {
  const theme = useTheme()
  const items = Array.isArray(props.items) ? props.items.filter(Boolean) : []
  if (!items.length) return null
  return (
    <View style={styles.choicePills}>
      {items.map((item, index) => {
        const target = typeof item.target === "string" ? item.target.trim() : ""
        const label = item.kind === "diff" ? "Review changes"
          : item.kind === "script" ? `Run ${target || "script"}`
          : `Open ${target || (item.kind === "pr" ? "pull request" : "file")}`
        const ref = item.kind === "pr" && target ? parseGitHubRef(target) : undefined
        const enabled = Boolean(ref && "number" in ref)
        return (
          <Pressable
            key={index}
            disabled={!enabled}
            onPress={() => openGitHubRef(ref, "pull")}
            style={({ pressed }) => [
              styles.choicePill,
              { borderColor: theme.border, backgroundColor: theme.background, opacity: !enabled ? 0.45 : pressed ? 0.7 : 1 },
            ]}
          >
            <Text style={[styles.choicePillText, { color: theme.foreground }]}>{label}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

function GitHubItemView({ props }: Props<typeof schemas.gitHubItem>) {
  const theme = useTheme()
  const surface = useSurfaceStyle()
  const reference = typeof props.ref === "string" ? parseGitHubRef(props.ref) : undefined
  const label = typeof props.ref === "string"
    ? props.ref.replace(/^https:\/\/github\.com\//, "").replace(/\/(?:pull|issues)\//, "#")
    : ""
  return (
    <Pressable
      disabled={!reference}
      onPress={() => openGitHubRef(reference, "pull")}
      style={({ pressed }) => [styles.callout, surface, reference && pressed && styles.pressed]}
    >
      <View style={styles.calloutIcon}>
        <Icon icon={GitPullRequestIcon} size={16} color="success" />
      </View>
      <View style={styles.flex1}>
        <Text style={[styles.calloutTitle, { color: theme.foreground }]}>
          <Text style={reference ? { color: theme.mark } : undefined}>{label}</Text>
          {Boolean(props.title) && <Text> · {props.title}</Text>}
        </Text>
        {Boolean(props.detail) && <Text style={[styles.stepDetail, { color: theme.muted }]}>{props.detail}</Text>}
      </View>
    </Pressable>
  )
}

function DiffSummaryView({ props }: Props<typeof schemas.diffSummary>) {
  const theme = useTheme()
  const surface = useSurfaceStyle()
  const reference = typeof props.ref === "string" ? parseGitHubRef(props.ref) : undefined
  const rows = (props.files ?? []).filter(file => typeof file?.path === "string" && file.path)
  if (!rows.length) return null

  return (
    <View style={[styles.diffBox, surface]}>
      {Boolean(props.title) && <Text style={[styles.diffTitle, { color: theme.muted }]}>{props.title}</Text>}
      {rows.map((file, index) => {
        const name = file.path.split("/").at(-1) ?? file.path
        const added = file.additions !== undefined && file.additions > 0
        const removed = file.deletions !== undefined && file.deletions > 0
        return (
          <Pressable
            key={index}
            disabled={!reference}
            onPress={() => openGitHubRef(reference, "pull")}
            style={({ pressed }) => [styles.diffRow, reference && pressed && styles.pressed]}
          >
            <FileTypeIcon path={file.path} size={14} />
            <View style={styles.diffNameWrap}>
              <Text numberOfLines={1} ellipsizeMode="middle" style={[styles.diffName, { color: theme.foreground }]}>{name}</Text>
              {Boolean(file.note) && <Text numberOfLines={1} ellipsizeMode="middle" style={[styles.diffNote, { color: theme.muted }]}>{file.note}</Text>}
            </View>
            {(added || removed) && (
              <View style={styles.diffCounts}>
                {added && <Text style={[styles.diffCount, { color: theme.additions }]}>+{file.additions}</Text>}
                {removed && <Text style={[styles.diffCount, { color: theme.deletions }]}>-{file.deletions}</Text>}
              </View>
            )}
          </Pressable>
        )
      })}
    </View>
  )
}

export const mobileGenerativeUiLibrary = createLibrary({
  root: generativeUiRoot,
  components: [
    defineComponent({ ...schemas.stack, component: StackView }),
    defineComponent({ ...schemas.tabs, component: TabsView }),
    defineComponent({ ...schemas.card, component: CardView }),
    defineComponent({ ...schemas.text, component: TextView }),
    defineComponent({ ...schemas.callout, component: CalloutView }),
    defineComponent({ ...schemas.stats, component: StatsView }),
    defineComponent({ ...schemas.table, component: TableView }),
    defineComponent({ ...schemas.barChart, component: BarChartView }),
    defineComponent({ ...schemas.lineChart, component: LineChartView }),
    defineComponent({ ...schemas.breakdown, component: BreakdownView }),
    defineComponent({ ...schemas.steps, component: StepsView }),
    defineComponent({ ...schemas.tags, component: TagsView }),
    defineComponent({ ...schemas.findings, component: FindingsView }),
    defineComponent({ ...schemas.checks, component: ChecksView }),
    defineComponent({ ...schemas.compare, component: CompareView }),
    defineComponent({ ...schemas.checklist, component: ChecklistView }),
    defineComponent({ ...schemas.choices, component: ChoicesView }),
    defineComponent({ ...schemas.form, component: FormView }),
    defineComponent({ ...schemas.picker, component: PickerView }),
    defineComponent({ ...schemas.actions, component: ActionsView }),
    defineComponent({ ...schemas.gitHubItem, component: GitHubItemView }),
    defineComponent({ ...schemas.diffSummary, component: DiffSummaryView }),
  ],
})

const styles = StyleSheet.create({
  flex1: { flex: 1, minWidth: 0 },
  stackLoose: { gap: 12 },
  stackTight: { gap: 8 },
  tabsWrap: { gap: 8 },
  tabsBar: { gap: 4 },
  tabPill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth },
  tabLabel: { fontSize: 13.5, lineHeight: 18 },
  card: { borderRadius: 16, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, padding: 12, gap: 10 },
  cardHeader: { paddingHorizontal: 2, gap: 2 },
  cardTitle: { fontSize: 14.5, lineHeight: 20, fontWeight: "600" },
  cardDesc: { fontSize: 12.5, lineHeight: 17 },
  text: { fontSize: 14.5, lineHeight: 21 },
  callout: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth },
  calloutIcon: { marginTop: 2 },
  calloutTitle: { fontSize: 14, lineHeight: 19, fontWeight: "600" },
  calloutBody: { fontSize: 13.5, lineHeight: 19, marginTop: 2 },
  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  statTile: { flexGrow: 1, flexBasis: "45%", minWidth: 130, borderRadius: 12, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingVertical: 10 },
  statLabelRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  statDot: { width: 6, height: 6, borderRadius: 3 },
  statLabel: { fontSize: 12, lineHeight: 16, flexShrink: 1 },
  statValue: { fontSize: 20, lineHeight: 26, fontWeight: "700", fontVariant: ["tabular-nums"], marginTop: 2 },
  statDetail: { fontSize: 12, lineHeight: 16, fontVariant: ["tabular-nums"], marginTop: 2 },
  sparkWrap: { marginTop: 8 },
  tableBox: { borderRadius: 12, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  tableCaption: { fontSize: 12, lineHeight: 16, paddingHorizontal: 12, paddingTop: 10 },
  tableRow: { flexDirection: "row", alignItems: "flex-start", borderBottomWidth: StyleSheet.hairlineWidth },
  tableLastRow: { borderBottomWidth: 0 },
  tableCell: { paddingHorizontal: 12, paddingVertical: 9, justifyContent: "flex-start" },
  tableCellNum: { alignItems: "flex-end" },
  tableNumInner: { alignItems: "flex-end", gap: 4 },
  tableHeaderText: { fontSize: 12, lineHeight: 16, fontWeight: "600" },
  tableCellText: { fontSize: 13.5, lineHeight: 19, fontVariant: ["tabular-nums"] },
  textRight: { textAlign: "right" },
  miniBarTrack: { width: 48, height: 4, borderRadius: 2, overflow: "hidden" },
  miniBarFill: { height: 4, borderRadius: 2 },
  stepsBox: { borderRadius: 12, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, padding: 12 },
  stepRow: { flexDirection: "row", gap: 10 },
  stepRail: { alignItems: "center", width: 24 },
  stepBadge: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  stepNumber: { fontSize: 12, fontWeight: "600", fontVariant: ["tabular-nums"] },
  stepConnector: { width: 1, flex: 1, marginVertical: 2 },
  stepContent: { flex: 1, minWidth: 0, paddingTop: 2 },
  stepSpaced: { paddingBottom: 12 },
  stepTitle: { fontSize: 14, lineHeight: 19, fontWeight: "500" },
  stepDetail: { fontSize: 12.5, lineHeight: 17, marginTop: 2 },
  tagsRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  checkBox: { borderRadius: 12, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, padding: 6 },
  checkItem: { flexDirection: "row", alignItems: "flex-start", gap: 9, paddingHorizontal: 8, paddingVertical: 7, borderRadius: 8 },
  checkIconTop: { marginTop: 1 },
  checkLabel: { fontSize: 14, lineHeight: 20 },
  choicesWrap: { gap: 8 },
  choicesPrompt: { fontSize: 14, lineHeight: 19, fontWeight: "600" },
  choiceCards: { gap: 8 },
  choiceCard: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth },
  choiceTitle: { fontSize: 14, lineHeight: 19, fontWeight: "500" },
  choicePills: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  choicePill: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth },
  choicePillText: { fontSize: 13.5, lineHeight: 18, fontWeight: "500" },
  formBox: { borderRadius: 12, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, padding: 12, gap: 10 },
  fieldWrap: { gap: 4 },
  fieldLabel: { fontSize: 12.5, lineHeight: 17, fontWeight: "600" },
  formInput: { borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14, lineHeight: 20 },
  formTextarea: { minHeight: 72, textAlignVertical: "top" },
  submitBtn: { alignSelf: "flex-end", paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10 },
  submitText: { fontSize: 14, fontWeight: "600" },
  pickerRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  pickerLabel: { fontSize: 12.5, fontWeight: "500" },
  pickerGroup: { flexDirection: "row", flexWrap: "wrap", gap: 2, padding: 3, borderRadius: 10 },
  pickerItem: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 7 },
  pickerItemText: { fontSize: 12.5, fontWeight: "500" },
  diffBox: { borderRadius: 12, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, padding: 8, gap: 4 },
  diffTitle: { fontSize: 12, fontWeight: "600", paddingHorizontal: 6, paddingVertical: 4 },
  diffRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 6, paddingVertical: 6 },
  diffNameWrap: { flex: 1, flexDirection: "row", alignItems: "baseline", gap: 6, minWidth: 0 },
  diffName: { fontSize: 13.5, lineHeight: 18, fontWeight: "500", flexShrink: 0, maxWidth: "60%" },
  diffNote: { fontSize: 12, lineHeight: 17, flex: 1, flexShrink: 1 },
  diffCounts: { flexDirection: "row", gap: 6 },
  diffCount: { fontSize: 12.5, fontWeight: "600", fontVariant: ["tabular-nums"] },
  pressed: { opacity: 0.65 },
})
