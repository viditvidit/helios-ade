import { ArrowTurnBackwardIcon, Delete02Icon, Folder01Icon, PinIcon, PinOffIcon, Tick02Icon } from "@hugeicons/core-free-icons"
import type { IconSvgElement } from "@hugeicons/react-native"
import * as Haptics from "expo-haptics"
import { useRouter } from "expo-router"
import { memo, useRef, useState } from "react"
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native"
import Swipeable, { type SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable"
import { hub, type Computer, type InboxChat } from "@/hub"
import { errorMessage } from "@/pairing/pair-link"
import { HeliosMark } from "@/ui/helios-mark"
import { Icon } from "@/ui/icon"
import { useTheme, type Theme } from "@/ui/theme"
import { computerIcon } from "./computer-tabs"
import { confirmDelete } from "./confirm-delete"
import { age } from "./groups"

// Opening one row's actions closes the previous row's.
let openRow: SwipeableMethods | null = null
export function closeOpenRow() {
  openRow?.close()
  openRow = null
}

type ChatRowProps = {
  chat: InboxChat
  computer?: Computer
  showFolder?: boolean
  last?: boolean
  live?: boolean
}

export const ChatRow = memo(function ChatRow({ chat, computer, showFolder = true, last, live = true }: ChatRowProps) {
  const theme = useTheme()
  const router = useRouter()
  const swipe = useRef<SwipeableMethods>(null)
  // Key transient state by chat.id so FlashList cell recycling never leaks state across rows.
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [errorState, setErrorState] = useState<{ chatId: string; message: string } | null>(null)
  const deletingRef = useRef(false)

  const deleting = deletingId === chat.id
  const deleteError = errorState?.chatId === chat.id ? errorState.message : undefined
  const working = chat.status === "working"
  const completed = chat.status === "completed"
  const canDelete = live && !deleting

  const act = (run: () => void) => () => {
    swipe.current?.close()
    if (process.env.EXPO_OS === "ios") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    run()
  }
  const pin = act(() => hub.setPinned(chat.id, !chat.pinned))
  const complete = act(() => hub.setCompleted(chat.id, !completed))
  const remove = act(() => {
    if (!canDelete || deletingRef.current) return
    confirmDelete(chat, () => {
      if (deletingRef.current) return
      deletingRef.current = true
      setDeletingId(chat.id)
      setErrorState(null)
      void hub.deleteChat(chat.id).catch(err => {
        setErrorState({ chatId: chat.id, message: errorMessage(err, "Couldn’t delete chat.") })
      }).finally(() => {
        deletingRef.current = false
        setDeletingId(current => current === chat.id ? null : current)
      })
    })
  })
  const pinLabel = chat.pinned ? "Unpin" : "Pin"
  const completeLabel = completed ? "Reopen" : "Complete"

  return (
    <Swipeable ref={swipe} friction={1.6} overshootLeft={false} overshootRight={false} enabled={!deleting}
      onSwipeableWillOpen={() => {
        if (openRow !== swipe.current) closeOpenRow()
        openRow = swipe.current
      }}
      onSwipeableClose={() => { if (openRow === swipe.current) openRow = null }}
      renderLeftActions={() => <SwipeAction label={pinLabel} icon={chat.pinned ? PinOffIcon : PinIcon} color="foreground" onPress={pin} />}
      renderRightActions={() => (
        <View style={{ flexDirection: "row" }}>
          {!working && <SwipeAction label={completeLabel} icon={completed ? ArrowTurnBackwardIcon : Tick02Icon} color="success" onPress={complete} />}
          <SwipeAction label="Delete" icon={Delete02Icon} color="destructive" disabled={!canDelete} onPress={remove} />
        </View>
      )}>
      <Pressable
        disabled={deleting}
        onPress={() => {
          closeOpenRow()
          if (deleteError) setErrorState(null)
          router.push(`/chat/${chat.id}`)
        }}
        accessibilityRole="button"
        accessibilityState={{ disabled: deleting, busy: deleting }}
        accessibilityLabel={[chat.title, chat.action ?? (working ? "Working" : undefined), computer?.name, chat.folder].filter(Boolean).join(", ")}
        accessibilityActions={[
          { name: "pin", label: pinLabel },
          ...(working ? [] : [{ name: "complete", label: completeLabel }]),
          ...(canDelete ? [{ name: "delete", label: "Delete" }] : []),
        ]}
        onAccessibilityAction={({ nativeEvent }) => ({ pin, complete, delete: remove } as Record<string, () => void>)[nativeEvent.actionName]?.()}
        style={({ pressed }) => ({
          paddingHorizontal: 20,
          backgroundColor: pressed ? theme.card : theme.background,
          opacity: deleting ? 0.55 : 1,
        })}>
        <View style={{ gap: 5, paddingVertical: 13 }}>
          {/* One pixel inside the row. At its edge, the next row covers the line when heights round. */}
          {!last && <View style={{ position: "absolute", left: 0, right: 0, bottom: StyleSheet.hairlineWidth, height: StyleSheet.hairlineWidth, backgroundColor: theme.border }} />}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Text numberOfLines={1} style={{ flex: 1, fontSize: 17, color: completed ? theme.muted : theme.foreground }}>{chat.title}</Text>
            {deleting ? <ActivityIndicator size="small" color={theme.muted} />
              : working ? <HeliosMark size={16} />
              : <Text style={{ fontSize: 14, color: chat.action ? theme.attention : theme.muted, fontVariant: ["tabular-nums"] }}>
                  {chat.action ? "Needs you" : age(chat.updatedAt)}
                </Text>}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Icon icon={computerIcon(computer)} size={15} color="muted" />
            <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 14, color: theme.muted }}>{computer?.name ?? "Unknown computer"}</Text>
            {showFolder && Boolean(chat.folder) && <>
              <View style={{ width: 4 }} />
              <Icon icon={Folder01Icon} size={15} color="muted" />
              <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 14, color: theme.muted }}>{chat.folder}</Text>
            </>}
          </View>
          {deleteError && (
            <Text accessibilityRole="alert" style={{ fontSize: 13, lineHeight: 18, color: theme.destructive, paddingTop: 2 }}>
              {deleteError}
            </Text>
          )}
        </View>
      </Pressable>
    </Swipeable>
  )
})

function SwipeAction({ label, icon, color, disabled, onPress }: {
  label: string
  icon: IconSvgElement
  color: keyof Theme
  disabled?: boolean
  onPress: () => void
}) {
  const theme = useTheme()
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      accessibilityHint={disabled ? "Requires a live connection" : undefined}
      style={({ pressed }) => ({
        width: 82,
        alignItems: "center",
        justifyContent: "center",
        gap: 5,
        backgroundColor: theme.secondary,
        opacity: disabled ? 0.35 : pressed ? 0.6 : 1,
      })}>
      <Icon icon={icon} size={20} color={color} />
      <Text style={{ fontSize: 12, color: theme[color] }}>{label}</Text>
    </Pressable>
  )
}
