import { ArrowTurnBackwardIcon, Delete02Icon, Folder01Icon, PinIcon, PinOffIcon, Tick02Icon } from "@hugeicons/core-free-icons"
import type { IconSvgElement } from "@hugeicons/react-native"
import * as Haptics from "expo-haptics"
import { useRouter } from "expo-router"
import { useRef } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import Swipeable, { type SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable"
import { hub, type Computer, type InboxChat } from "@/hub"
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

export function ChatRow({ chat, computer, showFolder = true, last }: { chat: InboxChat; computer?: Computer; showFolder?: boolean; last?: boolean }) {
  const theme = useTheme()
  const router = useRouter()
  const swipe = useRef<SwipeableMethods>(null)
  const working = chat.status === "working"
  const completed = chat.status === "completed"

  const act = (run: () => void) => () => {
    swipe.current?.close()
    if (process.env.EXPO_OS === "ios") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    run()
  }
  const pin = act(() => hub.setPinned(chat.id, !chat.pinned))
  const complete = act(() => hub.setCompleted(chat.id, !completed))
  const remove = act(() => confirmDelete(chat, () => hub.deleteChat(chat.id)))
  const pinLabel = chat.pinned ? "Unpin" : "Pin"
  const completeLabel = completed ? "Reopen" : "Complete"

  return (
    <Swipeable ref={swipe} friction={1.6} overshootLeft={false} overshootRight={false}
      onSwipeableWillOpen={() => {
        if (openRow !== swipe.current) closeOpenRow()
        openRow = swipe.current
      }}
      onSwipeableClose={() => { if (openRow === swipe.current) openRow = null }}
      renderLeftActions={() => <SwipeAction label={pinLabel} icon={chat.pinned ? PinOffIcon : PinIcon} color="foreground" onPress={pin} />}
      renderRightActions={() => (
        <View style={{ flexDirection: "row" }}>
          {!working && <SwipeAction label={completeLabel} icon={completed ? ArrowTurnBackwardIcon : Tick02Icon} color="success" onPress={complete} />}
          <SwipeAction label="Delete" icon={Delete02Icon} color="destructive" onPress={remove} />
        </View>
      )}>
      <Pressable onPress={() => { closeOpenRow(); router.push(`/chat/${chat.id}`) }} accessibilityRole="button"
        accessibilityLabel={[chat.title, chat.action ?? (working ? "Working" : undefined), computer?.name, chat.folder].filter(Boolean).join(", ")}
        accessibilityActions={[{ name: "pin", label: pinLabel }, ...(working ? [] : [{ name: "complete", label: completeLabel }]), { name: "delete", label: "Delete" }]}
        onAccessibilityAction={({ nativeEvent }) => ({ pin, complete, delete: remove } as Record<string, () => void>)[nativeEvent.actionName]?.()}
        style={({ pressed }) => ({ paddingHorizontal: 20, backgroundColor: pressed ? theme.card : theme.background })}>
        <View style={{ gap: 5, paddingVertical: 13, borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth, borderColor: theme.border }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Text numberOfLines={1} style={{ flex: 1, fontSize: 17, color: completed ? theme.muted : theme.foreground }}>{chat.title}</Text>
            {working ? <HeliosMark size={16} />
              : <Text style={{ fontSize: 14, color: chat.action ? theme.attention : theme.muted, fontVariant: ["tabular-nums"] }}>
                  {chat.action ? "Needs you" : age(chat.updatedAt)}
                </Text>}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Icon icon={computerIcon(computer)} size={15} color="muted" />
            <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 14, color: theme.muted }}>{computer?.name ?? "Unknown computer"}</Text>
            {showFolder && <>
              <View style={{ width: 4 }} />
              <Icon icon={Folder01Icon} size={15} color="muted" />
              <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 14, color: theme.muted }}>{chat.folder}</Text>
            </>}
          </View>
        </View>
      </Pressable>
    </Swipeable>
  )
}

function SwipeAction({ label, icon, color, onPress }: { label: string; icon: IconSvgElement; color: keyof Theme; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => ({ width: 82, alignItems: "center", justifyContent: "center", gap: 5, backgroundColor: theme.secondary, opacity: pressed ? 0.6 : 1 })}>
      <Icon icon={icon} size={20} color={color} />
      <Text style={{ fontSize: 12, color: theme[color] }}>{label}</Text>
    </Pressable>
  )
}
