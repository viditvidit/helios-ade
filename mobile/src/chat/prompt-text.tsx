import {
  BubbleChatIcon,
  CubeIcon,
  Cursor01Icon,
  Folder01Icon,
  GithubIcon,
  GitPullRequestIcon,
  Note01Icon,
  QuoteDownIcon,
} from "@hugeicons/core-free-icons"
import { modelMentions, parseModelMention } from "@helios/shared/heliosCommands"
import { promptTokens, type PromptToken } from "@helios/shared/promptTokens"
import { Fragment, memo, type ReactNode, useMemo } from "react"
import { StyleSheet, Text, type StyleProp, type TextStyle, View } from "react-native"
import { useInbox, type Computer, type InboxChat, type Model } from "@/hub"
import { computerIcon } from "@/inbox/computer-tabs"
import { AgentIcon } from "@/ui/agent-icon"
import { appDisplayName, AppLogo } from "@/ui/app-logo"
import { FileTypeIcon } from "@/ui/file-type-icon"
import { Icon } from "@/ui/icon"
import { useTheme, type Theme } from "@/ui/theme"
import { formatEffort } from "./composer-controls"
import { formatModelName } from "./model-names"

const appNameCache = new Map<string, string>()
const scratchpadNameCache = new Map<string, string>()

/** Commands and skills the hub has listed, so one typed by hand is recognized too. */
export const slashNames = ["delegate", "consult", "review", "side"]

export function rememberMentionLabels(items: readonly { kind: string; label: string; token: string }[]) {
  for (const item of items) {
    if (item.kind === "app" && item.token.startsWith("@app:")) {
      appNameCache.set(item.token.slice(5).toLowerCase(), item.label)
    } else if (item.kind === "scratchpad") {
      const id = /^@scratchpad:\{([\w-]+)\}$/.exec(item.token)?.[1]
      if (id) scratchpadNameCache.set(id, item.label)
    } else if (item.kind === "command" || item.kind === "skill") {
      const name = item.label.slice(1)
      if (!slashNames.includes(name)) slashNames.push(name)
    }
  }
}

export function formatMentionLabel(
  mention: PromptToken,
  computers: ReadonlyMap<string, Computer>,
  chats: ReadonlyMap<string, InboxChat>,
  models: ReadonlyMap<string, Model>,
): string {
  const { kind, name } = mention
  if (kind === "device") return computers.get(name)?.name ?? name
  if (kind === "chat") return chats.get(name)?.title ?? "Chat"
  if (kind === "scratchpad") return scratchpadNameCache.get(name) ?? "Scratchpad"
  if (kind === "app") return appNameCache.get(name) ?? appDisplayName(name)
  if (kind === "skill") return mention.token.startsWith("/$") ? name : (name.split(":").at(-1) ?? name)
  if (kind === "quote" || kind === "element" || kind === "github") {
    const summary = (kind === "quote" ? name : name.split("\n", 1)[0]).replace(/\s+/g, " ").trim()
    return summary.length > 36 ? `${summary.slice(0, 35)}…` : summary
  }
  if (kind === "model") {
    const { id, effort } = parseModelMention(name)
    const model = models.get(id)
    const base = formatModelName(id, model) ?? id
    const effortText = formatEffort(effort, model?.reasoningEffortLabels)
    return effortText ? `${base} ${effortText}` : base
  }
  if (kind === "command") {
    const labels = modelMentions(mention.token).map(item => {
      const { id, effort } = parseModelMention(item.name)
      const model = models.get(id)
      const base = formatModelName(id, model) ?? id
      const effortText = formatEffort(effort, model?.reasoningEffortLabels)
      return effortText ? `${base} ${effortText}` : base
    })
    return `${name.charAt(0).toUpperCase() + name.slice(1)} ${labels.join(", ")}`
  }
  return name.split("/").at(-1) || name
}

export function mentionColor(theme: Theme, kind: string): string {
  if (kind === "file" || kind === "chat") return theme.fileMention
  if (kind === "folder") return theme.folderMention
  if (kind === "device") return theme.deviceMention
  if (kind === "skill" || kind === "command") return theme.skillMention
  if (kind === "scratchpad") return theme.scratchpadMention
  return theme.foreground
}

function InlineGlyph({ children }: { children: ReactNode }) {
  return <View style={styles.inlineGlyph}>{children}</View>
}

export function renderPromptToken(
  token: PromptToken,
  theme: Theme,
  computers: ReadonlyMap<string, Computer>,
  chats: ReadonlyMap<string, InboxChat>,
  models: ReadonlyMap<string, Model>,
  key: string,
): ReactNode {
  const { kind, name } = token

  if (kind === "command") {
    const commandLabel = name.charAt(0).toUpperCase() + name.slice(1)
    const chosen = modelMentions(token.token)
    return (
      <Text key={key} style={[styles.badge, { backgroundColor: theme.border, color: theme.foreground }]}>
        {" "}
        <Text style={{ color: theme.muted }}>{commandLabel}</Text>
        {chosen.map(entry => {
          const { id, effort } = parseModelMention(entry.name)
          const model = models.get(id)
          const base = formatModelName(id, model) ?? id
          const effortText = formatEffort(effort, model?.reasoningEffortLabels)
          return (
            <Fragment key={entry.start}>
              {" "}
              {model && (
                <InlineGlyph>
                  <AgentIcon agent={model.providerKind ?? "codex"} identity={model.agentId ?? model.provider} size={13} />
                </InlineGlyph>
              )}
              <Text style={styles.mention}>{base}</Text>
              {Boolean(effortText) && <Text style={{ color: theme.muted }}> {effortText}</Text>}
            </Fragment>
          )
        })}
        {" "}
      </Text>
    )
  }

  if (kind === "model") {
    const { id, effort } = parseModelMention(name)
    const model = models.get(id)
    const base = formatModelName(id, model) ?? id
    const effortText = formatEffort(effort, model?.reasoningEffortLabels)
    return (
      <Text key={key} style={[styles.mention, { color: theme.foreground }]}>
        {model && (
          <InlineGlyph>
            <AgentIcon agent={model.providerKind ?? "codex"} identity={model.agentId ?? model.provider} size={13} />
          </InlineGlyph>
        )}
        {base}
        {Boolean(effortText) && <Text style={{ color: theme.muted, fontWeight: "400" }}> {effortText}</Text>}
      </Text>
    )
  }

  if (kind === "app") {
    const label = appNameCache.get(name) ?? appDisplayName(name)
    return (
      <Text key={key} style={[styles.mention, { color: theme.foreground }]}>
        <InlineGlyph><AppLogo slug={name} name={label} size={13} /></InlineGlyph>
        {label}
      </Text>
    )
  }

  if (kind === "quote" || kind === "element" || kind === "github") {
    const label = formatMentionLabel(token, computers, chats, models)
    const icon = kind === "element"
      ? Cursor01Icon
      : kind === "github"
        ? (/\bPR#/.test(name) ? GitPullRequestIcon : GithubIcon)
        : QuoteDownIcon
    return (
      <Text key={key} style={[styles.badge, { backgroundColor: theme.border, color: theme.foreground }]}>
        {" "}
        <InlineGlyph><Icon icon={icon} size={12} color="muted" /></InlineGlyph>
        {label}
        {" "}
      </Text>
    )
  }

  const label = formatMentionLabel(token, computers, chats, models)
  const color = mentionColor(theme, kind)
  const glyph = kind === "file" ? <FileTypeIcon path={name} size={13} />
    : kind === "folder" ? <Icon icon={Folder01Icon} size={13} color="folderMention" />
    : kind === "device" ? <Icon icon={computerIcon(computers.get(name))} size={13} color="deviceMention" />
    : kind === "chat" ? <Icon icon={BubbleChatIcon} size={13} color="fileMention" />
    : kind === "scratchpad" ? <Icon icon={Note01Icon} size={13} color="scratchpadMention" />
    : kind === "skill" ? <Icon icon={CubeIcon} size={13} color="skillMention" />
    : null

  return (
    <Text key={key} style={[styles.mention, { color }]}>
      {glyph && <InlineGlyph>{glyph}</InlineGlyph>}
      {label}
    </Text>
  )
}

export function formatPlainTitle(
  title: string,
  computers: readonly Computer[] = [],
  chats: readonly InboxChat[] = [],
  models: readonly Model[] = [],
): string {
  const tokens = promptTokens(title)
  if (!tokens.length) return title
  const computerMap = new Map(computers.map(item => [item.id, item]))
  const chatMap = new Map(chats.map(item => [item.id, item]))
  const modelMap = new Map(models.map(item => [item.id, item]))
  let out = ""
  let offset = 0
  for (const token of tokens) {
    out += title.slice(offset, token.start) + formatMentionLabel(token, computerMap, chatMap, modelMap)
    offset = token.start + token.token.length
  }
  return out + title.slice(offset)
}

export const PromptText = memo(function PromptText({
  text,
  skillNames,
  style,
}: {
  text: string
  skillNames?: readonly string[]
  style?: StyleProp<TextStyle>
}) {
  const theme = useTheme()
  const { computers, chats, models } = useInbox()
  const tokens = useMemo(() => promptTokens(text, skillNames), [skillNames, text])

  const computerMap = useMemo(() => new Map(computers.map(item => [item.id, item])), [computers])
  const chatMap = useMemo(() => new Map(chats.map(item => [item.id, item])), [chats])
  const modelMap = useMemo(() => new Map(models.map(item => [item.id, item])), [models])

  if (!tokens.length) {
    return <Text selectable style={[style, { color: theme.foreground }]}>{text}</Text>
  }

  const parts: ReactNode[] = []
  let offset = 0
  for (const token of tokens) {
    if (token.start > offset) {
      parts.push(<Fragment key={`t${offset}`}>{text.slice(offset, token.start)}</Fragment>)
    }
    parts.push(renderPromptToken(token, theme, computerMap, chatMap, modelMap, `m${token.start}`))
    offset = token.start + token.token.length
  }
  if (offset < text.length) {
    parts.push(<Fragment key={`t${offset}`}>{text.slice(offset)}</Fragment>)
  }

  return <Text selectable style={[style, { color: theme.foreground }]}>{parts}</Text>
})

const styles = StyleSheet.create({
  mention: { fontWeight: "500" },
  badge: { fontSize: 14.5, fontWeight: "500" },
  inlineGlyph: { paddingRight: 3, transform: [{ translateY: 2 }] },
})
