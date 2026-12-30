import { ArrowUp02Icon, StopIcon } from "@hugeicons/core-free-icons"
import * as Haptics from "expo-haptics"
import { type ComponentRef, type RefObject, useState } from "react"
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native"
import { Icon } from "@/ui/icon"
import { Surface } from "@/ui/surface"
import { useTheme } from "@/ui/theme"

export type ComposerInputRef = ComponentRef<typeof TextInput>

export type ComposerProps = {
  placeholder: string
  onSend: (prompt: string) => void
  autoFocus?: boolean
  disabled?: boolean
  value?: string
  onChangeText?: (text: string) => void
  inputRef?: RefObject<ComposerInputRef | null>
  /** Set while the chat is working. An empty composer then shows Stop. */
  onStop?: () => void
  stopDisabled?: boolean
  stopping?: boolean
  /** Error shown directly above the composer. */
  error?: string
}

const lineHeight = 22
const maxLines = 6

export function Composer({
  placeholder,
  onSend,
  autoFocus,
  disabled,
  value,
  onChangeText,
  inputRef,
  onStop,
  stopDisabled,
  stopping,
  error,
}: ComposerProps) {
  const theme = useTheme()
  const { fontScale } = useWindowDimensions()
  const [localText, setLocalText] = useState("")
  const text = value ?? localText
  const setText = onChangeText ?? setLocalText

  const trimmed = text.trim()
  const hasText = trimmed.length > 0
  const showStop = Boolean(onStop) && !hasText
  const actionDisabled = showStop ? Boolean(stopDisabled || stopping) : Boolean(disabled || !hasText)
  const maxHeight = Math.round(lineHeight * maxLines * fontScale + 18)

  function handleAction() {
    if (actionDisabled) return
    if (showStop) {
      if (process.env.EXPO_OS === "ios") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
      onStop?.()
      return
    }
    if (!hasText) return
    if (process.env.EXPO_OS === "ios") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    onSend(trimmed)
    setText("")
  }

  return (
    <View style={styles.wrap}>
      {error && (
        <Text accessibilityRole="alert" style={[styles.error, { color: theme.destructive }]}>
          {error}
        </Text>
      )}
      <Surface style={styles.bar}>
        <TextInput
          ref={inputRef}
          value={text}
          onChangeText={setText}
          placeholder={placeholder}
          placeholderTextColor={theme.muted}
          multiline
          autoFocus={autoFocus}
          accessibilityLabel={placeholder}
          selectionColor={theme.mark}
          style={[styles.input, { color: theme.foreground, maxHeight }]}
        />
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
    gap: 4,
  },
  input: {
    flex: 1,
    fontSize: 16,
    lineHeight,
    minHeight: 36,
    paddingTop: Platform.OS === "ios" ? 10 : 8,
    paddingBottom: Platform.OS === "ios" ? 10 : 8,
    textAlignVertical: "center",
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
