import { ArrowDown01Icon, ArrowRight01Icon, ComputerTerminal01Icon, HelpCircleIcon } from "@hugeicons/core-free-icons"
import type { ToolAction, ToolPart, TranscriptPart } from "@helios/shared/runner"
import { memo, useEffect, useState } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { HeliosMark } from "@/ui/helios-mark"
import { Icon } from "@/ui/icon"
import { useTheme } from "@/ui/theme"
import { Markdown, monoFont } from "./markdown"

const wording: Record<ToolAction["kind"], [string, string, string, string]> = {
  read: ["Reading", "Read", "file", "files"],
  edit: ["Editing", "Edited", "file", "files"],
  delete: ["Deleting", "Deleted", "file", "files"],
  move: ["Moving", "Moved", "file", "files"],
  execute: ["Running", "Ran", "command", "commands"],
  list: ["Listing", "Listed", "directory", "directories"],
  search: ["Searching for", "Searched for", "query", "queries"],
  fetch: ["Fetching", "Fetched", "page", "pages"],
}

const nativeNames = new Set(["commandExecution", "fileChange", "webSearch", "mcpToolCall", "dynamicToolCall"])
const pendingStatuses = new Set(["inProgress", "in_progress", "running", "pending"])
const maxOutputChars = 2000

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) return `${hours}h ${minutes}m`
  if (minutes > 0) return `${minutes}m ${seconds}s`
  return `${seconds}s`
}

export function useElapsedMs(startedAt: number, finishedAt: number | undefined, live: boolean): number | undefined {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!live || finishedAt !== undefined) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [live, finishedAt])

  if (finishedAt !== undefined) return Math.max(0, finishedAt - startedAt)
  if (live) return Math.max(0, now - startedAt)
  return undefined
}

/** Interactive replies and plans stay in view wherever the agent wrote them. */
const keepsInReply = /^\s*(?:`{3,}|~{3,})(?:openui-lang|openui)\b|<proposed_plan>/m

/** The reply is what the agent wrote last. Messages it wrote between earlier steps join the work, like labelled commentary. */
export function splitTurnParts(parts: TranscriptPart[]): { work: TranscriptPart[]; reply: string } {
  const isReply = (part: TranscriptPart) => part.type === "text" && !part.phase && Boolean(part.text.trim())
  const last = parts.findLastIndex(isReply)
  const from = parts.findLastIndex((part, index) => index < last && part.type === "tool") + 1
  const work: TranscriptPart[] = []
  const reply: string[] = []
  for (const [index, part] of parts.entries()) {
    if (part.type === "text" && !part.text.trim()) continue
    if (part.type === "text" && isReply(part) && (index >= from || keepsInReply.test(part.text))) reply.push(part.text)
    else work.push(part)
  }
  return { work, reply: reply.join("\n\n") }
}

function unwrapShell(command: string): string {
  return command.replace(/^(?:\/[^\s]+\/)?(?:zsh|bash|sh) -(?:lc|c) (["'])([\s\S]*)\1$/, "$2")
}

function shortTarget(kind: ToolAction["kind"], target: string): string {
  if (kind === "fetch") {
    try { const url = new URL(target); return url.host + url.pathname } catch { return target }
  }
  if (kind === "execute") return unwrapShell(target)
  if (kind === "search") return target
  return target.split(/[/\\]/).filter(Boolean).at(-1) ?? target
}

export function toolStepLabel(part: ToolPart, live: boolean): string {
  const running = live && pendingStatuses.has(part.status)
  if (!part.action) {
    if (running && part.status !== "pending" && part.activity) return part.activity
    const path = part.locations?.[0]
    const clean = unwrapShell(part.name)
    return path && !clean.includes(shortTarget("read", path)) ? `${clean} · ${shortTarget("read", path)}` : clean
  }
  const [present, past, noun, plural] = wording[part.action.kind]
  const first = part.action.targets[0]
  if (!first && !nativeNames.has(part.name)) return unwrapShell(part.name)
  const subject = first
    ? shortTarget(part.action.kind, first) + (part.action.targets.length > 1 ? ` +${part.action.targets.length - 1}` : "")
    : noun
  if (!running && part.status !== "completed") return first ? subject : unwrapShell(part.name)
  return `${running ? present : past} ${first ? subject : plural}`
}

function truncateOutput(output: string): string {
  const trimmed = output.trim()
  if (trimmed.length <= maxOutputChars) return trimmed
  return `${trimmed.slice(0, maxOutputChars)}…`
}

type TurnWorkProps = {
  turnId: string
  chatId: string
  skillNames?: readonly string[]
  onSend?: (prompt: string) => void
  work: TranscriptPart[]
  elapsedMs?: number
  live: boolean
  waitingForApproval?: boolean
}

export const TurnWork = memo(function TurnWork({ turnId, chatId, skillNames, onSend, work, elapsedMs, live, waitingForApproval }: TurnWorkProps) {
  const theme = useTheme()
  // Tie expansion to turnId so FlashList cell recycling never leaks open steps to another turn.
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const expanded = expandedId === turnId
  if (!work.length) return null

  const preview = live && !expanded
  const latest = preview && work.findLast(part => part.type === "text" && part.phase !== "reasoning" && part.text.trim())
  const tools = preview ? work.filter(part => part.type === "tool") : []
  const tool = tools.findLast(part => pendingStatuses.has(part.status)) ?? tools.at(-1)
  const stepCount = `${work.length} ${work.length === 1 ? "step" : "steps"}`
  const summary = elapsedMs !== undefined
    ? `${live ? "Working" : "Worked"} for ${formatDuration(elapsedMs)}`
    : live ? "Working…" : stepCount
  const a11yLabel = summary === stepCount ? summary : `${summary}, ${stepCount}`

  return (
    <View style={styles.container}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={a11yLabel}
        accessibilityState={{ expanded }}
        accessibilityHint={expanded ? "Collapses work steps" : "Expands work steps"}
        onPress={() => setExpandedId(current => current === turnId ? null : turnId)}
        style={({ pressed }) => [styles.trigger, pressed && styles.pressed]}
      >
        {live && (waitingForApproval ? <Icon icon={HelpCircleIcon} size={16} color="attention" /> : <HeliosMark working size={16} />)}
        <Text numberOfLines={1} ellipsizeMode="middle" style={[styles.triggerText, { color: theme.muted }]}>
          {summary}
        </Text>
        <Icon icon={expanded ? ArrowDown01Icon : ArrowRight01Icon} size={15} color="muted" />
      </Pressable>

      {latest && latest.type === "text" && (
        <Markdown text={latest.text} chatId={chatId} settled={false} skillNames={skillNames} onSend={onSend} />
      )}
      {tool && (
        <Pressable accessibilityRole="button" accessibilityHint="Expands work steps" onPress={() => setExpandedId(turnId)}
          style={({ pressed }) => [styles.trigger, pressed && styles.pressed]}>
          <Icon icon={ComputerTerminal01Icon} size={15} color="muted" />
          <Text numberOfLines={1} style={[styles.triggerText, { color: theme.muted }]}>{toolStepLabel(tool, true)}</Text>
          {tools.length > 1 && <Text style={[styles.noteText, { color: theme.muted }]}>+{tools.length - 1} {tools.length === 2 ? "step" : "steps"}</Text>}
        </Pressable>
      )}

      {expanded && (
        <View style={[styles.steps, { borderLeftColor: theme.border }]}>
          {work.map((part, index) => {
            if (part.type !== "tool") {
              if (part.phase !== "reasoning") {
                return <Markdown key={index} text={part.text} chatId={chatId} settled={!live} skillNames={skillNames} onSend={onSend} />
              }
              return (
                <Text key={index} selectable style={[styles.noteText, styles.reasoningText, { color: theme.muted }]}>
                  {part.text.trim()}
                </Text>
              )
            }
            const failed = part.status === "failed"
            const label = toolStepLabel(part, live)
            const output = truncateOutput(part.output)
            const command = part.action?.kind === "execute" ? part.action.targets[0] : undefined
            const showCommand = Boolean(command && !label.includes(unwrapShell(command)))
            return (
              <View key={part.toolCallId ?? index} style={styles.toolStep}>
                <View style={styles.toolHeader}>
                  <Text
                    selectable
                    style={[styles.toolLabel, { color: failed ? theme.destructive : theme.foreground }]}
                  >
                    {label}
                  </Text>
                  {failed && <Text style={[styles.toolStatus, { color: theme.destructive }]}>Failed</Text>}
                </View>
                {(showCommand || output.length > 0) && (
                  <View style={[styles.outputBox, { backgroundColor: theme.secondary }]}>
                    {showCommand && (
                      <Text selectable style={[styles.outputText, { color: theme.foreground }]}>
                        {unwrapShell(command!)}
                      </Text>
                    )}
                    {output.length > 0 && (
                      <Text selectable style={[styles.outputText, { color: theme.muted }]}>
                        {output}
                      </Text>
                    )}
                  </View>
                )}
              </View>
            )
          })}
        </View>
      )}
    </View>
  )
})

const styles = StyleSheet.create({
  container: { gap: 4 },
  trigger: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    paddingVertical: 6,
    marginVertical: -4,
    alignSelf: "flex-start",
    maxWidth: "100%",
  },
  pressed: { opacity: 0.6 },
  triggerText: { fontSize: 14, lineHeight: 20, flexShrink: 1, fontVariant: ["tabular-nums"] },
  steps: { borderLeftWidth: StyleSheet.hairlineWidth, paddingLeft: 12, marginLeft: 4, gap: 10, paddingVertical: 4 },
  noteText: { fontSize: 14, lineHeight: 20 },
  reasoningText: { fontStyle: "italic" },
  toolStep: { gap: 6 },
  toolHeader: { flexDirection: "row", alignItems: "baseline", gap: 8, flexWrap: "wrap" },
  toolLabel: { fontSize: 13.5, lineHeight: 19, fontWeight: "500", flexShrink: 1 },
  toolStatus: { fontSize: 12, lineHeight: 16, fontWeight: "500" },
  outputBox: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, gap: 4 },
  outputText: { fontFamily: monoFont, fontSize: 12.5, lineHeight: 18 },
})
