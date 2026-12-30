import { AlertCircleIcon, CancelCircleIcon, File01Icon } from "@hugeicons/core-free-icons"
import type { TurnFileChange } from "@helios/shared/runner"
import { participantDisplayLabel, type Approval, type ApprovalAnswer } from "@helios/shared/runtime"
import { FlashList, type FlashListRef, type ListRenderItemInfo } from "@shopify/flash-list"
import { useHeaderHeight } from "expo-router/react-navigation"
import { memo, useCallback, useEffect, useMemo, useRef } from "react"
import {
  ActivityIndicator,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import type { ChatDetail, ChatTurn, OutboxMessage, QueuedMessage } from "@/hub"
import { Icon } from "@/ui/icon"
import { useTheme } from "@/ui/theme"
import { useReducedMotion } from "@/ui/use-reduced-motion"
import { ApprovalCard } from "./approval-card"
import { Markdown } from "./markdown"
import { formatDuration, splitTurnParts, TurnWork, useElapsedMs } from "./turn-work"

export type TranscriptProps = {
  detail: ChatDetail
  live: boolean
  onAnswer: (answer: ApprovalAnswer) => Promise<void>
  onLoadEarlier: () => void
  onRetryOutbox: (messageId: string) => void
  onEditOutbox: (messageId: string) => void
}

type TranscriptItem =
  | { kind: "turn"; id: string; turn: ChatTurn; waitingForApproval: boolean }
  | { kind: "approval"; id: string; approval: Approval }
  | { kind: "queued"; id: string; message: QueuedMessage }
  | { kind: "outbox"; id: string; message: OutboxMessage }

const bottomFollowThreshold = 48

function fileParts(path: string) {
  const segments = path.split(/[/\\]/).filter(Boolean)
  const name = segments.at(-1) ?? path
  const dir = segments.length > 1 ? segments.slice(0, -1).join("/") : ""
  return { name, dir }
}

const ChangedFilesCard = memo(function ChangedFilesCard({ files }: { files: TurnFileChange[] }) {
  const theme = useTheme()
  const duplicateNames = useMemo(() => {
    const counts = new Map<string, number>()
    for (const file of files) {
      const { name } = fileParts(file.path)
      counts.set(name, (counts.get(name) ?? 0) + 1)
    }
    return new Set(Array.from(counts).filter(([, count]) => count > 1).map(([name]) => name))
  }, [files])

  const heading = files.length === 1 ? "1 file changed" : `${files.length} files changed`

  return (
    <View
      accessible={false}
      accessibilityLabel={heading}
      style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}
    >
      <Text style={[styles.cardCaption, { color: theme.muted }]}>{heading}</Text>
      <View style={styles.fileList}>
        {files.map((file, index) => {
          const { name, dir } = fileParts(file.path)
          const showDir = Boolean(dir && duplicateNames.has(name))
          const added = file.additions !== undefined && file.additions > 0
          const removed = file.deletions !== undefined && file.deletions > 0
          const label = [
            file.path,
            added ? `${file.additions} added` : undefined,
            removed ? `${file.deletions} removed` : undefined,
          ].filter(Boolean).join(", ")

          return (
            <View key={`${file.path}-${index}`} accessible accessibilityLabel={label} style={styles.fileRow}>
              <Icon icon={File01Icon} size={15} color="muted" />
              <View style={styles.fileNameWrap}>
                <Text numberOfLines={1} style={[styles.fileName, { color: theme.foreground }]}>{name}</Text>
                {showDir && <Text numberOfLines={1} style={[styles.fileDir, { color: theme.muted }]}>{dir}</Text>}
              </View>
              {(added || removed) && (
                <View style={styles.diffCounts}>
                  {added && <Text style={[styles.diffText, { color: theme.additions }]}>+{file.additions}</Text>}
                  {removed && <Text style={[styles.diffText, { color: theme.deletions }]}>-{file.deletions}</Text>}
                </View>
              )}
            </View>
          )
        })}
      </View>
    </View>
  )
})

function TurnStatus({ state, error }: { state: ChatTurn["state"]; error?: string }) {
  const theme = useTheme()
  if (state === "failed") {
    const label = error?.trim() || "Response failed"
    return (
      <View accessible accessibilityLabel={label} style={styles.statusRow}>
        <Icon icon={AlertCircleIcon} size={16} color="destructive" />
        <Text style={[styles.statusText, styles.statusStrong, { color: theme.destructive }]}>{label}</Text>
      </View>
    )
  }
  if (state === "interrupted") {
    return (
      <View accessible accessibilityLabel="Stopped" style={styles.statusRow}>
        <Icon icon={CancelCircleIcon} size={16} color="muted" />
        <Text style={[styles.statusText, { color: theme.muted }]}>Stopped</Text>
      </View>
    )
  }
  if (state === "uncertain") {
    return (
      <View accessible accessibilityLabel="Status uncertain" style={styles.statusRow}>
        <Icon icon={AlertCircleIcon} size={16} color="attention" />
        <Text style={[styles.statusText, { color: theme.attention }]}>Status uncertain</Text>
      </View>
    )
  }
  return null
}

const TurnItem = memo(function TurnItem({ turn, waitingForApproval }: { turn: ChatTurn; waitingForApproval: boolean }) {
  const theme = useTheme()
  const live = turn.state === "starting" || turn.state === "running"
  const elapsedMs = useElapsedMs(turn.startedAt, turn.finishedAt, live)
  const { work, reply } = useMemo(() => splitTurnParts(turn.parts), [turn.parts])
  const agent = participantDisplayLabel(turn.agent, turn.providerKind)
  const meta = [agent, turn.model, live && elapsedMs !== undefined ? formatDuration(elapsedMs) : undefined]
    .filter(Boolean)
    .join(" · ")

  return (
    <View style={styles.turn}>
      {turn.prompt.trim().length > 0 && (
        <View style={[styles.promptBubble, { backgroundColor: theme.secondary }]}>
          <Text selectable style={[styles.promptText, { color: theme.foreground }]}>
            {turn.prompt}
          </Text>
        </View>
      )}

      <View style={styles.replyColumn}>
        {meta.length > 0 && (
          <Text style={[styles.meta, { color: theme.muted }]}>{meta}</Text>
        )}

        <TurnWork turnId={turn.id} work={work} elapsedMs={elapsedMs} live={live} waitingForApproval={waitingForApproval} />

        {live && !waitingForApproval && work.length === 0 && !reply && (
          <View style={styles.startingRow}>
            <ActivityIndicator size="small" color={theme.muted} style={styles.spinner} />
            <Text style={[styles.statusText, { color: theme.muted }]}>Working…</Text>
          </View>
        )}

        {reply.length > 0 && <Markdown text={reply} settled={!live} />}
        {turn.files.length > 0 && <ChangedFilesCard files={turn.files} />}
        <TurnStatus state={turn.state} error={turn.error} />
      </View>
    </View>
  )
})

const QueuedItem = memo(function QueuedItem({ message }: { message: QueuedMessage }) {
  const theme = useTheme()
  const label = message.held
    ? (message.reason ? `Held · ${message.reason}` : "Held — waiting for earlier work")
    : "Waiting behind current work"

  return (
    <View style={styles.pendingBlock}>
      <View style={[styles.promptBubble, { backgroundColor: theme.secondary }]}>
        <Text selectable style={[styles.promptText, { color: theme.foreground }]}>
          {message.prompt}
        </Text>
      </View>
      <Text style={[styles.pendingStatus, { color: message.held ? theme.attention : theme.muted }]}>
        {label}
      </Text>
    </View>
  )
})

const OutboxItem = memo(function OutboxItem({
  message,
  onRetry,
  onEdit,
}: {
  message: OutboxMessage
  onRetry: (id: string) => void
  onEdit: (id: string) => void
}) {
  const theme = useTheme()
  const failed = message.state === "failed"
  const sending = message.state === "sending"
  const statusLabel = failed
    ? (message.reason?.trim() || "Couldn’t send")
    : sending
      ? "Sending…"
      : "Waiting for connection"

  return (
    <View style={styles.pendingBlock}>
      <View style={[styles.promptBubble, { backgroundColor: theme.secondary }]}>
        <Text selectable style={[styles.promptText, { color: theme.foreground }]}>
          {message.prompt}
        </Text>
      </View>
      <View style={styles.outboxMetaRow}>
        {sending && <ActivityIndicator size="small" color={theme.muted} style={styles.inlineSpinner} />}
        <Text
          accessibilityRole={failed ? "alert" : "text"}
          style={[styles.pendingStatus, { color: failed ? theme.destructive : theme.muted }]}
        >
          {statusLabel}
        </Text>
        {failed && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retry sending message"
            hitSlop={10}
            onPress={() => onRetry(message.id)}
            style={({ pressed }) => [styles.inlineAction, pressed && styles.pressed]}
          >
            <Text style={[styles.inlineActionLabel, { color: theme.foreground }]}>Retry</Text>
          </Pressable>
        )}
        {!sending && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit unsent message"
            hitSlop={10}
            onPress={() => onEdit(message.id)}
            style={({ pressed }) => [styles.inlineAction, pressed && styles.pressed]}
          >
            <Text style={[styles.inlineActionLabel, { color: theme.foreground }]}>Edit</Text>
          </Pressable>
        )}
      </View>
    </View>
  )
})

export function Transcript({ detail, live, onAnswer, onLoadEarlier, onRetryOutbox, onEditOutbox }: TranscriptProps) {
  const theme = useTheme()
  const reducedMotion = useReducedMotion()
  const insets = useSafeAreaInsets()
  // Padding for the transparent iOS header. An automatic inset arrives after the first layout and leaves the opening scroll short.
  const headerHeight = useHeaderHeight()
  const topPadding = process.env.EXPO_OS === "ios" ? headerHeight + 12 : 12
  const bottomPadding = Math.max(insets.bottom, 12) + 88

  const listRef = useRef<FlashListRef<TranscriptItem>>(null)
  const pinnedToBottomRef = useRef(true)
  const userScrollingRef = useRef(false)
  const initialScrolledRef = useRef(false)
  const prependingRef = useRef(false)
  const prevFirstTurnIdRef = useRef<string | undefined>(undefined)
  const prevLastItemIdRef = useRef<string | undefined>(undefined)

  const items = useMemo<TranscriptItem[]>(() => {
    if (!detail.turns) return []
    const rows: TranscriptItem[] = detail.turns.map((turn, index) => ({
      kind: "turn",
      id: `turn:${turn.id}`,
      turn,
      waitingForApproval: Boolean(detail.approval) && index === detail.turns!.length - 1,
    }))
    if (detail.approval) {
      rows.push({ kind: "approval", id: `approval:${detail.approval.id}`, approval: detail.approval })
    }
    for (const message of detail.queued) {
      rows.push({ kind: "queued", id: `queued:${message.id}`, message })
    }
    for (const message of detail.outbox) {
      rows.push({ kind: "outbox", id: `outbox:${message.id}`, message })
    }
    return rows
  }, [detail.approval, detail.outbox, detail.queued, detail.turns])

  const firstTurnId = detail.turns?.[0]?.id
  const lastItemId = items.at(-1)?.id
  const lastItemSentHere = items.at(-1)?.kind === "outbox"

  useEffect(() => {
    pinnedToBottomRef.current = true
    userScrollingRef.current = false
    initialScrolledRef.current = false
    prependingRef.current = false
    prevFirstTurnIdRef.current = undefined
    prevLastItemIdRef.current = undefined
  }, [detail.chat.id])

  useEffect(() => {
    const prevFirst = prevFirstTurnIdRef.current
    const prevLast = prevLastItemIdRef.current
    prevFirstTurnIdRef.current = firstTurnId
    prevLastItemIdRef.current = lastItemId

    if (prevFirst && firstTurnId && firstTurnId !== prevFirst && lastItemId === prevLast) {
      // Older turns were prepended at the top; FlashList's maintainVisibleContentPosition holds the reading position.
      prependingRef.current = true
      const frame = requestAnimationFrame(() => { prependingRef.current = false })
      return () => cancelAnimationFrame(frame)
    }

    // Sending returns to the bottom. Anything else that arrives leaves someone reading further up in place.
    if (prevLast && lastItemId && lastItemId !== prevLast && initialScrolledRef.current && (lastItemSentHere || pinnedToBottomRef.current)) {
      pinnedToBottomRef.current = true
      const frame = requestAnimationFrame(() => {
        listRef.current?.scrollToEnd({ animated: !reducedMotion })
      })
      return () => cancelAnimationFrame(frame)
    }
  }, [firstTurnId, lastItemId, lastItemSentHere, reducedMotion])

  const updatePinned = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent
    const distanceFromBottom = contentSize.height - (contentOffset.y + layoutMeasurement.height)
    pinnedToBottomRef.current = distanceFromBottom <= bottomFollowThreshold
  }, [])

  const handleLoad = useCallback(() => {
    if (initialScrolledRef.current) return
    requestAnimationFrame(() => {
      listRef.current?.scrollToEnd({ animated: false })
      initialScrolledRef.current = true
    })
  }, [])

  const handleContentSizeChange = useCallback(() => {
    if (!initialScrolledRef.current) {
      listRef.current?.scrollToEnd({ animated: false })
      return
    }
    if (pinnedToBottomRef.current && !userScrollingRef.current && !prependingRef.current && !detail.loadingEarlier) {
      listRef.current?.scrollToEnd({ animated: false })
    }
  }, [detail.loadingEarlier])

  useEffect(() => {
    if (!detail.loadingEarlier && prependingRef.current) {
      const frame = requestAnimationFrame(() => { prependingRef.current = false })
      return () => cancelAnimationFrame(frame)
    }
  }, [detail.loadingEarlier])

  const handleStartReached = useCallback(() => {
    if (!initialScrolledRef.current || !detail.hasEarlier || detail.loadingEarlier) return
    onLoadEarlier()
  }, [detail.hasEarlier, detail.loadingEarlier, onLoadEarlier])

  const renderItem = useCallback(({ item }: ListRenderItemInfo<TranscriptItem>) => {
    switch (item.kind) {
      case "turn":
        return <TurnItem turn={item.turn} waitingForApproval={item.waitingForApproval} />
      case "approval":
        return (
          <View style={styles.itemSpacing}>
            <ApprovalCard approval={item.approval} live={live} onAnswer={onAnswer} />
          </View>
        )
      case "queued":
        return <QueuedItem message={item.message} />
      case "outbox":
        return <OutboxItem message={item.message} onRetry={onRetryOutbox} onEdit={onEditOutbox} />
    }
  }, [live, onAnswer, onEditOutbox, onRetryOutbox])

  const listHeader = useMemo(() => {
    if (detail.loadingEarlier) {
      return (
        <View style={styles.earlierHeader}>
          <ActivityIndicator accessibilityLabel="Loading earlier messages" size="small" color={theme.muted} />
        </View>
      )
    }
    if (detail.hasEarlier) {
      return (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Load earlier messages"
          onPress={onLoadEarlier}
          style={({ pressed }) => [styles.earlierHeader, pressed && styles.pressed]}
        >
          <Text style={[styles.earlierLabel, { color: theme.muted }]}>Load earlier</Text>
        </Pressable>
      )
    }
    return null
  }, [detail.hasEarlier, detail.loadingEarlier, onLoadEarlier, theme.muted])

  if (detail.turns === undefined) {
    return (
      <View style={[styles.loadingScreen, { backgroundColor: theme.background, paddingTop: topPadding }]}>
        <ActivityIndicator accessibilityLabel="Loading conversation" color={theme.muted} />
      </View>
    )
  }

  return (
    <FlashList
      key={detail.chat.id}
      ref={listRef}
      data={items}
      keyExtractor={item => item.id}
      getItemType={item => item.kind}
      renderItem={renderItem}
      extraData={live}
      initialScrollIndex={items.length > 0 ? items.length - 1 : undefined}
      maintainVisibleContentPosition={{
        autoscrollToBottomThreshold: 0.15,
        animateAutoScrollToBottom: !reducedMotion,
      }}
      style={[styles.scroll, { backgroundColor: theme.background }]}
      contentContainerStyle={{ paddingHorizontal: 16, paddingTop: topPadding, paddingBottom: bottomPadding }}
      contentInsetAdjustmentBehavior="never"
      scrollIndicatorInsets={{ top: topPadding, bottom: bottomPadding }}
      keyboardDismissMode="interactive"
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={16}
      ListHeaderComponent={listHeader}
      onLoad={handleLoad}
      onStartReached={handleStartReached}
      onStartReachedThreshold={0.25}
      onContentSizeChange={handleContentSizeChange}
      onScrollBeginDrag={() => { userScrollingRef.current = true }}
      onMomentumScrollBegin={() => { userScrollingRef.current = true }}
      onScroll={event => { if (userScrollingRef.current) updatePinned(event) }}
      onScrollEndDrag={event => {
        updatePinned(event)
        const velocity = Math.abs(event.nativeEvent.velocity?.y ?? 0)
        if (velocity < 0.05) userScrollingRef.current = false
      }}
      onMomentumScrollEnd={event => {
        updatePinned(event)
        userScrollingRef.current = false
      }}
    />
  )
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  loadingScreen: { flex: 1, alignItems: "center", justifyContent: "center" },
  earlierHeader: { minHeight: 44, alignItems: "center", justifyContent: "center", paddingBottom: 12 },
  earlierLabel: { fontSize: 14, lineHeight: 20 },
  turn: { gap: 14, paddingBottom: 24 },
  itemSpacing: { paddingBottom: 20 },
  promptBubble: {
    alignSelf: "flex-end",
    maxWidth: "84%",
    borderRadius: 18,
    borderCurve: "continuous",
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  promptText: { fontSize: 16, lineHeight: 22 },
  replyColumn: { gap: 8 },
  meta: { fontSize: 13, lineHeight: 18, fontVariant: ["tabular-nums"] },
  startingRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 },
  spinner: { transform: [{ scale: 0.78 }] },
  inlineSpinner: { transform: [{ scale: 0.68 }], marginHorizontal: -3 },
  card: {
    borderRadius: 14,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  cardCaption: { fontSize: 13, lineHeight: 18, fontWeight: "500" },
  fileList: { gap: 8 },
  fileRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 24 },
  fileNameWrap: { flex: 1, flexDirection: "row", alignItems: "baseline", gap: 6, minWidth: 0 },
  fileName: { fontSize: 14, lineHeight: 20, flexShrink: 1 },
  fileDir: { fontSize: 12, lineHeight: 18, flexShrink: 2 },
  diffCounts: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 },
  diffText: { fontSize: 13, lineHeight: 18, fontVariant: ["tabular-nums"], fontWeight: "500" },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingTop: 2 },
  statusText: { fontSize: 14, lineHeight: 20, flexShrink: 1 },
  statusStrong: { fontWeight: "500" },
  pendingBlock: { gap: 6, alignItems: "flex-end", paddingBottom: 18 },
  pendingStatus: { fontSize: 13, lineHeight: 18, textAlign: "right", flexShrink: 1 },
  outboxMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 10,
    maxWidth: "88%",
  },
  inlineAction: { paddingVertical: 2 },
  inlineActionLabel: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
  pressed: { opacity: 0.6 },
})
