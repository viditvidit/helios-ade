import { Copy01Icon, Edit03Icon, ReloadIcon, Share08Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import type { IconSvgElement } from "@hugeicons/react-native"
import { requireOptionalNativeModule } from "expo"
import * as Haptics from "expo-haptics"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { AccessibilityInfo, ActivityIndicator, Pressable, Share, StyleSheet, Text, TextInput, View } from "react-native"
import { hub, type ChatTurn } from "@/hub"
import { Icon } from "@/ui/icon"
import { useTheme } from "@/ui/theme"

// Development builds made before the clipboard module was added can still share.
const clipboard = requireOptionalNativeModule("ExpoClipboard")
  ? (require("expo-clipboard") as typeof import("expo-clipboard"))
  : undefined

function Action({ label, icon, onPress, success }: { label: string; icon: IconSvgElement; onPress: () => void; success?: boolean }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => [styles.icon, pressed && { backgroundColor: theme.secondary }]}>
      <Icon icon={icon} size={16} color={success ? "success" : "muted"} />
    </Pressable>
  )
}

export function CopyMessage({ text, reply = false }: { text: string; reply?: boolean }) {
  const theme = useTheme()
  const [feedback, setFeedback] = useState("")
  useEffect(() => {
    if (!feedback) return
    AccessibilityInfo.announceForAccessibility(feedback)
    const timer = setTimeout(() => setFeedback(""), 1800)
    return () => clearTimeout(timer)
  }, [feedback])

  const copy = async (share = false) => {
    try {
      if (share || !clipboard) return await Share.share({ message: text })
      if (!await clipboard.setStringAsync(text)) throw new Error()
      setFeedback("Copied")
      if (process.env.EXPO_OS === "ios") void Haptics.selectionAsync().catch(() => {})
    } catch {
      setFeedback(share || !clipboard ? "Couldn’t share" : "Couldn’t copy")
    }
  }

  if (!text.trim()) return null
  const copied = feedback === "Copied"
  return (
    <View style={styles.row}>
      {!!feedback && !copied && <Text style={{ color: theme.destructive }}>{feedback}</Text>}
      <Action label={`${clipboard ? "Copy" : "Share"} ${reply ? "reply" : "message"}`} success={copied}
        icon={copied ? Tick02Icon : clipboard ? Copy01Icon : Share08Icon} onPress={() => void copy()} />
      {reply && clipboard && <Action label="Share reply" icon={Share08Icon} onPress={() => void copy(true)} />}
    </View>
  )
}

/** A separate draft keeps the composer untouched when resending an earlier prompt. */
export function SentPrompt({ chatId, turn, canReplace, children }: {
  chatId: string; turn: ChatTurn; canReplace: boolean; children: ReactNode
}) {
  const theme = useTheme()
  const [action, setAction] = useState<"edit" | "retry">()
  const [draft, setDraft] = useState(turn.prompt)
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const pending = useRef(false)
  const editing = action === "edit"
  const allowed = canReplace && turn.userPrompt
  const disabled = !allowed || saving || (editing && ((!draft.trim() && !turn.attachments?.length) || draft === turn.prompt))

  const submit = async () => {
    if (disabled || pending.current) return
    pending.current = true
    setSaving(true)
    setError("")
    try {
      await hub.replaceMessage(chatId, turn.id, editing ? draft : undefined)
      setAction(undefined)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn’t resend this message.")
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  if (!action) return (
    <View>
      {children}
      <View style={[styles.row, { alignSelf: "flex-end" }]}>
        <CopyMessage text={turn.prompt} />
        {allowed && <>
          <Action label="Edit message" icon={Edit03Icon} onPress={() => { setDraft(turn.prompt); setAction("edit") }} />
          <Action label="Retry message" icon={ReloadIcon} onPress={() => setAction("retry")} />
        </>}
      </View>
    </View>
  )

  return (
    <View style={{ gap: 8 }}>
      {editing ? (
        <TextInput autoFocus multiline editable={!saving} value={draft} onChangeText={setDraft} accessibilityLabel="Edit message"
          style={[styles.editor, { color: theme.foreground, backgroundColor: theme.secondary }]} />
      ) : children}
      <Text style={[styles.note, { color: theme.muted }]}>
        This replaces the reply and any later messages. Files stay as they are.
        {turn.attachments?.length ? " Attachments will be sent again." : ""}
      </Text>
      {!!error && <Text accessibilityRole="alert" style={[styles.note, { color: theme.destructive }]}>{error}</Text>}
      {!allowed && !saving && <Text style={[styles.note, { color: theme.attention }]}>Resending requires a live, idle chat.</Text>}
      <View style={[styles.row, { justifyContent: "flex-end", gap: 8 }]}>
        <Pressable accessibilityRole="button" disabled={saving} onPress={() => { setAction(undefined); setError("") }}
          style={({ pressed }) => [styles.button, { opacity: pressed || saving ? 0.5 : 1 }]}>
          <Text style={{ color: theme.foreground }}>Cancel</Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{ disabled, busy: saving }} onPress={() => void submit()}
          style={({ pressed }) => [styles.button, { backgroundColor: theme.foreground, opacity: disabled || pressed ? 0.5 : 1 }]}>
          {saving ? <ActivityIndicator color={theme.background} /> :
            <Text style={{ color: theme.background, fontWeight: "600" }}>{editing ? "Save and resend" : "Retry"}</Text>}
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  icon: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  editor: { minHeight: 84, maxHeight: 220, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, fontSize: 16, lineHeight: 22, textAlignVertical: "top" },
  note: { fontSize: 14, lineHeight: 20 },
  button: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, justifyContent: "center" },
})
