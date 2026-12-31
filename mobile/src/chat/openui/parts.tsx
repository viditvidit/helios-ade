import { accents, type Accent } from "@helios/shared/generativeUiSchemas"
import { gitHubRefFromUrl, gitHubRefUrl, gitHubRefValid, type GitHubRef } from "@helios/shared/github"
import { createContext, Fragment, type ReactNode, useContext } from "react"
import { Linking, Platform, StyleSheet, Text, View } from "react-native"
import { FileTypeIcon } from "@/ui/file-type-icon"
import { useTheme, type Theme } from "@/ui/theme"

export const monoFont = Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" })
export const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })
export const percentFormat = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 1 })
export const withUnit = (unit?: string) => unit ? ` ${unit}`.replace(/^ (%)$/, "$1") : ""
export const finite = (values: unknown[] | undefined) =>
  (values ?? []).filter((value): value is number => typeof value === "number" && Number.isFinite(value))

/** Shared fixed pixel width per column so React Native table headers and body cells align vertically across every row. */
export function computeTableColumnWidths(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  containerWidth: number,
  extraWidth?: readonly number[],
): number[] {
  const minW = 68
  const maxW = 232
  const pad = 24
  const widths = headers.map((header, col) => {
    const headerW = Math.ceil(header.length * 7.8) + pad
    let bodyMax = 0
    for (const row of rows) {
      const text = row[col] ?? ""
      const w = Math.ceil(Math.min(text.length, 32) * 8.2) + pad
      if (w > bodyMax) bodyMax = w
    }
    const extra = extraWidth?.[col] ?? 0
    return Math.min(maxW + extra, Math.max(minW, headerW, bodyMax) + extra)
  })
  const total = widths.reduce((sum, w) => sum + w, 0)
  if (containerWidth > 0 && total > 0 && total < containerWidth) {
    const slack = containerWidth - total
    return widths.map(w => Math.floor(w + (slack * w) / total))
  }
  return widths
}

export type Tone = "neutral" | "success" | "warning" | "error" | undefined

export const GenerativeUiSend = createContext<((message: string) => void) | undefined>(undefined)
export const InsideCard = createContext(false)

export function accentColor(theme: Theme, color?: Accent, index = 0): string {
  return theme.chart[color ?? accents[index % accents.length]]
}

export function toneColor(theme: Theme, tone: Tone): string {
  if (tone === "success") return theme.success
  if (tone === "warning") return theme.attention
  if (tone === "error") return theme.destructive
  return theme.muted
}

export function toneBackground(theme: Theme, tone: Tone): string | undefined {
  if (tone === "success") return theme.successBackground
  if (tone === "warning") return theme.attentionBackground
  if (tone === "error") return theme.destructiveBackground
  return undefined
}

export function useSurfaceStyle() {
  const theme = useTheme()
  const inCard = useContext(InsideCard)
  return {
    backgroundColor: inCard ? theme.background : theme.card,
    borderColor: theme.border,
  }
}

export function parseGitHubRef(value: string): GitHubRef | undefined {
  const trimmed = value.trim()
  const short = /^([\w.-]+\/[\w.-]+)#([1-9]\d{0,9})$/.exec(trimmed)
  const ref = short ? { repo: short[1].toLowerCase(), number: Number(short[2]) } : gitHubRefFromUrl(trimmed)
  return gitHubRefValid(ref) ? ref : undefined
}

export function openGitHubRef(ref: GitHubRef | undefined, kind?: "pull" | "issue") {
  if (!ref) return
  const url = gitHubRefUrl(ref, kind)
  if (url) void Linking.openURL(url).catch(() => {})
}

const pathPattern = String.raw`(?:\.{0,2}\/)?(?:(?:[\w@.[\]-]+|\([\w-]+\))\/)+[\w@.[\]-]+\.[a-z][a-z0-9]{0,7}(?::\d+(?:[:-]\d+)?)?`
const inlineRegex = new RegExp(String.raw`${"`"}([^${"`"}\n]+)${"`"}|(?<![\w/:.@~-])(?![\w.-]+\.(?:com|org|net|io|dev|ai|app)\/)(${pathPattern})(?![\w/])`, "gi")
const onlyPath = new RegExp(`^${pathPattern}$`, "i")

export function InlineText({ text }: { text: string }) {
  const theme = useTheme()
  if (typeof text !== "string") return <>{text}</>
  const nodes: ReactNode[] = []
  let offset = 0
  for (const match of text.matchAll(inlineRegex)) {
    const [token, code, path] = match
    const start = match.index ?? 0
    if (start > offset) nodes.push(<Fragment key={`t${offset}`}>{text.slice(offset, start)}</Fragment>)
    if (path || (code && onlyPath.test(code))) {
      const target = path || code!
      nodes.push(
        <Text key={`p${start}`} style={[styles.filePath, { color: theme.fileMention }]}>
          <View style={styles.inlineIcon}><FileTypeIcon path={target} size={12.5} /></View>
          {target.split("/").at(-1) || target}
        </Text>,
      )
    } else if (code !== undefined) {
      nodes.push(
        <Text key={`c${start}`} style={[styles.inlineCode, { backgroundColor: theme.secondary, color: theme.foreground }]}>
          {code}
        </Text>,
      )
    }
    offset = start + token.length
  }
  if (!offset) return <>{text}</>
  if (offset < text.length) nodes.push(<Fragment key={`t${offset}`}>{text.slice(offset)}</Fragment>)
  return <>{nodes}</>
}

export function TagLabel({ label, color, index = 0 }: { label: string; color?: Accent; index?: number }) {
  const theme = useTheme()
  return (
    <Text numberOfLines={1} style={[styles.tag, { color: accentColor(theme, color, index) }]}>
      {label}
    </Text>
  )
}

export function Panel({ title, summary, children }: { title: string; summary?: string; children: ReactNode }) {
  const theme = useTheme()
  const surface = useSurfaceStyle()
  return (
    <View style={[styles.panel, surface]}>
      <View style={styles.panelHeader}>
        <Text style={[styles.panelTitle, { color: theme.foreground }]}>{title}</Text>
        {Boolean(summary) && <Text style={[styles.panelSummary, { color: theme.muted }]}>{summary}</Text>}
      </View>
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  inlineCode: { fontFamily: monoFont, fontSize: 13 },
  filePath: { fontSize: 13.5, fontWeight: "500" },
  inlineIcon: { paddingRight: 3, transform: [{ translateY: 2 }] },
  tag: { fontSize: 12.5, lineHeight: 17, fontWeight: "600" },
  panel: {
    borderRadius: 12,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  panelHeader: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  panelTitle: { fontSize: 14, lineHeight: 19, fontWeight: "600", flexShrink: 1 },
  panelSummary: { fontSize: 12, lineHeight: 16, fontVariant: ["tabular-nums"] },
})
