import { AlertCircleIcon, ArrowRight01Icon, CancelCircleIcon, Copy01Icon, ReloadIcon } from "@hugeicons/core-free-icons"
import type { TurnFileChange } from "@helios/shared/runner"
import { participantDisplayLabel, type Approval, type ApprovalAnswer, type ProviderKind } from "@helios/shared/runtime"
import { FlashList, type FlashListRef, type ListRenderItemInfo } from "@shopify/flash-list"
import * as Haptics from "expo-haptics"
import { useHeaderHeight } from "expo-router/react-navigation"
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  ActivityIndicator,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { hub, useInbox, type ChatDetail, type ChatTurn, type Delegation, type Model, type OutboxMessage, type QueuedMessage } from "@/hub"
import { AgentIcon } from "@/ui/agent-icon"
import { FileTypeIcon } from "@/ui/file-type-icon"
import { Icon } from "@/ui/icon"
import { useTheme } from "@/ui/theme"
import { useReducedMotion } from "@/ui/use-reduced-motion"
import { ApprovalCard } from "./approval-card"
import { buildReplyMediaImages, ChatImageGallery, extractPromptImages } from "./chat-images"
import { formatEffort } from "./composer-controls"
import { DelegationCards } from "./delegation-cards"
import { Markdown } from "./markdown"
import { formatModelName, resolveModel } from "./model-names"
import { PromptText } from "./prompt-text"
import { formatDuration, splitTurnParts, TurnWork, useElapsedMs } from "./turn-work"

export type TranscriptProps = {
  detail: ChatDetail
  live: boolean
  onAnswer: (answer: ApprovalAnswer) => Promise<void>
  onSend?: (prompt: string) => void
  onOpenChanges?: (file?: string) => void
  onOpenDelegation?: (delegation: Delegation) => void
  onLoadEarlier: () => void
  onRetryOutbox: (messageId: string) => void
  onEditOutbox: (messageId: string) => void
}

type TranscriptItem =
  | { kind: "turn"; id: string; turn: ChatTurn; previousTurn?: ChatTurn; delegations: Delegation[]; waitingForApproval: boolean }
  | { kind: "approval"; id: string; approval: Approval }
  | { kind: "queued"; id: string; message: QueuedMessage }
  | { kind: "outbox"; id: string; message: OutboxMessage }

const bottomFollowThreshold = 48

function fileParts(path: string) {
  const segments = path.split(/[/\\]/).filter(Boolean)
  const name = segments.at(-1) ?? path
  const dirSegments = segments.length > 1 ? segments.slice(0, -1) : []
  return { name, dirSegments }
}

/** Strips shared leading path segments (such as `/Users/name/Documents/Dev/repo`) so only the distinguishing directory remains. */
function commonPrefixLength(lists: readonly (readonly string[])[]): number {
  if (lists.length < 2) return 0
  let prefix = 0
  const minLen = Math.min(...lists.map(list => list.length))
  while (prefix < minLen - 1 && lists.every(list => list[prefix] === lists[0][prefix])) prefix++
  return prefix
}

const ChangedFilesCard = memo(function ChangedFilesCard({
  files,
  onOpenChanges,
}: {
  files: TurnFileChange[]
  onOpenChanges?: (file?: string) => void
}) {
  const theme = useTheme()
  const { duplicateNames, trimPrefix } = useMemo(() => {
    const counts = new Map<string, number>()
    const dirs: string[][] = []
    for (const file of files) {
      const { name, dirSegments } = fileParts(file.path)
      counts.set(name, (counts.get(name) ?? 0) + 1)
      if (dirSegments.length) dirs.push(dirSegments)
    }
    return {
      duplicateNames: new Set(Array.from(counts).filter(([, count]) => count > 1).map(([name]) => name)),
      trimPrefix: commonPrefixLength(dirs),
    }
  }, [files])

  const heading = files.length === 1 ? "1 file changed" : `${files.length} files changed`

  return (
    <View
      accessible={false}
      accessibilityLabel={heading}
      style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}
    >
      <Pressable
        disabled={!onOpenChanges}
        accessibilityRole={onOpenChanges ? "button" : "text"}
        accessibilityLabel={onOpenChanges ? `${heading}. Review changes` : heading}
        onPress={() => onOpenChanges?.()}
        style={({ pressed }) => [styles.cardHeaderRow, pressed && onOpenChanges && styles.pressed]}
      >
        <Text style={[styles.cardCaption, { color: theme.muted }]}>{heading}</Text>
        {onOpenChanges && <Icon icon={ArrowRight01Icon} size={15} color="muted" />}
      </Pressable>
      <ScrollView nestedScrollEnabled alwaysBounceVertical={false} style={styles.fileScroll} contentContainerStyle={styles.fileList}>
        {files.map((file, index) => {
          const { name, dirSegments } = fileParts(file.path)
          const dir = dirSegments.slice(trimPrefix).join("/") || dirSegments.at(-1) || ""
          const showDir = Boolean(dir && duplicateNames.has(name))
          const added = file.additions !== undefined && file.additions > 0
          const removed = file.deletions !== undefined && file.deletions > 0
          const label = [
            file.path,
            added ? `${file.additions} added` : undefined,
            removed ? `${file.deletions} removed` : undefined,
          ].filter(Boolean).join(", ")

          return (
            <Pressable
              key={`${file.path}-${index}`}
              disabled={!onOpenChanges}
              accessible
              accessibilityRole={onOpenChanges ? "button" : "text"}
              accessibilityLabel={label}
              onPress={() => onOpenChanges?.(file.path)}
              style={({ pressed }) => [styles.fileRow, pressed && onOpenChanges && styles.pressed]}
            >
              <FileTypeIcon path={file.path} size={15} />
              <View style={styles.fileNameWrap}>
                <Text
                  numberOfLines={1}
                  ellipsizeMode="middle"
                  style={[styles.fileName, showDir ? styles.fileNameWithDir : styles.fileNameSolo, { color: theme.foreground }]}
                >
                  {name}
                </Text>
                {showDir && (
                  <Text numberOfLines={1} ellipsizeMode="middle" style={[styles.fileDir, { color: theme.muted }]}>
                    {dir}
                  </Text>
                )}
              </View>
              {(added || removed) && (
                <View style={styles.diffCounts}>
                  {added && <Text style={[styles.diffText, { color: theme.additions }]}>+{file.additions}</Text>}
                  {removed && <Text style={[styles.diffText, { color: theme.deletions }]}>-{file.deletions}</Text>}
                </View>
              )}
            </Pressable>
          )
        })}
      </ScrollView>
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

const TurnItem = memo(function TurnItem({
  chatId,
  turn,
  previousTurn,
  delegations,
  waitingForApproval,
  catalogModel,
  onSend,
  onOpenChanges,
  onOpenDelegation,
}: {
  chatId: string
  turn: ChatTurn
  previousTurn?: ChatTurn
  delegations: Delegation[]
  waitingForApproval: boolean
  catalogModel?: Model
  onSend?: (prompt: string) => void
  onOpenChanges?: (file?: string) => void
  onOpenDelegation?: (delegation: Delegation) => void
}) {
  const theme = useTheme()
  const live = turn.state === "starting" || turn.state === "running"
  const elapsedMs = useElapsedMs(turn.startedAt, turn.finishedAt, live)
  const { work, reply } = useMemo(() => splitTurnParts(turn.parts), [turn.parts])
  const { body: promptBody, images: userImages } = useMemo(
    () => extractPromptImages(chatId, turn.prompt, turn.attachments, turn.images),
    [chatId, turn.attachments, turn.images, turn.prompt],
  )
  const replyImages = useMemo(() => buildReplyMediaImages(turn.media), [turn.media])
  const providerKind: ProviderKind = turn.providerKind ?? catalogModel?.providerKind ?? "codex"
  const identity = catalogModel?.agentId ?? catalogModel?.provider ?? turn.agent
  const agent = participantDisplayLabel(turn.agent, turn.providerKind)
  const modelName = formatModelName(turn.modelId ?? turn.model, catalogModel)
  const effort = formatEffort(turn.reasoningEffort, catalogModel?.reasoningEffortLabels)
  const showHandoff = Boolean(turn.handoffFrom)
  const prevProvider: ProviderKind | undefined = previousTurn?.providerKind ?? (turn.handoffFrom ? "codex" : undefined)
  const canRetry = !live && !turn.attachments?.length && Boolean(onSend && turn.prompt.trim())
  const canShare = !live && reply.trim().length > 0

  return (
    <View style={styles.turn}>
      {showHandoff && (
        <View style={styles.handoffRow}>
          <Text style={[styles.handoffText, { color: theme.muted }]}>Handoff ·</Text>
          {prevProvider && <AgentIcon agent={prevProvider} identity={previousTurn?.agent ?? turn.handoffFrom} size={13} />}
          <Text style={[styles.handoffText, { color: theme.muted }]}>
            {participantDisplayLabel(turn.handoffFrom, prevProvider)} →
          </Text>
          <AgentIcon agent={providerKind} identity={identity} size={13} />
          <Text style={[styles.handoffText, { color: theme.muted }]}>{agent}</Text>
        </View>
      )}

      {userImages.length > 0 && <ChatImageGallery images={userImages} align="end" />}
      <AttachmentNames files={turn.attachments} />

      {promptBody.length > 0 && (
        <View style={[styles.promptBubble, { backgroundColor: theme.secondary }]}>
          <PromptText text={promptBody} skillNames={turn.skillNames} style={styles.promptText} />
        </View>
      )}

      <View style={styles.replyColumn}>
        {(agent || modelName) && (
          <View style={styles.metaRow}>
            <AgentIcon agent={providerKind} identity={identity} size={18} />
            {Boolean(agent) && <Text style={[styles.metaAgent, { color: theme.muted }]}>{agent}</Text>}
            {Boolean(modelName) && (
              <Text numberOfLines={1} style={[styles.metaModel, { color: theme.foreground }]}>
                {modelName}{effort ? ` · ${effort}` : ""}
              </Text>
            )}
            {live && elapsedMs !== undefined && (
              <Text style={[styles.metaAgent, { color: theme.muted }]}>· {formatDuration(elapsedMs)}</Text>
            )}
          </View>
        )}

        <TurnWork turnId={turn.id} work={work} elapsedMs={elapsedMs} live={live} waitingForApproval={waitingForApproval} />

        {delegations.length > 0 && onOpenDelegation && (
          <DelegationCards delegations={delegations} onOpen={onOpenDelegation} />
        )}

        {live && !waitingForApproval && work.length === 0 && delegations.length === 0 && !reply && (
          <View style={styles.startingRow}>
            <ActivityIndicator size="small" color={theme.muted} style={styles.spinner} />
            <Text style={[styles.statusText, { color: theme.muted }]}>Working…</Text>
          </View>
        )}

        {reply.length > 0 && <Markdown text={reply} chatId={chatId} settled={!live} skillNames={turn.skillNames} onSend={onSend} />}
        {replyImages.length > 0 && <ChatImageGallery images={replyImages} />}
        {turn.files.length > 0 && <ChangedFilesCard key={turn.id} files={turn.files} onOpenChanges={onOpenChanges} />}
        <TurnStatus state={turn.state} error={turn.error} />
        {(canShare || canRetry) && (
          <View style={styles.replyActions}>
            {canShare && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Copy or share reply"
                hitSlop={8}
                onPress={() => {
                  if (process.env.EXPO_OS === "ios") void Haptics.selectionAsync().catch(() => {})
                  void Share.share({ message: reply }).catch(() => {})
                }}
                style={({ pressed }) => [styles.replyActionBtn, pressed && styles.pressed]}
              >
                <Icon icon={Copy01Icon} size={15} color="muted" />
              </Pressable>
            )}
            {canRetry && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Retry message"
                hitSlop={8}
                onPress={() => {
                  if (process.env.EXPO_OS === "ios") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
                  onSend?.(turn.prompt)
                }}
                style={({ pressed }) => [styles.replyActionBtn, pressed && styles.pressed]}
              >
                <Icon icon={ReloadIcon} size={15} color="muted" />
              </Pressable>
            )}
          </View>
        )}
      </View>
    </View>
  )
})

function AttachmentNames({ files }: { files: OutboxMessage["attachments"] }) {
  const theme = useTheme()
  return files?.map((file, index) => file.mimeType.startsWith("image/") ? null : (
    <View key={index} style={[styles.promptBubble, styles.attachment, { backgroundColor: theme.secondary }]}>
      <FileTypeIcon path={file.name} size={18} />
      <Text numberOfLines={1} ellipsizeMode="middle" style={{ color: theme.foreground, flexShrink: 1 }}>{file.name}</Text>
    </View>
  ))
}

function PendingPrompt({ message }: { message: QueuedMessage | OutboxMessage }) {
  const theme = useTheme()
  const images = (message.attachments ?? []).flatMap((file, index) => {
    if (!file.mimeType.startsWith("image/")) return []
    const source = file.uri ? { uri: file.uri } : file.hash && hub.artifactSource(file.hash)
    return source ? [{ key: String(index), source, alt: file.name }] : []
  })
  return (
    <>
      <ChatImageGallery images={images} align="end" />
      <AttachmentNames files={message.attachments} />
      {!!message.prompt && (
        <View style={[styles.promptBubble, { backgroundColor: theme.secondary }]}>
          <PromptText text={message.prompt} style={styles.promptText} />
        </View>
      )}
    </>
  )
}

const QueuedItem = memo(function QueuedItem({ message }: { message: QueuedMessage }) {
  const theme = useTheme()
  const label = message.reason ?? (message.held ? "Held — waiting for earlier work" : "Waiting behind current work")

  return (
    <View style={styles.pendingBlock}>
      <PendingPrompt message={message} />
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
      <PendingPrompt message={message} />
      <View style={styles.outboxMetaRow}>
        {sending && <ActivityIndicator size="small" color={theme.muted} style={styles.inlineSpinner} />}
        <Text
          accessibilityRole={failed ? "alert" : "text"}
          style={[styles.pendingStatus, { color: failed ? theme.destructive : theme.muted }]}
        >
          {statusLabel}
        </Text>
        {failed && message.canRetry && (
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
        {!sending && message.canEdit && (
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

export function Transcript({
  detail,
  live,
  onAnswer,
  onSend,
  onOpenChanges,
  onOpenDelegation,
  onLoadEarlier,
  onRetryOutbox,
  onEditOutbox,
}: TranscriptProps) {
  const theme = useTheme()
  const reducedMotion = useReducedMotion()
  const insets = useSafeAreaInsets()
  const { models } = useInbox()
  const modelMap = useMemo(() => new Map(models.map(item => [item.id, item])), [models])
  // Padding for the transparent iOS header. An automatic inset arrives after the first layout and leaves the opening scroll short.
  const headerHeight = useHeaderHeight()
  const topPadding = process.env.EXPO_OS === "ios" ? headerHeight + 12 : 12
  const bottomPadding = Math.max(insets.bottom, 12) + 128

  const listRef = useRef<FlashListRef<TranscriptItem>>(null)
  const pinnedToBottomRef = useRef(true)
  const userScrollingRef = useRef(false)
  const initialScrolledRef = useRef(false)
  const prependingRef = useRef(false)
  const prevFirstTurnIdRef = useRef<string | undefined>(undefined)
  const prevLastItemIdRef = useRef<string | undefined>(undefined)
  const revealTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const items = useMemo<TranscriptItem[]>(() => {
    if (!detail.turns) return []
    const byTurn = new Map<string, Delegation[]>()
    const turnIds = new Set(detail.turns.map(turn => turn.id))
    const fallbackTurnId = detail.turns.at(-1)?.id
    for (const delegation of detail.delegations) {
      const targetId = turnIds.has(delegation.parentRunId) ? delegation.parentRunId : fallbackTurnId
      if (!targetId) continue
      const list = byTurn.get(targetId)
      if (list) list.push(delegation)
      else byTurn.set(targetId, [delegation])
    }
    const rows: TranscriptItem[] = detail.turns.map((turn, index) => ({
      kind: "turn",
      id: `turn:${turn.id}`,
      turn,
      previousTurn: index > 0 ? detail.turns![index - 1] : undefined,
      delegations: byTurn.get(turn.id) ?? [],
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
  }, [detail.approval, detail.delegations, detail.outbox, detail.queued, detail.turns])

  const [ready, setReady] = useState(items.length === 0)
  const firstTurnId = detail.turns?.[0]?.id
  const lastItemId = items.at(-1)?.id
  const lastItemSentHere = items.at(-1)?.kind === "outbox"

  // Scroll the underlying native ScrollView directly to the true bottom, avoiding FlashList v2's scrollToEnd -> scrollToIndex(top of last item) jump.
  const scrollToBottom = useCallback((animated: boolean) => {
    const native = listRef.current?.getNativeScrollRef() as { scrollToEnd?: (options: { animated: boolean }) => void } | null | undefined
    if (native?.scrollToEnd) native.scrollToEnd({ animated })
    else listRef.current?.scrollToEnd({ animated })
  }, [])

  useEffect(() => {
    clearTimeout(revealTimerRef.current)
    pinnedToBottomRef.current = true
    userScrollingRef.current = false
    initialScrolledRef.current = items.length === 0
    prependingRef.current = false
    prevFirstTurnIdRef.current = undefined
    prevLastItemIdRef.current = undefined
    setReady(items.length === 0)
    // Guarantee the transcript reveals even if onLoad fires before items arrive.
    if (items.length > 0) {
      revealTimerRef.current = setTimeout(() => {
        if (!initialScrolledRef.current) {
          scrollToBottom(false)
          initialScrolledRef.current = true
          setReady(true)
        }
      }, 240)
    }
    return () => clearTimeout(revealTimerRef.current)
  }, [detail.chat.id, items.length === 0, scrollToBottom])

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
      const frame = requestAnimationFrame(() => scrollToBottom(!reducedMotion))
      return () => cancelAnimationFrame(frame)
    }
  }, [firstTurnId, lastItemId, lastItemSentHere, reducedMotion, scrollToBottom])

  const updatePinned = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent
    const distanceFromBottom = contentSize.height - (contentOffset.y + layoutMeasurement.height)
    pinnedToBottomRef.current = distanceFromBottom <= bottomFollowThreshold
  }, [])

  const handleLoad = useCallback(() => {
    if (initialScrolledRef.current) return
    clearTimeout(revealTimerRef.current)
    // Wait past FlashList v2's 100ms applyInitialScrollIndex timer before positioning at the true bottom and revealing.
    revealTimerRef.current = setTimeout(() => {
      scrollToBottom(false)
      initialScrolledRef.current = true
      setReady(true)
    }, 115)
  }, [scrollToBottom])

  const handleContentSizeChange = useCallback(() => {
    if (!initialScrolledRef.current) return
    if (pinnedToBottomRef.current && !userScrollingRef.current && !prependingRef.current && !detail.loadingEarlier) {
      scrollToBottom(false)
    }
  }, [detail.loadingEarlier, scrollToBottom])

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

  const maintainPosition = useMemo(() => ({
    autoscrollToBottomThreshold: 0.15,
    animateAutoScrollToBottom: !reducedMotion,
  }), [reducedMotion])

  const listExtraData = useMemo(() => ({ live, models, onSend, onOpenChanges, onOpenDelegation }), [live, models, onOpenChanges, onOpenDelegation, onSend])

  const renderItem = useCallback(({ item }: ListRenderItemInfo<TranscriptItem>) => {
    switch (item.kind) {
      case "turn":
        return (
          <TurnItem
            chatId={detail.chat.id}
            turn={item.turn}
            previousTurn={item.previousTurn}
            delegations={item.delegations}
            waitingForApproval={item.waitingForApproval}
            catalogModel={item.turn.modelId ? (modelMap.get(item.turn.modelId) ?? resolveModel(models, item.turn.modelId)) : undefined}
            onSend={onSend}
            onOpenChanges={onOpenChanges}
            onOpenDelegation={onOpenDelegation}
          />
        )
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
  }, [detail.chat.id, live, modelMap, models, onAnswer, onEditOutbox, onOpenChanges, onOpenDelegation, onRetryOutbox, onSend])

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
    <View style={[styles.scroll, { backgroundColor: theme.background }]}>
      <FlashList
        key={detail.chat.id}
        ref={listRef}
        data={items}
        keyExtractor={item => item.id}
        getItemType={item => item.kind}
        renderItem={renderItem}
        extraData={listExtraData}
        initialScrollIndex={items.length > 0 ? items.length - 1 : undefined}
        maintainVisibleContentPosition={maintainPosition}
        style={[styles.scroll, { backgroundColor: theme.background, opacity: ready ? 1 : 0 }]}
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
    </View>
  )
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  loadingScreen: { flex: 1, alignItems: "center", justifyContent: "center" },
  earlierHeader: { minHeight: 44, alignItems: "center", justifyContent: "center", paddingBottom: 12 },
  earlierLabel: { fontSize: 14, lineHeight: 20 },
  turn: { gap: 14, paddingBottom: 24 },
  handoffRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, flexWrap: "wrap", paddingVertical: 2 },
  handoffText: { fontSize: 12.5, lineHeight: 17 },
  itemSpacing: { paddingBottom: 20 },
  promptBubble: {
    alignSelf: "flex-end",
    maxWidth: "84%",
    borderRadius: 18,
    borderCurve: "continuous",
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  attachment: { flexDirection: "row", alignItems: "center", gap: 8 },
  promptText: { fontSize: 16, lineHeight: 22 },
  replyColumn: { gap: 8 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  metaAgent: { fontSize: 13, lineHeight: 18, fontVariant: ["tabular-nums"] },
  metaModel: { fontSize: 13, lineHeight: 18, fontWeight: "500", flexShrink: 1 },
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
  cardHeaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 22 },
  replyActions: { flexDirection: "row", alignItems: "center", gap: 4, paddingTop: 2 },
  replyActionBtn: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  // Seven rows and part of the next, so a longer list shows that it scrolls.
  fileScroll: { maxHeight: 240, flexGrow: 0 },
  fileList: { gap: 8 },
  fileRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 24 },
  fileNameWrap: { flex: 1, flexDirection: "row", alignItems: "baseline", gap: 6, minWidth: 0 },
  fileName: { fontSize: 14, lineHeight: 20 },
  fileNameSolo: { flexShrink: 1 },
  fileNameWithDir: { flexShrink: 0, maxWidth: "60%" },
  fileDir: { fontSize: 12, lineHeight: 18, flex: 1, flexShrink: 1 },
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
