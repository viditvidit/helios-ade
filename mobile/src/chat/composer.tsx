import { ArrowUp02Icon, PlusSignIcon, StopIcon } from "@hugeicons/core-free-icons"
import * as Haptics from "expo-haptics"
import { type ComponentRef, type RefObject, useEffect, useRef, useState } from "react"
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native"
import { useInbox, type Model } from "@/hub"
import { AgentIcon } from "@/ui/agent-icon"
import { Icon } from "@/ui/icon"
import { Surface } from "@/ui/surface"
import { useTheme } from "@/ui/theme"
import {
  activeMentionAt,
  hydrateMentions,
  makeDisplayHandle,
  MentionMenu,
  serializeMentions,
  type MentionOption,
} from "./mention-menu"

export type ComposerInputRef = ComponentRef<typeof TextInput>

export type ComposerProps = {
  placeholder: string
  onSend: (prompt: string) => void
  autoFocus?: boolean
  disabled?: boolean
  value?: string
  onChangeText?: (text: string) => void
  inputRef?: RefObject<ComposerInputRef | null>
  /** Enables `@mentions` search for files, folders, apps, scratchpads, computers, and chats. */
  projectId?: string
  chatId?: string
  /** Current model shown as a tappable SVGL logo right before the send button. */
  model?: Model
  onPressModel?: () => void
  /** Set while the chat is working. An empty composer then shows Stop. */
  onStop?: () => void
  stopDisabled?: boolean
  stopping?: boolean
  /** Error shown directly above the composer. */
  error?: string
}

const maxLines = 6

export function Composer({
  placeholder,
  onSend,
  autoFocus,
  disabled,
  value,
  onChangeText,
  inputRef,
  projectId,
  chatId,
  model,
  onPressModel,
  onStop,
  stopDisabled,
  stopping,
  error,
}: ComposerProps) {
  const theme = useTheme()
  const { fontScale } = useWindowDimensions()
  const { computers, chats, models } = useInbox()
  const internalRef = useRef<ComposerInputRef>(null)
  const resolvedRef = inputRef ?? internalRef

  const [localText, setLocalText] = useState("")
  const [caret, setCaret] = useState(0)
  const handlesRef = useRef(new Map<string, string>())
  const prevTextRef = useRef("")

  const rawText = value ?? localText
  const setRawText = onChangeText ?? setLocalText

  // Hydrate any canonical mention tokens (e.g. from withdrawn outbox messages or saved drafts) into clean short handles.
  useEffect(() => {
    if (!rawText) {
      handlesRef.current.clear()
      return
    }
    if (/@(?:project-(?:file|folder)|chat|scratchpad|device|model):/.test(rawText)) {
      const display = hydrateMentions(rawText, computers, chats, models, handlesRef.current)
      if (display !== rawText) setRawText(display)
    }
  }, [chats, computers, models, rawText, setRawText])

  const trimmed = rawText.trim()
  const hasText = trimmed.length > 0
  const showStop = Boolean(onStop) && !hasText
  const actionDisabled = showStop ? Boolean(stopDisabled || stopping) : Boolean(disabled || !hasText)
  const maxHeight = Math.round(21 * maxLines * fontScale)

  const activeMention = projectId ? activeMentionAt(rawText, caret) : null

  function handleChangeText(next: string) {
    const prev = prevTextRef.current
    prevTextRef.current = next
    if (caret === prev.length) setCaret(next.length)
    else setCaret(current => Math.max(0, Math.min(current + (next.length - prev.length), next.length)))
    setRawText(next)
  }

  function handleSelectMention(option: MentionOption) {
    if (!activeMention) return
    const handle = makeDisplayHandle(option, handlesRef.current)
    if (!option.token.endsWith(":")) handlesRef.current.set(handle, option.token)
    const before = rawText.slice(0, activeMention.start)
    const after = rawText.slice(activeMention.end)
    const spacer = option.token.endsWith(":") || /^\s/.test(after) ? "" : " "
    const next = `${before}${handle}${spacer}${after}`
    const nextCaret = before.length + handle.length + spacer.length
    prevTextRef.current = next
    setRawText(next)
    setCaret(nextCaret)
    if (process.env.EXPO_OS === "ios") void Haptics.selectionAsync().catch(() => {})
  }

  function handleInsertMention() {
    if (!projectId) return
    const pos = Math.max(0, Math.min(caret, rawText.length))
    const before = rawText.slice(0, pos)
    const after = rawText.slice(pos)
    const needsSpace = before.length > 0 && !/\s$/.test(before)
    const insert = needsSpace ? " @" : "@"
    const next = `${before}${insert}${after}`
    const nextCaret = before.length + insert.length
    prevTextRef.current = next
    setRawText(next)
    setCaret(nextCaret)
    if (process.env.EXPO_OS === "ios") void Haptics.selectionAsync().catch(() => {})
    requestAnimationFrame(() => resolvedRef.current?.focus())
  }

  function handleAction() {
    if (actionDisabled) return
    if (showStop) {
      if (process.env.EXPO_OS === "ios") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
      onStop?.()
      return
    }
    if (!hasText) return
    if (process.env.EXPO_OS === "ios") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    const serialized = serializeMentions(trimmed, handlesRef.current)
    handlesRef.current.clear()
    prevTextRef.current = ""
    setCaret(0)
    onSend(serialized)
    setRawText("")
  }

  return (
    <View style={styles.wrap}>
      {activeMention && (
        <MentionMenu
          active={activeMention}
          projectId={projectId}
          chatId={chatId}
          onSelect={handleSelectMention}
        />
      )}
      {error && (
        <Text accessibilityRole="alert" style={[styles.error, { color: theme.destructive }]}>
          {error}
        </Text>
      )}
      <Surface style={[styles.bar, Boolean(projectId) && styles.barWithPlus]}>
        {Boolean(projectId) && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Insert file, app, skill, or chat reference"
            onPress={handleInsertMention}
            style={({ pressed }) => [styles.plusHit, pressed && styles.pressed]}
          >
            <Icon icon={PlusSignIcon} size={20} color="muted" />
          </Pressable>
        )}
        <Pressable
          accessible={false}
          onPress={() => resolvedRef.current?.focus()}
          style={styles.inputWrap}
        >
          <TextInput
            ref={resolvedRef}
            value={rawText}
            onChangeText={handleChangeText}
            onSelectionChange={({ nativeEvent: { selection } }) => setCaret(selection.end)}
            placeholder={placeholder}
            placeholderTextColor={theme.muted}
            multiline
            autoFocus={autoFocus}
            accessibilityLabel={placeholder}
            selectionColor={theme.mark}
            style={[styles.input, { color: theme.foreground, maxHeight }]}
          />
        </Pressable>
        {onPressModel && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={model ? `Model: ${model.name}` : "Select model"}
            onPress={onPressModel}
            style={({ pressed }) => [styles.modelHit, pressed && styles.pressed]}
          >
            <AgentIcon
              agent={model?.providerKind ?? "codex"}
              identity={model?.agentId ?? model?.provider}
              size={18}
              fallback="AI"
            />
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={showStop ? (stopping ? "Stopping response" : "Stop response") : "Send message"}
          accessibilityHint={showStop && stopDisabled ? "Requires a live connection" : undefined}
          accessibilityState={{ disabled: actionDisabled, busy: showStop && Boolean(stopping) }}
          disabled={actionDisabled}
          onPress={handleAction}
          style={({ pressed }) => [styles.actionHit, pressed && styles.pressed]}
        >
          <View style={[styles.actionCircle, { backgroundColor: theme.foreground, opacity: actionDisabled ? 0.22 : 1 }]}>
            {showStop && stopping
              ? <ActivityIndicator size="small" color={theme.background} style={styles.spinner} />
              : <Icon icon={showStop ? StopIcon : ArrowUp02Icon} size={showStop ? 14 : 18} color="background" />}
          </View>
        </Pressable>
      </Surface>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  error: { fontSize: 13, lineHeight: 18, paddingHorizontal: 14 },
  bar: {
    flexDirection: "row",
    alignItems: "flex-end",
    borderRadius: 26,
    paddingLeft: 16,
    paddingRight: 4,
    paddingVertical: 4,
    gap: 2,
  },
  barWithPlus: {
    paddingLeft: 4,
  },
  plusHit: {
    width: 40,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  // Centered vertically inside the 44pt single-line row so the placeholder and first line align cleanly with the send button.
  inputWrap: {
    flex: 1,
    minHeight: 44,
    justifyContent: "center",
    paddingVertical: 8,
  },
  input: {
    fontSize: 16,
    paddingTop: 0,
    paddingBottom: 0,
    textAlignVertical: "center",
  },
  modelHit: {
    width: 36,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  actionHit: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  actionCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  spinner: { transform: [{ scale: 0.72 }] },
  pressed: { opacity: 0.7 },
})
