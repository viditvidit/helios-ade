import { CheckmarkCircle02Icon, CircleIcon } from "@hugeicons/core-free-icons"
import { codeBodyEnd, codeFences } from "@helios/shared/codeFences"
import { gitHubRefFromUrl, gitHubRefUrl, gitHubShorthand } from "@helios/shared/github"
import { promptTokens, quoteLinks } from "@helios/shared/promptTokens"
import { Fragment, memo, type ReactNode, useMemo, useState } from "react"
import { Linking, Platform, ScrollView, StyleSheet, Text, View } from "react-native"
import { useInbox, type Computer, type InboxChat, type Model } from "@/hub"
import { ContentBoundary } from "@/ui/error-boundary"
import { FileTypeIcon } from "@/ui/file-type-icon"
import { Icon } from "@/ui/icon"
import { useTheme, type Theme } from "@/ui/theme"
import { ChatImageCard, resolveImageSource } from "./chat-images"
import { MermaidDiagram } from "./mermaid"
import { GenerativeUi, openUiFenceLanguages } from "./openui"
import { computeTableColumnWidths } from "./openui/parts"
import { renderPromptToken } from "./prompt-text"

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
  | { type: "list"; items: { marker: string; indent: number; checked?: boolean; nodes: InlineNode[] }[] }
  | { type: "table"; headers: InlineNode[][]; align: ("left" | "center" | "right")[]; rows: InlineNode[][][] }
  | { type: "image"; url: string; alt: string }
  | { type: "quote"; nodes: InlineNode[] }
  | { type: "rule" }
  | { type: "paragraph"; nodes: InlineNode[] }

const headingPattern = /^ {0,3}(#{1,6})\s+(.+?)\s*#*$/
const rulePattern = /^ {0,3}(?:---+|\*\*\*+|___+)\s*$/
const unorderedPattern = /^([ \t]*)([-+*])\s+(.*)$/
const orderedPattern = /^([ \t]*)(\d+)[.)]\s+(.*)$/
const taskPattern = /^\[([ xX])\]\s+(.*)$/
const quotePattern = /^ {0,3}>\s?(.*)$/
const imageBlockPattern = /^\s*!\[([^\]\n]*)\]\(((?:[^\s()]|\([^\s()]*\))+)(?:\s+"[^"]*")?\)\s*$/
const htmlImageBlockPattern = /^\s*<img\b[^>]*\bsrc="([^"]+)"[^>]*\/?>\s*$/i
const tableSepPattern = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/

const isBlockStart = (line: string) =>
  headingPattern.test(line)
  || rulePattern.test(line)
  || unorderedPattern.test(line)
  || orderedPattern.test(line)
  || quotePattern.test(line)
  || imageBlockPattern.test(line)
  || htmlImageBlockPattern.test(line)

const indentDepth = (spaces: string) => Math.floor(spaces.replace(/\t/g, "  ").length / 2)

// Link addresses match one character at a time. A nested `+` takes exponential time on the unclosed link of a streaming reply.
const inlinePattern =
  /\\([\\`*_{}[\]()#+\-.!~])|`([^`\n]+)`|\[([^\]\n]+)\]\(((?:[^\s()]|\([^\s()]*\))+)\)|\*\*\*(?!\s)([^\n]+?)(?<!\s)\*\*\*|(?<!\w)___(?!\s)([^\n]+?)(?<!\s)___(?!\w)|\*\*(?!\s)([^\n]+?)(?<!\s)\*\*|(?<!\w)__(?!\s)([^\n]+?)(?<!\s)__(?!\w)|\*(?!\s)([^*\n]+?)(?<!\s)\*|(?<!\w)_(?!\s)([^_\n]+?)(?<!\s)_(?!\w)|~~(?!\s)([^\n]+?)(?<!\s)~~|(https?:\/\/[^\s<>()]+)/g

const safeUrl = /^(https?:|mailto:)/i
const filePathPattern = /(?:\.{0,2}\/)?(?:(?:[\w@.[\]-]+|\([\w-]+\))\/)+[\w@.[\]-]+\.[a-z][a-z0-9]{0,7}(?::\d+(?:[:-]\d+)?)?/i
const inlineFilePattern = new RegExp(
  String.raw`(?<![\w/:.@~-])(?![\w.-]+\.(?:com|org|net|io|dev|ai|app)\/)(${filePathPattern.source})(?![\w/])`,
  "gi",
)
const onlyFilePath = new RegExp(`^${filePathPattern.source}$`, "i")

function splitTableCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "")
  return trimmed.split("|").map(cell => cell.trim())
}

function parseTableAlign(line: string): ("left" | "center" | "right")[] {
  return splitTableCells(line).map(cell => {
    const left = cell.startsWith(":")
    const right = cell.endsWith(":")
    if (left && right) return "center"
    if (right) return "right"
    return "left"
  })
}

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

    const img = imageBlockPattern.exec(line)
    if (img) {
      blocks.push({ type: "image", alt: img[1] || "Image", url: img[2] })
      i++
      continue
    }

    const htmlImg = htmlImageBlockPattern.exec(line)
    if (htmlImg) {
      const altMatch = /\balt="([^"]*)"/i.exec(line)
      blocks.push({ type: "image", alt: altMatch?.[1] || "Image", url: htmlImg[1] })
      i++
      continue
    }

    // GFM pipe table: header row + separator row.
    if (line.includes("|") && i + 1 < lines.length && tableSepPattern.test(lines[i + 1])) {
      const headers = splitTableCells(line).map(cell => parseInline(cell))
      const align = parseTableAlign(lines[i + 1])
      i += 2
      const rows: InlineNode[][][] = []
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        rows.push(splitTableCells(lines[i]).map(cell => parseInline(cell)))
        i++
      }
      blocks.push({ type: "table", headers, align, rows })
      continue
    }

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
      const rawItems: { marker: string; indent: number; checked?: boolean; text: string }[] = []
      while (i < lines.length) {
        const current = lines[i]
        const ul = unorderedPattern.exec(current)
        if (ul) {
          const task = taskPattern.exec(ul[3])
          if (task) {
            rawItems.push({ marker: "", indent: indentDepth(ul[1]), checked: task[1].toLowerCase() === "x", text: task[2] })
          } else {
            rawItems.push({ marker: "•", indent: indentDepth(ul[1]), text: ul[3] })
          }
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
        items: rawItems.map(item => ({ marker: item.marker, indent: item.indent, checked: item.checked, nodes: parseInline(item.text) })),
      })
      continue
    }

    const paragraph: string[] = []
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) {
      if (lines[i].includes("|") && i + 1 < lines.length && tableSepPattern.test(lines[i + 1])) break
      paragraph.push(lines[i])
      i++
    }
    blocks.push({ type: "paragraph", nodes: parseInline(paragraph.join("\n")) })
  }

  return blocks
}

export function parseMarkdown(raw: string): MarkdownBlock[] {
  const text = quoteLinks(raw).replace(/<\/?proposed_plan>\s*/g, "").replace(/\r\n?/g, "\n")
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

function isFileHref(href: string): string | undefined {
  if (/^(?:https?:|mailto:|#|\/\/)/i.test(href)) return undefined
  if (!/^(?:\/|\.{1,2}\/|file:\/\/|[a-z]:[\\/])/i.test(href) && !/^[^\s:]+\.[a-z0-9]+(?::\d+|#L\d+)?$/i.test(href)) return undefined
  try { return decodeURIComponent(href.replace(/^file:\/\//i, "")) } catch { return href }
}

type InlineContext = {
  theme: Theme
  computers: ReadonlyMap<string, Computer>
  chats: ReadonlyMap<string, InboxChat>
  models: ReadonlyMap<string, Model>
  skillNames?: readonly string[]
}

function renderRichText(text: string, ctx: InlineContext, keyPrefix: string): ReactNode[] {
  // 1. Prompt mentions (`@file:`, `@project-file:`, `@app:`, `@device:`, `@chat:`, `@scratchpad:`, `$skill`, `/delegate @model:...`)
  const mentions = promptTokens(text, ctx.skillNames)
  if (mentions.length) {
    const out: ReactNode[] = []
    let offset = 0
    for (const mention of mentions) {
      if (mention.start > offset) out.push(...renderRichText(text.slice(offset, mention.start), ctx, `${keyPrefix}b${offset}.`))
      out.push(renderPromptToken(mention, ctx.theme, ctx.computers, ctx.chats, ctx.models, `${keyPrefix}m${mention.start}`))
      offset = mention.start + mention.token.length
    }
    if (offset < text.length) out.push(...renderRichText(text.slice(offset), ctx, `${keyPrefix}e${offset}.`))
    return out
  }

  // 2. Qualified GitHub shorthand (`owner/repo#123`) and project file paths (`src/foo/bar.ts:42`)
  type Span = { start: number; end: number; node: ReactNode }
  const spans: Span[] = []
  for (const match of text.matchAll(gitHubShorthand)) {
    const [, repo, qualified] = match
    if (!repo || !qualified || match.index === undefined) continue
    const url = gitHubRefUrl({ repo: repo.toLowerCase(), number: Number(qualified) })
    if (!url) continue
    spans.push({
      start: match.index,
      end: match.index + match[0].length,
      node: (
        <Text
          key={`${keyPrefix}gh${match.index}`}
          accessibilityRole="link"
          style={[styles.link, { color: ctx.theme.fileMention }]}
          onPress={() => openSafeUrl(url)}
        >
          {match[0]}
        </Text>
      ),
    })
  }
  for (const match of text.matchAll(inlineFilePattern)) {
    const start = match.index ?? 0
    const end = start + match[0].length
    if (spans.some(span => start < span.end && end > span.start)) continue
    const path = match[1]
    const name = path.split("/").at(-1) || path
    spans.push({
      start,
      end,
      node: (
        <Text key={`${keyPrefix}f${start}`} style={[styles.fileMention, { color: ctx.theme.fileMention }]}>
          <View style={styles.inlineIcon}><FileTypeIcon path={path} size={13} /></View>
          {name}
        </Text>
      ),
    })
  }
  if (!spans.length) return [<Fragment key={`${keyPrefix}t`}>{text}</Fragment>]

  spans.sort((a, b) => a.start - b.start)
  const out: ReactNode[] = []
  let offset = 0
  for (const span of spans) {
    if (span.start < offset) continue
    if (span.start > offset) out.push(<Fragment key={`${keyPrefix}s${offset}`}>{text.slice(offset, span.start)}</Fragment>)
    out.push(span.node)
    offset = span.end
  }
  if (offset < text.length) out.push(<Fragment key={`${keyPrefix}s${offset}`}>{text.slice(offset)}</Fragment>)
  return out
}

function renderInline(nodes: InlineNode[], ctx: InlineContext, keyPrefix = ""): ReactNode[] {
  const { theme } = ctx
  return nodes.map((node, index) => {
    const key = `${keyPrefix}${index}`
    switch (node.type) {
      case "text":
        return <Fragment key={key}>{renderRichText(node.text, ctx, `${key}.`)}</Fragment>
      case "code":
        if (onlyFilePath.test(node.text)) {
          const name = node.text.split("/").at(-1) || node.text
          return (
            <Text key={key} style={[styles.fileMention, { color: theme.fileMention }]}>
              <View style={styles.inlineIcon}><FileTypeIcon path={node.text} size={13} /></View>
              {name}
            </Text>
          )
        }
        return (
          <Text key={key} style={[styles.inlineCode, { backgroundColor: theme.secondary, color: theme.foreground }]}>
            {node.text}
          </Text>
        )
      case "bold":
        return <Text key={key} style={styles.bold}>{renderInline(node.children, ctx, `${key}.`)}</Text>
      case "italic":
        return <Text key={key} style={styles.italic}>{renderInline(node.children, ctx, `${key}.`)}</Text>
      case "boldItalic":
        return <Text key={key} style={styles.boldItalic}>{renderInline(node.children, ctx, `${key}.`)}</Text>
      case "strike":
        return <Text key={key} style={styles.strike}>{renderInline(node.children, ctx, `${key}.`)}</Text>
      case "link": {
        if (node.url.startsWith("helios-mention:")) {
          try {
            const token = promptTokens(decodeURIComponent(node.url.slice("helios-mention:".length)), ctx.skillNames)[0]
            if (token) return renderPromptToken(token, theme, ctx.computers, ctx.chats, ctx.models, key)
          } catch { /* Show the label for malformed links. */ }
        }
        const external = safeUrl.test(node.url)
        const fileTarget = !external ? isFileHref(node.url) : undefined
        if (fileTarget) {
          // The link already owns the icon, even when its label is a path or inline code.
          const label = inlinePlainText(node.children)
          return (
            <Text key={key} style={[styles.fileMention, { color: theme.fileMention }]}>
              <View style={styles.inlineIcon}><FileTypeIcon path={fileTarget} size={13} /></View>
              {onlyFilePath.test(label) ? label.split("/").at(-1) : label}
            </Text>
          )
        }
        const gh = external ? gitHubRefFromUrl(node.url) : undefined
        return (
          <Text
            key={key}
            accessibilityRole={external ? "link" : undefined}
            style={external ? [styles.link, { color: gh ? theme.fileMention : theme.mark }] : undefined}
            onPress={external ? () => openSafeUrl(node.url) : undefined}
          >
            {renderInline(node.children, ctx, `${key}.`)}
          </Text>
        )
      }
    }
  })
}

function inlinePlainText(nodes: readonly InlineNode[]): string {
  return nodes.map(node => {
    if (node.type === "text" || node.type === "code") return node.text
    return inlinePlainText(node.children)
  }).join("")
}

function MarkdownTable({
  headers,
  align,
  rows,
  ctx,
}: {
  headers: InlineNode[][]
  align: ("left" | "center" | "right")[]
  rows: InlineNode[][][]
  ctx: InlineContext
}) {
  const [boxWidth, setBoxWidth] = useState(0)
  const { theme } = ctx
  const colWidths = useMemo(() => computeTableColumnWidths(
    headers.map(inlinePlainText),
    rows.map(row => headers.map((_, col) => inlinePlainText(row[col] ?? []))),
    boxWidth,
  ), [boxWidth, headers, rows])

  return (
    <View
      onLayout={event => setBoxWidth(Math.round(event.nativeEvent.layout.width))}
      style={[styles.tableBox, { backgroundColor: theme.card, borderColor: theme.border }]}
    >
      <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false}>
        <View>
          <View style={[styles.tableRow, { borderBottomColor: theme.border }]}>
            {headers.map((header, col) => (
              <View key={col} style={[styles.tableCell, { width: colWidths[col] }]}>
                <Text selectable style={[styles.tableHeader, { color: theme.muted, textAlign: align[col] ?? "left" }]}>
                  {renderInline(header, ctx, `th${col}.`)}
                </Text>
              </View>
            ))}
          </View>
          {rows.map((row, rowIndex) => (
            <View
              key={rowIndex}
              style={[
                styles.tableRow,
                rowIndex < rows.length - 1 ? { borderBottomColor: theme.border } : styles.tableLastRow,
              ]}
            >
              {headers.map((_, col) => (
                <View key={col} style={[styles.tableCell, { width: colWidths[col] }]}>
                  <Text selectable style={[styles.tableCellText, { color: theme.foreground, textAlign: align[col] ?? "left" }]}>
                    {renderInline(row[col] ?? [], ctx, `td${rowIndex}.${col}.`)}
                  </Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  )
}

type MarkdownProps = {
  text: string
  chatId?: string
  settled?: boolean
  prompt?: boolean
  skillNames?: readonly string[]
  onSend?: (message: string) => void
}

/** Text that cannot be drawn as Markdown shows as written, until it changes. */
export const Markdown = memo(function Markdown(props: MarkdownProps) {
  const theme = useTheme()
  return (
    <ContentBoundary resetKey={props.text} fallback={<Text selectable style={[styles.body, { color: theme.foreground }]}>{props.text}</Text>}>
      <MarkdownBlocks {...props} />
    </ContentBoundary>
  )
})

function MarkdownBlocks({ text, chatId, settled = true, prompt = false, skillNames, onSend }: MarkdownProps) {
  const theme = useTheme()
  const { computers, chats, models } = useInbox()
  const blocks = useMemo(() => getParsedMarkdown(text, settled), [text, settled])
  const ctx = useMemo<InlineContext>(() => ({
    theme,
    computers: new Map(computers.map(item => [item.id, item])),
    chats: new Map(chats.map(item => [item.id, item])),
    models: new Map(models.map(item => [item.id, item])),
    skillNames,
  }), [chats, computers, models, skillNames, theme])

  if (!blocks.length) return null

  return (
    <View style={styles.root}>
      {blocks.map((block, index) => {
        switch (block.type) {
          case "paragraph":
            return (
              <Text key={index} selectable style={[styles.body, { color: theme.foreground }]}>
                {renderInline(block.nodes, ctx)}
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
                {renderInline(block.nodes, ctx)}
              </Text>
            )
          }
          case "image": {
            const source = prompt ? undefined : resolveImageSource(block.url, chatId)
            if (!source) {
              return <Text key={index} style={[styles.body, { color: theme.muted }]}>{block.alt}</Text>
            }
            return (
              <ChatImageCard
                key={index}
                image={{ key: `md:${index}:${block.url}`, source, alt: block.alt }}
              />
            )
          }
          case "table":
            return <MarkdownTable key={index} headers={block.headers} align={block.align} rows={block.rows} ctx={ctx} />
          case "list":
            return (
              <View key={index} style={styles.list}>
                {block.items.map((item, itemIndex) => (
                  <View key={itemIndex} style={[styles.listRow, { paddingLeft: Math.min(item.indent, 3) * 14 }]}>
                    {item.checked !== undefined ? (
                      <View style={styles.taskIcon}>
                        <Icon icon={item.checked ? CheckmarkCircle02Icon : CircleIcon} size={16} color={item.checked ? "success" : "muted"} />
                      </View>
                    ) : (
                      <Text style={[styles.listMarker, { color: theme.muted }]}>{item.marker}</Text>
                    )}
                    <Text selectable style={[styles.body, styles.listText, { color: item.checked ? theme.muted : theme.foreground }]}>
                      {renderInline(item.nodes, ctx)}
                    </Text>
                  </View>
                ))}
              </View>
            )
          case "quote":
            return (
              <View key={index} style={[styles.quote, { borderLeftColor: theme.border }]}>
                <Text selectable style={[styles.quoteText, { color: theme.muted }]}>
                  {renderInline(block.nodes, ctx)}
                </Text>
              </View>
            )
          case "rule":
            return <View key={index} style={[styles.rule, { backgroundColor: theme.border }]} />
          case "code": {
            const codeBlock = (
              <View style={[styles.codeBlock, { backgroundColor: theme.secondary }]}>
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
            if (!prompt && block.language && openUiFenceLanguages.has(block.language.toLowerCase())) {
              return <GenerativeUi key={index} source={block.code} streaming={!settled} onSend={onSend} fallback={codeBlock} />
            }
            if (!prompt && block.language?.toLowerCase() === "mermaid") {
              return <MermaidDiagram key={index} source={block.code} streaming={!settled} fallback={codeBlock} />
            }
            return <Fragment key={index}>{codeBlock}</Fragment>
          }
        }
      })}
    </View>
  )
}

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
  fileMention: { fontWeight: "500" },
  inlineIcon: { paddingRight: 3, transform: [{ translateY: 2 }] },
  inlineCode: { fontFamily: monoFont, fontSize: 14 },
  list: { gap: 6 },
  listRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  listMarker: { fontSize: 16, lineHeight: 24, fontVariant: ["tabular-nums"], minWidth: 14 },
  taskIcon: { marginTop: 4 },
  listText: { flex: 1 },
  tableBox: { borderRadius: 12, borderCurve: "continuous", borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  tableRow: { flexDirection: "row", alignItems: "flex-start", borderBottomWidth: StyleSheet.hairlineWidth },
  tableLastRow: { borderBottomWidth: 0 },
  tableCell: { paddingHorizontal: 12, paddingVertical: 9 },
  tableHeader: { fontSize: 12.5, lineHeight: 17, fontWeight: "600" },
  tableCellText: { fontSize: 14, lineHeight: 20 },
  quote: { borderLeftWidth: 2, paddingLeft: 12 },
  quoteText: { fontSize: 15, lineHeight: 23 },
  rule: { height: StyleSheet.hairlineWidth, marginVertical: 4 },
  codeBlock: { borderRadius: 12, overflow: "hidden" },
  codeLang: { fontSize: 12, lineHeight: 16, paddingHorizontal: 14, paddingTop: 10 },
  codeScroll: { paddingHorizontal: 14, paddingVertical: 12 },
  codeText: { fontFamily: monoFont, fontSize: 13.5, lineHeight: 20 },
})
