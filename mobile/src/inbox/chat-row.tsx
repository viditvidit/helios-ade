import {
  Activity01Icon,
  ArrowTurnBackwardIcon,
  Delete02Icon,
  GitPullRequestIcon,
  HelpCircleIcon,
  PinIcon,
  PinOffIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons"
import type { IconSvgElement } from "@hugeicons/react-native"
import { modelNameWithoutReasoning } from "@helios/shared/recordedModel"
import { activeSidebarLayout, defaultSidebarLayout, sidebarRows, type SidebarElement } from "@helios/shared/sidebarLayout"
import * as Haptics from "expo-haptics"
import { useRouter } from "expo-router"
import { Fragment, memo, type ReactNode, useMemo, useRef, useState } from "react"
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native"
import Swipeable, { type SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable"
import { formatModelName, resolveModel } from "@/chat/model-names"
import { formatPlainTitle } from "@/chat/prompt-text"
import { hub, useInbox, type Computer, type InboxChat } from "@/hub"
import { errorMessage } from "@/pairing/pair-link"
import { AgentIcon } from "@/ui/agent-icon"
import { Icon, type ThemeColor } from "@/ui/icon"
import { useTheme } from "@/ui/theme"
import { ChatDetailsSheet } from "./chat-details-sheet"
import { computerIcon } from "./computer-tabs"
import { confirmDelete } from "./confirm-delete"
import { age } from "./groups"
import { useCompactRows } from "./use-grouping"

// Opening one row's actions closes the previous row's.
let openRow: SwipeableMethods | null = null
export function closeOpenRow() {
  openRow?.close()
  openRow = null
}

type ChatRowProps = {
  chat: InboxChat
  computer?: Computer
  groupedByStatus?: boolean
  showProject?: boolean
  live?: boolean
  /** The chat shown beside the list. */
  selected?: boolean
  onOpen?: (chatId: string) => void
}

export const ChatRow = memo(function ChatRow({ chat, computer, groupedByStatus, showProject = true, live = true, selected, onOpen }: ChatRowProps) {
  const theme = useTheme()
  const router = useRouter()
  const compact = useCompactRows()
  const { models, projects, computers, chats, sidebarLayout } = useInbox()
  const swipe = useRef<SwipeableMethods>(null)
  // Key transient state by chat.id so FlashList cell recycling never leaks state across rows.
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [errorState, setErrorState] = useState<{ chatId: string; message: string } | null>(null)
  const [detailsId, setDetailsId] = useState<string | null>(null)
  const deletingRef = useRef(false)

  const deleting = deletingId === chat.id
  const deleteError = errorState?.chatId === chat.id ? errorState.message : undefined
  const detailsOpen = detailsId === chat.id
  const working = chat.status === "working"
  const completed = chat.status === "completed"
  const attention = chat.status === "attention"
  const canDelete = live && !deleting

  const layout = useMemo(
    () => activeSidebarLayout(sidebarLayout ?? defaultSidebarLayout),
    [sidebarLayout],
  )
  const project = useMemo(() => projects.find(item => item.id === chat.projectId), [chat.projectId, projects])
  const chatModel = useMemo(
    () => resolveModel(models, chat.modelId),
    [chat.modelId, models],
  )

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

  const isRemote = chat.computerId !== "local"
  const showDevice = layout.device === "always" || isRemote
  const provider = chat.providerKind ?? chatModel?.providerKind ?? (chat.modelId ? "codex" : undefined)
  const rawModel = formatModelName(chat.modelId, chatModel)
  const modelText = modelNameWithoutReasoning(rawModel)
  const preview = attention ? (chat.action ?? chat.preview) : chat.preview
  const hasPr = Boolean(chat.pullRequests?.length)

  const elementNode = (element: SidebarElement): ReactNode => {
    switch (element) {
      case "title":
        return (
          <Text numberOfLines={1} style={[styles.title, { color: completed ? theme.muted : theme.foreground }]}>
            {formatPlainTitle(chat.title, computers, chats, models)}
          </Text>
        )
      case "project":
        if (!(showProject || chat.pinned) || !project?.name) return null
        return <Text numberOfLines={1} style={[styles.metaText, { color: theme.muted }]}>{project.name}</Text>
      case "preview":
        if (!preview) return null
        return (
          <Text numberOfLines={1} style={[styles.metaText, styles.flexShrink1, { color: attention ? theme.attention : theme.muted }]}>
            {preview}
          </Text>
        )
      case "agentIcon":
        if (!provider) return null
        return <AgentIcon agent={provider} identity={chat.agentId ?? chatModel?.agentId ?? chatModel?.provider} size={14} />
      case "model":
        if (!modelText) return null
        return <Text numberOfLines={1} style={[styles.metaText, { color: theme.muted }]}>{modelText}</Text>
      case "device":
        if (!showDevice || !computer) return null
        return (
          <View style={styles.inlinePair}>
            <Icon icon={computerIcon(computer)} size={13.5} color="muted" />
            {layout.deviceLabel === "name" && (
              <Text numberOfLines={1} style={[styles.metaText, { color: theme.muted }]}>{computer.name}</Text>
            )}
          </View>
        )
      case "branch":
        if (!chat.branch) return null
        return <Text numberOfLines={1} ellipsizeMode="middle" style={[styles.metaText, { color: theme.muted }]}>{chat.branch}</Text>
      case "prStatus":
        if (!hasPr) return null
        return <Icon icon={GitPullRequestIcon} size={14} color="success" />
      case "diffCounts":
        return null
      case "timestamp":
        if (deleting) return <ActivityIndicator size="small" color={theme.muted} />
        if (attention && !groupedByStatus) return <Icon icon={HelpCircleIcon} size={16} color="attention" />
        if (working && !groupedByStatus) return <Icon icon={Activity01Icon} size={16} color="muted" />
        return <Text style={[styles.timeText, { color: theme.muted }]}>{age(chat.updatedAt)}</Text>
    }
  }

  const rows = compact ? [[{ element: "title", node: elementNode("title") }]] : sidebarRows
    .map(slot => layout[slot].map(element => ({ element, node: elementNode(element) })).filter(item => item.node !== null))
    .filter(items => items.length > 0)

  const trailingItems = layout.trailing
    .map(element => ({ element, node: elementNode(element) }))
    .filter(item => item.node !== null)

  return (
    <>
      <Swipeable
        ref={swipe}
        friction={1.6}
        overshootLeft={false}
        overshootRight={false}
        enabled={!deleting}
        onSwipeableWillOpen={() => {
          if (openRow !== swipe.current) closeOpenRow()
          openRow = swipe.current
        }}
        onSwipeableClose={() => { if (openRow === swipe.current) openRow = null }}
        renderLeftActions={() => (
          <View style={styles.swipeTrayLeft}>
            <CircularSwipeAction
              label={pinLabel}
              icon={chat.pinned ? PinOffIcon : PinIcon}
              iconColor="foreground"
              bg={theme.secondary}
              onPress={pin}
            />
          </View>
        )}
        renderRightActions={() => (
          <View style={styles.swipeTrayRight}>
            {!working && (
              <CircularSwipeAction
                label={completeLabel}
                icon={completed ? ArrowTurnBackwardIcon : Tick02Icon}
                iconColor="success"
                bg={theme.successBackground}
                onPress={complete}
              />
            )}
            <CircularSwipeAction
              label="Delete"
              icon={Delete02Icon}
              iconColor="destructive"
              bg={theme.destructiveBackground}
              disabled={!canDelete}
              onPress={remove}
            />
          </View>
        )}
      >
        <Pressable
          disabled={deleting}
          onPress={() => {
            closeOpenRow()
            if (deleteError) setErrorState(null)
            if (onOpen) onOpen(chat.id)
            else router.push(`/chat/${chat.id}`)
          }}
          onLongPress={() => {
            closeOpenRow()
            if (process.env.EXPO_OS === "ios") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {})
            setDetailsId(chat.id)
          }}
          delayLongPress={320}
          accessibilityRole="button"
          accessibilityState={{ disabled: deleting, busy: deleting, selected }}
          accessibilityLabel={[chat.title, chat.action ?? (working ? "Working" : undefined), computer?.name, project?.name].filter(Boolean).join(", ")}
          accessibilityActions={[
            { name: "pin", label: pinLabel },
            ...(working ? [] : [{ name: "complete", label: completeLabel }]),
            ...(canDelete ? [{ name: "delete", label: "Delete" }] : []),
          ]}
          onAccessibilityAction={({ nativeEvent }) => ({ pin, complete, delete: remove } as Record<string, () => void>)[nativeEvent.actionName]?.()}
          style={({ pressed }) => [
            styles.rowButton,
            { backgroundColor: selected ? theme.secondary : pressed ? theme.card : theme.background, opacity: deleting ? 0.55 : 1 },
          ]}
        >
          <View style={[styles.rowInner, compact && { minHeight: 44, paddingVertical: 6 }]}>
            <View style={styles.rowLeft}>
              {rows.map((items, rowIndex) => (
                <View key={rowIndex} style={styles.line}>
                  {items.map((item, itemIndex) => (
                    <Fragment key={item.element}>
                      {item.node}
                      {item.element === "project" && itemIndex < items.length - 1 && (
                        <Text style={[styles.dot, { color: theme.muted }]}>·</Text>
                      )}
                    </Fragment>
                  ))}
                </View>
              ))}
              {deleteError && (
                <Text accessibilityRole="alert" style={[styles.deleteError, { color: theme.destructive }]}>
                  {deleteError}
                </Text>
              )}
            </View>
            {trailingItems.length > 0 && (
              <View style={styles.trailing}>
                {trailingItems.map(item => <Fragment key={item.element}>{item.node}</Fragment>)}
              </View>
            )}
          </View>
        </Pressable>
      </Swipeable>

      <ChatDetailsSheet
        visible={detailsOpen}
        onClose={() => setDetailsId(null)}
        chat={chat}
        computer={computer}
        project={project}
        model={chatModel}
      />
    </>
  )
})

function CircularSwipeAction({ label, icon, iconColor, bg, disabled, onPress }: {
  label: string
  icon: IconSvgElement
  iconColor: ThemeColor
  bg: string
  disabled?: boolean
  onPress: () => void
}) {
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      accessibilityHint={disabled ? "Requires a live connection" : undefined}
      style={({ pressed }) => [
        styles.circleAction,
        { backgroundColor: bg, opacity: disabled ? 0.35 : pressed ? 0.7 : 1 },
      ]}
    >
      <Icon icon={icon} size={20} color={iconColor} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  rowButton: { paddingHorizontal: 20 },
  rowInner: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  rowLeft: { flex: 1, minWidth: 0, gap: 4 },
  line: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 19 },
  title: { fontSize: 16.5, lineHeight: 21, fontWeight: "500", flexShrink: 1 },
  metaText: { fontSize: 13.5, lineHeight: 18, flexShrink: 1 },
  flexShrink1: { flexShrink: 1 },
  inlinePair: { flexDirection: "row", alignItems: "center", gap: 5, flexShrink: 1 },
  dot: { fontSize: 13.5, lineHeight: 18 },
  trailing: { alignItems: "flex-end", justifyContent: "center", gap: 4, flexShrink: 0 },
  timeText: { fontSize: 13.5, lineHeight: 18, fontVariant: ["tabular-nums"] },
  deleteError: { fontSize: 13, lineHeight: 18, paddingTop: 2 },
  swipeTrayLeft: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 18,
    paddingRight: 8,
  },
  swipeTrayRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingLeft: 8,
    paddingRight: 18,
  },
  circleAction: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
})
