import { AlertCircleIcon, CancelCircleIcon, File01Icon } from "@hugeicons/core-free-icons"
import type { TurnFileChange } from "@helios/shared/runner"
import { participantDisplayLabel, type ApprovalAnswer } from "@helios/shared/runtime"
import { useHeaderHeight } from "expo-router/react-navigation"
import { type ComponentRef, useEffect, useMemo, useRef } from "react"
import {
  ActivityIndicator,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import type { ChatDetail, ChatTurn, PendingApproval } from "@/hub"
import { Icon } from "@/ui/icon"
import { useTheme } from "@/ui/theme"
import { Markdown, monoFont } from "./markdown"
import { formatDuration, splitTurnParts, TurnWork, useElapsedMs } from "./turn-work"

export type TranscriptProps = { detail: ChatDetail; onAnswer: (answer: ApprovalAnswer) => void }

const bottomFollowThreshold = 48
const declinePattern = /\b(decline|deny|reject|cancel)\b/i

function fileParts(path: string) {
  const segments = path.split(/[/\\]/).filter(Boolean)
  const name = segments.at(-1) ?? path
  const dir = segments.length > 1 ? segments.slice(0, -1).join("/") : ""
  return { name, dir }
}

function ChangedFilesCard({ files }: { files: TurnFileChange[] }) {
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
}

function ApprovalCard({ approval, onAnswer }: { approval: PendingApproval; onAnswer: (answer: ApprovalAnswer) => void }) {
  const theme = useTheme()
  const primaryId = approval.options.find(option => !declinePattern.test(`${option.id} ${option.label}`))?.id

  return (
    <View style={[styles.card, styles.approvalCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
      <View style={styles.approvalHeader}>
        <Icon icon={AlertCircleIcon} size={18} color="attention" />
        <Text style={[styles.approvalTitle, { color: theme.foreground }]}>{approval.title}</Text>
      </View>
      {approval.details.trim().length > 0 && (
        <View style={[styles.commandWell, { backgroundColor: theme.secondary }]}>
          <Text selectable style={[styles.commandText, { color: theme.foreground }]}>
            {approval.details}
          </Text>
        </View>
      )}
      <View style={styles.approvalOptions}>
        {approval.options.map(option => {
          const primary = option.id === primaryId
          return (
            <Pressable
              key={option.id}
              accessibilityRole="button"
              accessibilityLabel={option.label}
              onPress={() => onAnswer({ id: approval.id, decision: option.id })}
              style={({ pressed }) => [
                styles.optionButton,
                { backgroundColor: primary ? theme.foreground : theme.secondary },
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.optionLabel, { color: primary ? theme.background : theme.foreground }]}>
                {option.label}
              </Text>
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

function TurnStatus({ state }: { state: ChatTurn["state"] }) {
  const theme = useTheme()
  if (state === "failed") {
    return (
      <View accessible accessibilityLabel="Response failed" style={styles.statusRow}>
        <Icon icon={AlertCircleIcon} size={16} color="destructive" />
        <Text style={[styles.statusText, styles.statusStrong, { color: theme.destructive }]}>Response failed</Text>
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

function TurnItem({ turn, waitingForApproval }: { turn: ChatTurn; waitingForApproval: boolean }) {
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

        <TurnWork work={work} elapsedMs={elapsedMs} live={live} waitingForApproval={waitingForApproval} />

        {live && !waitingForApproval && work.length === 0 && !reply && (
          <View style={styles.startingRow}>
            <ActivityIndicator size="small" color={theme.muted} style={styles.spinner} />
            <Text style={[styles.statusText, { color: theme.muted }]}>Working…</Text>
          </View>
        )}

        {reply.length > 0 && <Markdown text={reply} />}
        {turn.files.length > 0 && <ChangedFilesCard files={turn.files} />}
        <TurnStatus state={turn.state} />
      </View>
    </View>
  )
}

export function Transcript({ detail, onAnswer }: TranscriptProps) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  // Padding for the transparent iOS header. An automatic inset arrives after the first layout and leaves the opening scroll short.
  const headerHeight = useHeaderHeight()
  const topPadding = process.env.EXPO_OS === "ios" ? headerHeight + 12 : 12
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null)
  const pinnedToBottomRef = useRef(true)
  const userScrollingRef = useRef(false)
  const initialScrolledRef = useRef(false)
  const layoutHeightRef = useRef(0)
  const contentHeightRef = useRef(0)
  const prevTurnCountRef = useRef(detail.turns.length)

  function flushInitialScroll() {
    if (initialScrolledRef.current || layoutHeightRef.current <= 0 || contentHeightRef.current <= 0) return
    initialScrolledRef.current = true
    requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: false }))
  }

  useEffect(() => {
    pinnedToBottomRef.current = true
    initialScrolledRef.current = false
    prevTurnCountRef.current = detail.turns.length
    flushInitialScroll()
  }, [detail.chat.id])

  useEffect(() => {
    if (detail.turns.length > prevTurnCountRef.current) {
      pinnedToBottomRef.current = true
      requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }))
    }
    prevTurnCountRef.current = detail.turns.length
  }, [detail.turns.length])

  function updatePinned(event: NativeSyntheticEvent<NativeScrollEvent>) {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent
    const distanceFromBottom = contentSize.height - (contentOffset.y + layoutMeasurement.height)
    pinnedToBottomRef.current = distanceFromBottom <= bottomFollowThreshold
  }

  function handleContentSizeChange(_width: number, height: number) {
    contentHeightRef.current = height
    if (!initialScrolledRef.current) {
      flushInitialScroll()
      return
    }
    if (pinnedToBottomRef.current && !userScrollingRef.current) {
      scrollRef.current?.scrollToEnd({ animated: false })
    }
  }

  const bottomPadding = Math.max(insets.bottom, 12) + 88

  return (
    <ScrollView
      ref={scrollRef}
      style={[styles.scroll, { backgroundColor: theme.background }]}
      contentContainerStyle={[styles.content, { paddingTop: topPadding, paddingBottom: bottomPadding }]}
      contentInsetAdjustmentBehavior="never"
      scrollIndicatorInsets={{ top: topPadding, bottom: bottomPadding }}
      keyboardDismissMode="interactive"
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={16}
      onLayout={event => {
        layoutHeightRef.current = event.nativeEvent.layout.height
        flushInitialScroll()
      }}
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
    >
      {detail.turns.map((turn, index) => (
        <TurnItem
          key={turn.id}
          turn={turn}
          waitingForApproval={Boolean(detail.approval) && index === detail.turns.length - 1}
        />
      ))}
      {detail.approval && <ApprovalCard approval={detail.approval} onAnswer={onAnswer} />}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 12, gap: 24 },
  turn: { gap: 14 },
  promptBubble: {
    alignSelf: "flex-end",
    maxWidth: "84%",
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  promptText: { fontSize: 16, lineHeight: 22 },
  replyColumn: { gap: 8 },
  meta: { fontSize: 13, lineHeight: 18, fontVariant: ["tabular-nums"] },
  startingRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 },
  spinner: { transform: [{ scale: 0.78 }] },
  card: {
    borderRadius: 14,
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
  approvalCard: { borderRadius: 16, padding: 16, gap: 12 },
  approvalHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  approvalTitle: { flex: 1, fontSize: 15, lineHeight: 21, fontWeight: "600" },
  commandWell: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
  commandText: { fontFamily: monoFont, fontSize: 13.5, lineHeight: 20 },
  approvalOptions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  optionButton: {
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  optionLabel: { fontSize: 15, lineHeight: 20, fontWeight: "600" },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingTop: 2 },
  statusText: { fontSize: 14, lineHeight: 20 },
  statusStrong: { fontWeight: "500" },
  pressed: { opacity: 0.72 },
})
