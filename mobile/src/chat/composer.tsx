import { ArrowUp02Icon, PlusSignIcon, StopIcon } from "@hugeicons/core-free-icons"
import * as Haptics from "expo-haptics"
import { type ComponentRef, type RefObject, useEffect, useRef, useState } from "react"
import { ActivityIndicator, Keyboard, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native"
import { useInbox, type DraftAttachment } from "@/hub"
import { computerIcon } from "@/inbox/computer-tabs"
import { AgentIcon } from "@/ui/agent-icon"
import { Icon } from "@/ui/icon"
import { Surface } from "@/ui/surface"
import { useTheme } from "@/ui/theme"
import { UsageRing, useModelUsage } from "@/usage"
import { AttachmentTray, type Attachments } from "./attachments"
import { ChatOptionsSheet, type OptionsPage } from "./chat-options-sheet"
import { formatEffort, type ChatControlsState } from "./composer-controls"
import {
  activeMentionAt,
  composerSegments,
  hydrateMentions,
  makeDisplayHandle,
  MentionMenu,
  serializeMentions,
  type MentionOption,
} from "./mention-menu"
import { PasteInput } from "./paste-input"
import { mentionColor } from "./prompt-text"

export type ComposerInputRef = ComponentRef<typeof TextInput>

export type ComposerProps = {
  placeholder: string
  onSend: (prompt: string, attachments: DraftAttachment[]) => void
  /** Model, mode and computer, chosen from the composer's sheet. */
  controls: ChatControlsState
  attachments?: Attachments
  onOpenChanges?: () => void
  /** Opens a new side chat for `/side`. Left out where a chat cannot have one. */
  onSideChat?: () => void
  autoFocus?: boolean
  disabled?: boolean
  value?: string
  onChangeText?: (text: string) => void
  inputRef?: RefObject<ComposerInputRef | null>
  /** Enables `@mentions` search for files, folders, apps, scratchpads, computers, and chats. */
  projectId?: string
  chatId?: string
  /** Set while the chat is working. An empty composer then shows Stop. */
  onStop?: () => void
  stopDisabled?: boolean
  stopping?: boolean
  /** Error shown directly above the composer. */
  error?: string
}

const maxLines = 6
const lineHeight = 21

export function Composer({
  placeholder,
  onSend,
  controls,
  attachments,
  onOpenChanges,
  onSideChat,
  autoFocus,
  disabled,
  value,
  onChangeText,
  inputRef,
  projectId,
  chatId,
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
  const [focused, setFocused] = useState(false)
  const [inputHeight, setInputHeight] = useState(0)
  const [optionsPage, setOptionsPage] = useState<OptionsPage>()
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
    const display = hydrateMentions(rawText, computers, chats, models, handlesRef.current)
    if (display !== rawText) setRawText(display)
  }, [chats, computers, models, rawText, setRawText])

  // The handles live only as long as this composer, so a draft left behind keeps the full tokens.
  const leaving = useRef(() => {})
  leaving.current = () => { if (rawText) setRawText(serializeMentions(rawText, handlesRef.current)) }
  useEffect(() => () => leaving.current(), [])

  const trimmed = rawText.trim()
  const hasAttachments = Boolean(attachments?.items.length)
  const hasContent = trimmed.length > 0 || hasAttachments
  const expanded = focused || hasContent
  const showStop = Boolean(onStop) && !hasContent
  const actionDisabled = showStop ? Boolean(stopDisabled || stopping) : Boolean(disabled || !hasContent)
  const maxHeight = Math.round(lineHeight * maxLines * fontScale)
  const { computer, model } = controls
  const remaining = useModelUsage(model)
  const effort = formatEffort(controls.reasoningEffort, model?.reasoningEffortLabels)

  const activeMention = projectId ? activeMentionAt(rawText, caret) : null

  function handleChangeText(next: string) {
    const prev = prevTextRef.current
    prevTextRef.current = next
    if (caret === prev.length) setCaret(next.length)
    else setCaret(current => Math.max(0, Math.min(current + (next.length - prev.length), next.length)))
    setRawText(next)
  }

  function openSideChat() {
    if (process.env.EXPO_OS === "ios") void Haptics.selectionAsync().catch(() => {})
    Keyboard.dismiss()
    onSideChat?.()
  }

  function handleSelectMention(option: MentionOption) {
    if (!activeMention) return
    if (option.token === "/side") {
      const rest = `${rawText.slice(0, activeMention.start).trimEnd()} ${rawText.slice(activeMention.end).trimStart()}`.trim()
      prevTextRef.current = rest
      setRawText(rest)
      setCaret(rest.length)
      openSideChat()
      return
    }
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
    if (onSideChat && !hasAttachments && /^\/side$/i.test(trimmed)) {
      prevTextRef.current = ""
      setCaret(0)
      setRawText("")
      openSideChat()
      return
    }
    if (process.env.EXPO_OS === "ios") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    const serialized = serializeMentions(trimmed, handlesRef.current)
    // Sending a new chat's first message closes this screen before it renders the cleared text.
    leaving.current = () => {}
    handlesRef.current.clear()
    prevTextRef.current = ""
    setCaret(0)
    onSend(serialized, attachments?.take() ?? [])
    setRawText("")
  }

  function openOptions(page: OptionsPage) {
    Keyboard.dismiss()
    setOptionsPage(page)
  }

  const plusButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Chat options and attachments"
      onPress={() => openOptions("options")}
      style={({ pressed }) => [styles.hit, pressed && styles.pressed]}
    >
      <Icon icon={PlusSignIcon} size={23} />
    </Pressable>
  )
  const agentIcon = (size: number) => (
    <AgentIcon agent={model?.providerKind ?? "codex"} identity={model?.agentId ?? model?.provider} size={size} fallback="AI" />
  )
  const actionButton = (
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
          : <Icon icon={showStop ? StopIcon : ArrowUp02Icon} size={showStop ? 16 : 20} color="background" />}
      </View>
    </Pressable>
  )

  return (
    <View style={styles.wrap}>
      {activeMention && (
        <MentionMenu
          active={activeMention}
          projectId={projectId}
          chatId={chatId}
          sideChat={Boolean(onSideChat)}
          onSelect={handleSelectMention}
        />
      )}
      {error && (
        <Text accessibilityRole="alert" style={[styles.error, { color: theme.destructive }]}>
          {error}
        </Text>
      )}
      <Surface style={styles.bar}>
        {attachments && (hasAttachments || attachments.error) && (
          <AttachmentTray items={attachments.items} error={attachments.error} onRemove={attachments.remove} />
        )}
        {/* The input keeps its place in the tree in both layouts, so expanding never drops focus. */}
        <View style={styles.inputRow}>
          {!expanded && plusButton}
          <Pressable accessible={false} onPress={() => resolvedRef.current?.focus()} style={[styles.inputWrap, expanded && styles.inputWrapExpanded]}>
            <PasteInput onImages={attachments?.pasteImages}>
              <TextInput
                ref={resolvedRef}
                onChangeText={handleChangeText}
                onSelectionChange={({ nativeEvent: { selection } }) => setCaret(selection.end)}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                onLayout={({ nativeEvent }) => setInputHeight(nativeEvent.layout.height)}
                // A multiline input otherwise bounces and scrolls even when everything in it is visible. It grows with its text up to
                // maxHeight. iOS stops reporting the content size there, so the input's own height decides.
                scrollEnabled={inputHeight >= maxHeight - 1}
                placeholder={placeholder}
                placeholderTextColor={theme.muted}
                multiline
                autoFocus={autoFocus}
                accessibilityLabel={placeholder}
                selectionColor={theme.mark}
                style={[styles.input, { color: theme.foreground, maxHeight }]}
              >
                {/* Styled children replace `value`, which can only show one colour. */}
                <Text>
                  {composerSegments(rawText, handlesRef.current).map((segment, index) => segment.kind
                    ? <Text key={index} style={{ color: mentionColor(theme, segment.kind) }}>{segment.text}</Text>
                    : segment.text)}
                </Text>
              </TextInput>
            </PasteInput>
          </Pressable>
          {!expanded && remaining !== undefined && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Usage: ${remaining}% left`}
              onPress={() => openOptions("usage")}
              style={({ pressed }) => [styles.hit, styles.usage, pressed && styles.pressed]}
            >
              <UsageRing remaining={remaining} />
            </Pressable>
          )}
          {!expanded && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={model ? `Model: ${model.name}` : "Select model"}
              onPress={() => openOptions("model")}
              style={({ pressed }) => [styles.hit, pressed && styles.pressed]}
            >
              {agentIcon(20)}
            </Pressable>
          )}
          {!expanded && actionButton}
        </View>
        {expanded && (
          <View style={styles.toolbar}>
            {plusButton}
            <View style={styles.choices}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={model ? `Model: ${[model.name, effort].filter(Boolean).join(", ")}` : "Select model"}
                onPress={() => openOptions("model")}
                style={({ pressed }) => [styles.choice, styles.modelChoice, pressed && styles.pressed]}
              >
                {agentIcon(16)}
                <Text numberOfLines={1} style={[styles.choiceText, { color: theme.muted }]}>
                  {[model?.name ?? "Model", effort].filter(Boolean).join(" · ")}
                </Text>
              </Pressable>
              {controls.modeOptions.length > 0 && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Mode: ${controls.modeLabel}`}
                  onPress={() => openOptions("mode")}
                  style={({ pressed }) => [styles.choice, styles.modeChoice, pressed && styles.pressed]}
                >
                  <Text numberOfLines={1} style={[styles.choiceText, { color: theme.muted }]}>{controls.modeLabel}</Text>
                </Pressable>
              )}
              {computer && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Computer: ${computer.name}`}
                  accessibilityState={{ disabled: controls.computerLocked }}
                  disabled={controls.computerLocked}
                  onPress={() => openOptions("computer")}
                  style={({ pressed }) => [styles.choice, pressed && styles.pressed]}
                >
                  <Icon icon={computerIcon(computer)} size={18} color={computer.available ? "muted" : "attention"} />
                </Pressable>
              )}
            </View>
            {actionButton}
          </View>
        )}
      </Surface>
      <ChatOptionsSheet
        page={optionsPage}
        onClose={() => setOptionsPage(undefined)}
        controls={controls}
        attachments={attachments}
        onMention={projectId ? handleInsertMention : undefined}
        onOpenChanges={onOpenChanges}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  error: { fontSize: 13, lineHeight: 18, paddingHorizontal: 14 },
  bar: { borderRadius: 28, borderCurve: "continuous", padding: 6, overflow: "hidden" },
  inputRow: { flexDirection: "row", alignItems: "flex-end" },
  hit: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  usage: { width: 36 },
  inputWrap: { flex: 1, minHeight: 44, justifyContent: "center", paddingVertical: 8, paddingHorizontal: 4 },
  inputWrapExpanded: { paddingHorizontal: 14 },
  input: { fontSize: 17, paddingTop: 0, paddingBottom: 0, textAlignVertical: "center" },
  toolbar: { flexDirection: "row", alignItems: "center" },
  choices: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center" },
  choice: { flexDirection: "row", alignItems: "center", gap: 6, height: 44, paddingHorizontal: 8 },
  modelChoice: { flexShrink: 1, minWidth: 0 },
  modeChoice: { maxWidth: 110 },
  choiceText: { flexShrink: 1, fontSize: 14, lineHeight: 20, fontWeight: "500" },
  actionHit: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  actionCircle: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  spinner: { transform: [{ scale: 0.78 }] },
  pressed: { opacity: 0.6 },
})
