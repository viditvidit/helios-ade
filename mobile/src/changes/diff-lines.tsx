import { highlightCode, splitTokens } from "@helios/shared/highlightCode"
import { memo, useMemo } from "react"
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import { monoFont } from "@/chat/markdown"
import { useTheme, type Theme } from "@/ui/theme"
import { parseUnifiedDiff, type DiffLine } from "./diff-parser"

type LineTokens = ReturnType<typeof splitTokens>[number]

// The same limit as the desktop's review.
const maxLines = 800

/** One file's patch, drawn like the desktop's review. The line numbers stay put while long lines scroll sideways. */
export const DiffLines = memo(function DiffLines({ path, patch, truncated, onPressLine }: {
  path: string
  patch: string
  truncated?: boolean
  onPressLine: (line: DiffLine) => void
}) {
  const theme = useTheme()
  const { lines, tokens, clipped } = useMemo(() => {
    const all = parseUnifiedDiff(patch)
    const lines = all.slice(0, maxLines)
    return { lines, tokens: highlightDiff(lines, path), clipped: all.length > lines.length }
  }, [patch, path])
  const notice = clipped ? `Showing the first ${maxLines} lines.` : truncated ? "Showing the start of a large diff." : undefined
  const digits = Math.max(2, String(lines.reduce((highest, line) => Math.max(highest, line.number ?? 0), 0)).length)

  return (
    <>
      <View style={styles.columns}>
        <View>
          {lines.map((line, index) => (
            <Text key={index} style={[styles.number, { color: accent(theme, line) ?? theme.muted, borderLeftColor: accent(theme, line) ?? "transparent", backgroundColor: background(theme, line) }]}>
              {String(line.number ?? "").padStart(digits)}
            </Text>
          ))}
        </View>
        <ScrollView horizontal nestedScrollEnabled bounces={false} contentContainerStyle={styles.scrollContent}>
          <View style={styles.code}>
            {lines.map((line, index) => {
              const quiet = line.kind === "gap" || line.kind === "meta"
              const text = (
                <Text style={[line.kind === "gap" ? styles.gap : styles.line, { color: quiet ? theme.muted : theme.foreground }]}>
                  {line.kind === "add" ? "+" : line.kind === "remove" ? "-" : quiet ? "" : " "}
                  {tokens.get(index)?.map((token, part) => <Text key={part} style={{ color: syntaxColor(theme, token.classes) }}>{spaced(token.text)}</Text>) ?? spaced(line.text)}
                </Text>
              )
              if (quiet) return <View key={index} style={{ backgroundColor: background(theme, line) }}>{text}</View>
              return (
                <Pressable
                  key={index}
                  accessibilityRole="button"
                  accessibilityLabel={`${line.kind === "add" ? "Added" : line.kind === "remove" ? "Removed" : "Unchanged"} line ${line.number}: ${line.text}`}
                  accessibilityHint="Adds a comment on this line to the chat's draft"
                  onPress={() => onPressLine(line)}
                  style={({ pressed }) => ({ backgroundColor: background(theme, line), opacity: pressed ? 0.6 : 1 })}
                >
                  {text}
                </Pressable>
              )
            })}
          </View>
        </ScrollView>
      </View>
      {notice && <Text style={[styles.notice, { color: theme.muted }]}>{notice}</Text>}
    </>
  )
})

/** Highlights each side of the patch as its own text, so a removed line cannot break the colors of an added one. */
function highlightDiff(lines: DiffLine[], path: string) {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase()
  const grammar = name.startsWith("dockerfile") ? "dockerfile" : name.startsWith(".env") ? "bash" : name.slice(name.lastIndexOf(".") + 1)
  const tokens = new Map<number, LineTokens>()
  for (const side of ["add", "remove"] as const) {
    const indexes = lines.flatMap(({ kind }, index) => kind === "context" || kind === side ? [index] : [])
    const highlighted = highlightCode(indexes.map(index => lines[index].text).join("\n"), grammar)
    if (highlighted) splitTokens(highlighted).forEach((row, position) => {
      const index = indexes[position]
      if (index !== undefined && (side === "add" || lines[index].kind === "remove")) tokens.set(index, row)
    })
  }
  return tokens
}

const accent = (theme: Theme, { kind }: DiffLine) => kind === "add" ? theme.additions : kind === "remove" ? theme.deletions : undefined

const background = (theme: Theme, { kind }: DiffLine) =>
  kind === "add" ? theme.successBackground : kind === "remove" ? theme.destructiveBackground : kind === "gap" ? theme.card : theme.background

// The groups of the desktop's highlightCode.module.css, where a later rule wins.
function syntaxColor(theme: Theme, classes = "") {
  if (/hljs-(?:title|attr|attribute|type|built_in|property|variable)(?![\w-])/.test(classes)) return theme.syntax.name
  if (/hljs-(?:number|literal|symbol|bullet)(?![\w-])/.test(classes)) return theme.syntax.literal
  if (/hljs-(?:string|regexp)(?![\w-])/.test(classes)) return theme.syntax.string
  if (/hljs-(?:keyword|selector-tag|name|meta|section)(?![\w-])/.test(classes)) return theme.syntax.keyword
  if (/hljs-(?:comment|quote)(?![\w-])/.test(classes)) return theme.muted
  return undefined
}

const spaced = (text: string) => text.replaceAll("\t", "    ")

const mono = { fontFamily: monoFont, fontSize: 12, lineHeight: 20 }
const styles = StyleSheet.create({
  columns: { flexDirection: "row" },
  // Both columns use one line height, so their rows stay level at every text size.
  number: { ...mono, borderLeftWidth: 2, paddingLeft: 6, paddingRight: 8 },
  scrollContent: { flexGrow: 1 },
  code: { flexGrow: 1 },
  line: { ...mono, paddingHorizontal: 8 },
  gap: { fontSize: 11, lineHeight: 20, paddingHorizontal: 8 },
  notice: { fontSize: 12, lineHeight: 18, paddingHorizontal: 12, paddingVertical: 8 },
})
