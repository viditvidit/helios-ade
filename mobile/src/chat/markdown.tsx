import { codeBodyEnd, codeFences } from "@helios/shared/codeFences"
import { Fragment, memo, type ReactNode, useMemo } from "react"
import { Linking, Platform, ScrollView, StyleSheet, Text, View } from "react-native"
import { useTheme, type Theme } from "@/ui/theme"

export const monoFont = Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" })

export type InlineNode =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "bold"; children: InlineNode[] }
  | { type: "italic"; children: InlineNode[] }
  | { type: "boldItalic"; children: InlineNode[] }
  | { type: "strike"; children: InlineNode[] }
  | { type: "link"; url: string; children: InlineNode[] }

export type MarkdownBlock =
  | { type: "code"; code: string; language?: string }
  | { type: "heading"; level: number; nodes: InlineNode[] }
  | { type: "list"; items: { marker: string; indent: number; nodes: InlineNode[] }[] }
  | { type: "quote"; nodes: InlineNode[] }
  | { type: "rule" }
  | { type: "paragraph"; nodes: InlineNode[] }

const headingPattern = /^ {0,3}(#{1,6})\s+(.+?)\s*#*$/
const rulePattern = /^ {0,3}(?:---+|\*\*\*+|___+)\s*$/
const unorderedPattern = /^([ \t]*)([-+*])\s+(.*)$/
const orderedPattern = /^([ \t]*)(\d+)[.)]\s+(.*)$/
const quotePattern = /^ {0,3}>\s?(.*)$/

const isBlockStart = (line: string) =>
  headingPattern.test(line) || rulePattern.test(line) || unorderedPattern.test(line) || orderedPattern.test(line) || quotePattern.test(line)

const indentDepth = (spaces: string) => Math.floor(spaces.replace(/\t/g, "  ").length / 2)

const inlinePattern =
  /\\([\\`*_{}[\]()#+\-.!~])|`([^`\n]+)`|\[([^\]\n]+)\]\(((?:[^\s()]+|\([^\s()]*\))+)\)|\*\*\*(?!\s)([^\n]+?)(?<!\s)\*\*\*|(?<!\w)___(?!\s)([^\n]+?)(?<!\s)___(?!\w)|\*\*(?!\s)([^\n]+?)(?<!\s)\*\*|(?<!\w)__(?!\s)([^\n]+?)(?<!\s)__(?!\w)|\*(?!\s)([^*\n]+?)(?<!\s)\*|(?<!\w)_(?!\s)([^_\n]+?)(?<!\s)_(?!\w)|~~(?!\s)([^\n]+?)(?<!\s)~~|(https?:\/\/[^\s<>()]+)/g

const safeUrl = /^(https?:|mailto:)/i

export function parseInline(text: string, depth = 0): InlineNode[] {
  if (depth > 6 || !text) return text ? [{ type: "text", text }] : []
  const nodes: InlineNode[] = []
  let cursor = 0

  for (const match of text.matchAll(inlinePattern)) {
    const start = match.index ?? 0
    if (start > cursor) nodes.push({ type: "text", text: text.slice(cursor, start) })

    const [, escaped, code, linkLabel, linkUrl, biStar, biUnder, bStar, bUnder, iStar, iUnder, strike, bareUrl] = match
    if (escaped !== undefined) {
      nodes.push({ type: "text", text: escaped })
    } else if (code !== undefined) {
      nodes.push({ type: "code", text: code })
    } else if (linkLabel !== undefined && linkUrl !== undefined) {
      nodes.push({ type: "link", url: linkUrl, children: parseInline(linkLabel, depth + 1) })
    } else if (biStar !== undefined || biUnder !== undefined) {
      nodes.push({ type: "boldItalic", children: parseInline(biStar ?? biUnder, depth + 1) })
    } else if (bStar !== undefined || bUnder !== undefined) {
      nodes.push({ type: "bold", children: parseInline(bStar ?? bUnder, depth + 1) })
    } else if (iStar !== undefined || iUnder !== undefined) {
      nodes.push({ type: "italic", children: parseInline(iStar ?? iUnder, depth + 1) })
    } else if (strike !== undefined) {
      nodes.push({ type: "strike", children: parseInline(strike, depth + 1) })
    } else if (bareUrl !== undefined) {
      const clean = bareUrl.replace(/[.,;:!?]+$/, "")
      nodes.push({ type: "link", url: clean, children: [{ type: "text", text: clean }] })
      cursor = start + clean.length
      continue
    }

    cursor = start + match[0].length
  }

  if (cursor < text.length) nodes.push({ type: "text", text: text.slice(cursor) })
  return nodes
}

function parseProse(source: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = []
  const lines = source.split("\n")
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) { i++; continue }

    const heading = headingPattern.exec(line)
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, nodes: parseInline(heading[2]) })
      i++
      continue
    }

    if (rulePattern.test(line)) {
      blocks.push({ type: "rule" })
      i++
      continue
    }

    if (quotePattern.test(line)) {
      const quoted: string[] = []
      while (i < lines.length) {
        const match = quotePattern.exec(lines[i])
        if (!match) break
        quoted.push(match[1])
        i++
      }
      blocks.push({ type: "quote", nodes: parseInline(quoted.join("\n").trim()) })
      continue
    }

    if (unorderedPattern.test(line) || orderedPattern.test(line)) {
      const rawItems: { marker: string; indent: number; text: string }[] = []
      while (i < lines.length) {
        const current = lines[i]
        const ul = unorderedPattern.exec(current)
        if (ul) {
          rawItems.push({ marker: "•", indent: indentDepth(ul[1]), text: ul[3] })
          i++
          continue
        }
        const ol = orderedPattern.exec(current)
        if (ol) {
          rawItems.push({ marker: `${ol[2]}.`, indent: indentDepth(ol[1]), text: ol[3] })
          i++
          continue
        }
        // Indented continuation line belongs to the previous list item.
        if (rawItems.length > 0 && /^[ \t]{2,}\S/.test(current) && !isBlockStart(current)) {
          rawItems[rawItems.length - 1].text += ` ${current.trim()}`
          i++
          continue
        }
        break
      }
      blocks.push({
        type: "list",
        items: rawItems.map(item => ({ marker: item.marker, indent: item.indent, nodes: parseInline(item.text) })),
      })
      continue
    }

    const paragraph: string[] = []
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) {
      paragraph.push(lines[i])
      i++
    }
    blocks.push({ type: "paragraph", nodes: parseInline(paragraph.join("\n")) })
  }

  return blocks
}

export function parseMarkdown(raw: string): MarkdownBlock[] {
  const text = raw.replace(/<\/?proposed_plan>\s*/g, "").replace(/\r\n?/g, "\n")
  const blocks: MarkdownBlock[] = []
  let offset = 0

  for (const fence of codeFences(text)) {
    if (fence.start > offset) blocks.push(...parseProse(text.slice(offset, fence.start)))
    const code = text.slice(fence.bodyStart, codeBodyEnd(text, fence))
    blocks.push({ type: "code", code, language: fence.language || undefined })
    offset = fence.end + (text[fence.end] === "\n" ? 1 : 0)
  }

  if (offset < text.length) blocks.push(...parseProse(text.slice(offset)))
  return blocks
}

// Cache parsed ASTs for settled turns so streaming updates and FlashList cell recycling never re-parse them.
const maxCachedTurns = 250
const parsedCache = new Map<string, MarkdownBlock[]>()

function getParsedMarkdown(text: string, settled: boolean): MarkdownBlock[] {
  const cached = parsedCache.get(text)
  if (cached) return cached
  const parsed = parseMarkdown(text)
  if (settled) {
    if (parsedCache.size >= maxCachedTurns) {
      const oldest = parsedCache.keys().next().value
      if (oldest !== undefined) parsedCache.delete(oldest)
    }
    parsedCache.set(text, parsed)
  }
  return parsed
}

function openSafeUrl(url: string) {
  if (safeUrl.test(url)) void Linking.openURL(url).catch(() => {})
}

function renderInline(nodes: InlineNode[], theme: Theme, keyPrefix = ""): ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}${index}`
    switch (node.type) {
      case "text":
        return <Fragment key={key}>{node.text}</Fragment>
      case "code":
        return (
          <Text key={key} style={[styles.inlineCode, { backgroundColor: theme.secondary, color: theme.foreground }]}>
            {node.text}
          </Text>
        )
      case "bold":
        return <Text key={key} style={styles.bold}>{renderInline(node.children, theme, `${key}.`)}</Text>
      case "italic":
        return <Text key={key} style={styles.italic}>{renderInline(node.children, theme, `${key}.`)}</Text>
      case "boldItalic":
        return <Text key={key} style={styles.boldItalic}>{renderInline(node.children, theme, `${key}.`)}</Text>
      case "strike":
        return <Text key={key} style={styles.strike}>{renderInline(node.children, theme, `${key}.`)}</Text>
      case "link": {
        const external = safeUrl.test(node.url)
        return (
          <Text
            key={key}
            accessibilityRole={external ? "link" : undefined}
            style={external ? [styles.link, { color: theme.mark }] : undefined}
            onPress={external ? () => openSafeUrl(node.url) : undefined}
          >
            {renderInline(node.children, theme, `${key}.`)}
          </Text>
        )
      }
    }
  })
}

export const Markdown = memo(function Markdown({ text, settled = true }: { text: string; settled?: boolean }) {
  const theme = useTheme()
  const blocks = useMemo(() => getParsedMarkdown(text, settled), [text, settled])
  if (!blocks.length) return null

  return (
    <View style={styles.root}>
      {blocks.map((block, index) => {
        switch (block.type) {
          case "paragraph":
            return (
              <Text key={index} selectable style={[styles.body, { color: theme.foreground }]}>
                {renderInline(block.nodes, theme)}
              </Text>
            )
          case "heading": {
            const headingStyles = [styles.h1, styles.h2, styles.h3, styles.h4]
            const size = headingStyles[Math.min(block.level, headingStyles.length) - 1]
            return (
              <Text
                key={index}
                selectable
                accessibilityRole="header"
                style={[size, { color: theme.foreground }, index > 0 && styles.headingGap]}
              >
                {renderInline(block.nodes, theme)}
              </Text>
            )
          }
          case "list":
            return (
              <View key={index} style={styles.list}>
                {block.items.map((item, itemIndex) => (
                  <View key={itemIndex} style={[styles.listRow, { paddingLeft: Math.min(item.indent, 3) * 14 }]}>
                    <Text style={[styles.listMarker, { color: theme.muted }]}>{item.marker}</Text>
                    <Text selectable style={[styles.body, styles.listText, { color: theme.foreground }]}>
                      {renderInline(item.nodes, theme)}
                    </Text>
                  </View>
                ))}
              </View>
            )
          case "quote":
            return (
              <View key={index} style={[styles.quote, { borderLeftColor: theme.border }]}>
                <Text selectable style={[styles.quoteText, { color: theme.muted }]}>
                  {renderInline(block.nodes, theme)}
                </Text>
              </View>
            )
          case "rule":
            return <View key={index} style={[styles.rule, { backgroundColor: theme.border }]} />
          case "code":
            return (
              <View key={index} style={[styles.codeBlock, { backgroundColor: theme.secondary }]}>
                {block.language && (
                  <Text style={[styles.codeLang, { color: theme.muted }]}>{block.language}</Text>
                )}
                <ScrollView
                  horizontal
                  nestedScrollEnabled
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.codeScroll}
                >
                  <Text selectable style={[styles.codeText, { color: theme.foreground }]}>
                    {block.code}
                  </Text>
                </ScrollView>
              </View>
            )
        }
      })}
    </View>
  )
})

const styles = StyleSheet.create({
  root: { gap: 10 },
  body: { fontSize: 16, lineHeight: 24 },
  h1: { fontSize: 21, lineHeight: 28, fontWeight: "700" },
  h2: { fontSize: 18, lineHeight: 25, fontWeight: "600" },
  h3: { fontSize: 16, lineHeight: 23, fontWeight: "600" },
  h4: { fontSize: 15, lineHeight: 22, fontWeight: "600" },
  headingGap: { marginTop: 4 },
  bold: { fontWeight: "600" },
  italic: { fontStyle: "italic" },
  boldItalic: { fontWeight: "600", fontStyle: "italic" },
  strike: { textDecorationLine: "line-through" },
  link: { textDecorationLine: "underline" },
  inlineCode: { fontFamily: monoFont, fontSize: 14 },
  list: { gap: 6 },
  listRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  listMarker: { fontSize: 16, lineHeight: 24, fontVariant: ["tabular-nums"], minWidth: 14 },
  listText: { flex: 1 },
  quote: { borderLeftWidth: 2, paddingLeft: 12 },
  quoteText: { fontSize: 15, lineHeight: 23 },
  rule: { height: StyleSheet.hairlineWidth, marginVertical: 4 },
  codeBlock: { borderRadius: 12, overflow: "hidden" },
  codeLang: { fontSize: 12, lineHeight: 16, paddingHorizontal: 14, paddingTop: 10 },
  codeScroll: { paddingHorizontal: 14, paddingVertical: 12 },
  codeText: { fontFamily: monoFont, fontSize: 13.5, lineHeight: 20 },
})
