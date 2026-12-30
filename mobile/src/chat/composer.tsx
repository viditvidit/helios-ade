import { ArrowUp02Icon, StopIcon } from "@hugeicons/core-free-icons"
import * as Haptics from "expo-haptics"
import { useState } from "react"
import { Platform, Pressable, StyleSheet, TextInput, useWindowDimensions, View } from "react-native"
import { Icon } from "@/ui/icon"
import { Surface } from "@/ui/surface"
import { useTheme } from "@/ui/theme"

export type ComposerProps = {
  placeholder: string
  onSend: (prompt: string) => void
  autoFocus?: boolean
  /** Set while the chat is working. An empty composer then shows Stop. */
  onStop?: () => void
}

const lineHeight = 22
const maxLines = 6

export function Composer({ placeholder, onSend, autoFocus, onStop }: ComposerProps) {
  const theme = useTheme()
  const { fontScale } = useWindowDimensions()
  const [text, setText] = useState("")

  const trimmed = text.trim()
  const hasText = trimmed.length > 0
  const showStop = Boolean(onStop) && !hasText
  const maxHeight = Math.round(lineHeight * maxLines * fontScale + 18)

  function handleAction() {
    if (showStop) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
      onStop?.()
      return
    }
    if (!hasText) return
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    onSend(trimmed)
    setText("")
  }

  return (
    <Surface style={styles.bar}>
      <TextInput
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
        accessibilityLabel={showStop ? "Stop response" : "Send message"}
        accessibilityState={{ disabled: !showStop && !hasText }}
        disabled={!showStop && !hasText}
        onPress={handleAction}
        style={({ pressed }) => [styles.actionHit, pressed && styles.pressed]}
      >
        <View style={[styles.actionCircle, { backgroundColor: theme.foreground, opacity: showStop || hasText ? 1 : 0.22 }]}>
          <Icon icon={showStop ? StopIcon : ArrowUp02Icon} size={showStop ? 14 : 18} color="background" />
        </View>
      </Pressable>
    </Surface>
  )
}

const styles = StyleSheet.create({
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
  pressed: { opacity: 0.7 },
})
