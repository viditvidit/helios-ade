import {
  AlertCircleIcon,
  ArrowLeft01Icon,
  BubbleChatIcon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  Folder01Icon,
  GitBranchIcon,
  RefreshIcon,
} from "@hugeicons/core-free-icons"
import { recordedModelName } from "@helios/shared/recordedModel"
import type { TurnFileChange } from "@helios/shared/runner"
import { participantDisplayLabel, type ProviderKind } from "@helios/shared/runtime"
import { useRouter } from "expo-router"
import { useHeaderHeight } from "expo-router/react-navigation"
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { hub, useChat, useInbox, type ChatTurn, type Delegation, type Model } from "@/hub"
import { computerIcon } from "@/inbox/computer-tabs"
import { errorMessage } from "@/pairing/pair-link"
import { AgentIcon } from "@/ui/agent-icon"
import { FileTypeIcon } from "@/ui/file-type-icon"
import { Icon } from "@/ui/icon"
import { useTheme } from "@/ui/theme"
import { formatEffort } from "./composer-controls"
import {
  delegationComputerName,
  delegationStatusMeta,
  isDelegationActive,
  isDelegationAttention,
} from "./delegation-cards"
import { addToDraft } from "./drafts"
import { Markdown } from "./markdown"
import { PromptText } from "./prompt-text"
import { formatDuration, splitTurnParts, TurnWork, useElapsedMs } from "./turn-work"

const FileChangesCard = memo(function FileChangesCard({ files }: { files: TurnFileChange[] }) {
  const theme = useTheme()
  const heading = files.length === 1 ? "1 file changed" : `${files.length} files changed`

  return (
    <View style={[styles.sectionCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
      <Text style={[styles.sectionCaption, { color: theme.muted }]}>{heading}</Text>
      <View style={styles.fileList}>
        {files.map((file, index) => {
          const name = file.path.split(/[/\\]/).filter(Boolean).at(-1) ?? file.path
          const added = file.additions !== undefined && file.additions > 0
          const removed = file.deletions !== undefined && file.deletions > 0
          const label = [
            file.path,
            added ? `${file.additions} added` : undefined,
            removed ? `${file.deletions} removed` : undefined,
          ].filter(Boolean).join(", ")
          return (
            <View key={`${file.path}-${index}`} accessible accessibilityLabel={label} style={styles.fileRow}>
              <FileTypeIcon path={file.path} size={15} />
              <Text numberOfLines={1} ellipsizeMode="middle" style={[styles.fileName, { color: theme.foreground }]}>
                {name}
              </Text>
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

const DelegationTurnItem = memo(function DelegationTurnItem({
  turn,
  catalogModel,
  hidePrompt,
}: {
  turn: ChatTurn
  catalogModel?: Model
  hidePrompt?: boolean
}) {
  const theme = useTheme()
  const live = turn.state === "starting" || turn.state === "running"
  const elapsedMs = useElapsedMs(turn.startedAt, turn.finishedAt, live)
  const { work, reply } = useMemo(() => splitTurnParts(turn.parts), [turn.parts])
  const providerKind: ProviderKind = turn.providerKind ?? catalogModel?.providerKind ?? "codex"
  const identity = catalogModel?.agentId ?? catalogModel?.provider ?? turn.agent
  const agent = participantDisplayLabel(turn.agent, turn.providerKind)
  const modelName = catalogModel?.name ?? turn.model
  const effort = formatEffort(turn.reasoningEffort, catalogModel?.reasoningEffortLabels)

  return (
    <View style={styles.turn}>
      {!hidePrompt && turn.prompt.trim().length > 0 && (
        <View style={[styles.promptBubble, { backgroundColor: theme.secondary }]}>
          <PromptText text={turn.prompt} skillNames={turn.skillNames} style={styles.promptText} />
        </View>
      )}

      <View style={styles.replyColumn}>
        {(agent || modelName) && (
          <View style={styles.turnMetaRow}>
            <AgentIcon agent={providerKind} identity={identity} size={16} />
            {Boolean(agent) && <Text style={[styles.turnMetaMuted, { color: theme.muted }]}>{agent}</Text>}
            {Boolean(modelName) && (
              <Text numberOfLines={1} style={[styles.turnMetaModel, { color: theme.foreground }]}>
                {modelName}{effort ? ` · ${effort}` : ""}
              </Text>
            )}
            {live && elapsedMs !== undefined && (
              <Text style={[styles.turnMetaMuted, { color: theme.muted }]}>· {formatDuration(elapsedMs)}</Text>
            )}
          </View>
        )}

        <TurnWork turnId={turn.id} work={work} elapsedMs={elapsedMs} live={live} />

        {live && work.length === 0 && !reply && (
          <View style={styles.inlineStatusRow}>
            <ActivityIndicator size="small" color={theme.muted} style={styles.spinner} />
            <Text style={[styles.statusText, { color: theme.muted }]}>Working…</Text>
          </View>
        )}

        {reply.length > 0 && <Markdown text={reply} settled={!live} skillNames={turn.skillNames} />}
        {turn.files.length > 0 && <FileChangesCard files={turn.files} />}

        {turn.state === "failed" && (
          <View style={styles.inlineStatusRow}>
            <Icon icon={AlertCircleIcon} size={15} color="destructive" />
            <Text style={[styles.statusText, styles.strong, { color: theme.destructive }]}>
              {turn.error?.trim() || "Response failed"}
            </Text>
          </View>
        )}
        {turn.state === "interrupted" && (
          <View style={styles.inlineStatusRow}>
            <Icon icon={CancelCircleIcon} size={15} color="muted" />
            <Text style={[styles.statusText, { color: theme.muted }]}>Stopped</Text>
          </View>
        )}
        {turn.state === "uncertain" && (
          <View style={styles.inlineStatusRow}>
            <Icon icon={AlertCircleIcon} size={15} color="attention" />
            <Text style={[styles.statusText, { color: theme.attention }]}>Status uncertain</Text>
          </View>
        )}
      </View>
    </View>
  )
})

function DelegationBody({
  childChatId,
  parentChatId,
  delegation,
}: {
  childChatId: string
  parentChatId?: string
  delegation?: Delegation
}) {
  const theme = useTheme()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const headerHeight = useHeaderHeight()
  const { computers, models } = useInbox()

  const computerMap = useMemo(() => new Map(computers.map(item => [item.id, item])), [computers])
  const modelMap = useMemo(() => new Map(models.map(item => [item.id, item])), [models])

  const [turns, setTurns] = useState<ChatTurn[] | undefined>(undefined)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const requestIdRef = useRef(0)

  const loadTurns = useCallback(async (isRefresh = false) => {
    const requestId = ++requestIdRef.current
    if (isRefresh) setRefreshing(true)
    else setLoading(true)
    setError(undefined)
    try {
      const next = await hub.delegationTurns(childChatId)
      if (requestIdRef.current === requestId) setTurns(next)
    } catch (err) {
      if (requestIdRef.current === requestId) setError(errorMessage(err, "Couldn’t load delegation transcript."))
    } finally {
      if (requestIdRef.current === requestId) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [childChatId])

  useEffect(() => {
    setTurns(undefined)
    void loadTurns(false)
    return () => { requestIdRef.current++ }
  }, [loadTurns])

  const stateKey = `${delegation?.state ?? ""}:${delegation?.finishedAt ?? ""}:${delegation?.continuation ?? ""}`
  const prevStateKeyRef = useRef(stateKey)
  useEffect(() => {
    if (prevStateKeyRef.current !== stateKey) {
      prevStateKeyRef.current = stateKey
      void loadTurns(false)
    }
  }, [loadTurns, stateKey])

  const active = delegation ? isDelegationActive(delegation.state) : false
  const attention = delegation ? isDelegationAttention(delegation) : false
  const status = delegation ? delegationStatusMeta(delegation) : undefined
  const elapsedMs = useElapsedMs(
    delegation?.startedAt ?? 0,
    delegation?.finishedAt,
    Boolean(delegation && active && delegation.startedAt !== undefined),
  )
  const showElapsed = delegation?.startedAt !== undefined && elapsedMs !== undefined

  const firstTurn = turns?.[0]
  const providerKind: ProviderKind | undefined = delegation?.providerKind
    ?? firstTurn?.providerKind
    ?? (delegation?.modelId ? modelMap.get(delegation.modelId)?.providerKind : undefined)
  const catalogModel = (delegation?.modelId ? modelMap.get(delegation.modelId) : undefined)
    ?? (firstTurn?.modelId ? modelMap.get(firstTurn.modelId) : undefined)
  const identity = delegation?.agentId ?? catalogModel?.agentId ?? catalogModel?.provider ?? firstTurn?.agent
  const agentName = participantDisplayLabel(firstTurn?.agent, providerKind)
  const modelName = catalogModel?.name ?? recordedModelName(delegation?.modelId ?? firstTurn?.modelId)
  const computer = delegation ? computerMap.get(delegation.computerId) : undefined
  const computerName = delegation ? delegationComputerName(computer, delegation.computerId) : undefined

  const topPadding = process.env.EXPO_OS === "ios" ? headerHeight + 12 : 12
  const bottomBarInset = Math.max(insets.bottom, 12)
  const scrollBottomPadding = bottomBarInset + 84

  const handleBack = useCallback(() => {
    router.back()
  }, [router])

  const handleFollowUp = useCallback(() => {
    if (!parentChatId) return
    const label = delegation?.title?.trim() || "delegated task"
    addToDraft(parentChatId, `Following up on "${label}": `)
    router.back()
  }, [delegation?.title, parentChatId, router])

  const normalizedPrompt = delegation?.prompt?.trim()
  const attentionMessage = delegation?.needsAttention
    ? (delegation.action?.trim() || "This delegation needs attention.")
    : delegation?.continuation === "held"
      ? "Parent follow-up is held."
      : delegation?.state === "uncertain"
        ? "Status uncertain. Check the chat before retrying."
        : undefined

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: topPadding, paddingBottom: scrollBottomPadding, gap: 16 }}
        contentInsetAdjustmentBehavior="never"
        scrollIndicatorInsets={{ top: topPadding, bottom: scrollBottomPadding }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadTurns(true)}
            tintColor={theme.muted}
          />
        }
      >
        {/* Metadata Card */}
        <View style={[styles.metaCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <View style={styles.metaHeader}>
            <AgentIcon
              agent={providerKind}
              identity={identity}
              size={22}
              fallback={agentName ? agentName.slice(0, 2).toUpperCase() : "AG"}
            />
            <View style={styles.metaHeaderText}>
              <Text style={[styles.title, { color: theme.foreground }]}>
                {delegation?.title || "Delegated task"}
              </Text>
              {(agentName || modelName) && (
                <Text numberOfLines={1} style={[styles.subtitle, { color: theme.muted }]}>
                  {[agentName, modelName].filter(Boolean).join(" · ")}
                </Text>
              )}
            </View>
          </View>

          {(status || showElapsed) && (
            <View style={styles.statusRow}>
              {status?.spinner ? (
                <ActivityIndicator size="small" color={theme.muted} style={styles.spinner} />
              ) : status?.color === "attention" ? (
                <Icon icon={AlertCircleIcon} size={15} color="attention" />
              ) : status?.color === "destructive" ? (
                <Icon icon={AlertCircleIcon} size={15} color="destructive" />
              ) : status?.color === "success" ? (
                <Icon icon={CheckmarkCircle02Icon} size={15} color="success" />
              ) : status ? (
                <Icon icon={CancelCircleIcon} size={15} color="muted" />
              ) : null}
              {status && (
                <Text style={[styles.statusPillText, { color: theme[status.color] }]}>
                  {status.label}
                </Text>
              )}
              {showElapsed && (
                <View style={styles.durationChip}>
                  <Icon icon={Clock01Icon} size={13} color="muted" />
                  <Text style={[styles.durationText, { color: theme.muted }]}>
                    {formatDuration(elapsedMs!)}
                  </Text>
                </View>
              )}
              {status?.continuationNote && status.continuationNote !== status.label && (
                <Text style={[styles.continuationText, { color: delegation?.continuation === "held" ? theme.attention : theme.muted }]}>
                  · {status.continuationNote}
                </Text>
              )}
            </View>
          )}

          {delegation && (
            <View style={[styles.detailsList, { borderTopColor: theme.border }]}>
              <View style={styles.detailRow}>
                <Icon icon={computerIcon(computer)} size={14} color="muted" />
                <Text numberOfLines={1} style={[styles.detailText, { color: theme.muted }]}>
                  {computerName}
                </Text>
              </View>
              {Boolean(delegation.folder) && (
                <View style={styles.detailRow}>
                  <Icon icon={Folder01Icon} size={14} color="muted" />
                  <Text numberOfLines={1} ellipsizeMode="middle" style={[styles.detailText, { color: theme.muted }]}>
                    {delegation.folder}
                  </Text>
                </View>
              )}
              {(delegation.branch || delegation.worktree) && (
                <View style={styles.detailRow}>
                  <Icon icon={GitBranchIcon} size={14} color="muted" />
                  <Text numberOfLines={1} ellipsizeMode="middle" style={[styles.detailText, { color: theme.muted }]}>
                    {delegation.branch
                      ? (delegation.worktree ? `${delegation.branch} · worktree` : delegation.branch)
                      : "Worktree"}
                  </Text>
                </View>
              )}
            </View>
          )}

          {Boolean(normalizedPrompt) && (
            <View style={[styles.promptBox, { backgroundColor: theme.secondary }]}>
              <Text style={[styles.promptCaption, { color: theme.muted }]}>Task</Text>
              <PromptText text={normalizedPrompt!} style={styles.taskPromptText} />
            </View>
          )}
        </View>

        {/* Attention Banner */}
        {attention && attentionMessage && (
          <View
            accessibilityRole="alert"
            style={[styles.banner, { backgroundColor: theme.attentionBackground, borderColor: theme.attention }]}
          >
            <Icon icon={AlertCircleIcon} size={16} color="attention" />
            <Text style={[styles.bannerText, { color: theme.attention }]}>{attentionMessage}</Text>
          </View>
        )}

        {/* Error Banner */}
        {Boolean(delegation?.error?.trim()) && (
          <View
            accessibilityRole="alert"
            style={[styles.banner, { backgroundColor: theme.destructiveBackground, borderColor: theme.destructive }]}
          >
            <Icon icon={AlertCircleIcon} size={16} color="destructive" />
            <Text style={[styles.bannerText, { color: theme.destructive }]}>{delegation!.error!.trim()}</Text>
          </View>
        )}

        {/* Result Summary */}
        {Boolean(delegation?.result?.trim()) && (
          <View style={[styles.sectionCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[styles.sectionCaption, { color: theme.muted }]}>Result</Text>
            <Markdown text={delegation!.result!.trim()} settled />
          </View>
        )}

        {/* Child Transcript */}
        <View style={styles.transcriptSection}>
          <Text style={[styles.transcriptHeading, { color: theme.muted }]}>Transcript</Text>

          {loading && turns === undefined && (
            <View style={styles.centeredState}>
              <ActivityIndicator accessibilityLabel="Loading delegation transcript" color={theme.muted} />
            </View>
          )}

          {error && (
            <View style={[styles.errorCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <Text accessibilityRole="alert" style={[styles.errorText, { color: theme.destructive }]}>
                {error}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Retry loading delegation transcript"
                onPress={() => void loadTurns(false)}
                style={({ pressed }) => [styles.retryButton, { backgroundColor: theme.secondary }, pressed && styles.pressed]}
              >
                <Icon icon={RefreshIcon} size={15} color="foreground" />
                <Text style={[styles.retryLabel, { color: theme.foreground }]}>Retry</Text>
              </Pressable>
            </View>
          )}

          {!loading && !error && turns?.length === 0 && (
            <View style={styles.centeredState}>
              {active ? (
                <View style={styles.inlineStatusRow}>
                  <ActivityIndicator size="small" color={theme.muted} style={styles.spinner} />
                  <Text style={[styles.statusText, { color: theme.muted }]}>
                    {status?.label ?? "Working"}…
                  </Text>
                </View>
              ) : (
                <Text style={[styles.emptyText, { color: theme.muted }]}>
                  No transcript recorded for this delegation.
                </Text>
              )}
            </View>
          )}

          {turns && turns.length > 0 && (
            <View style={styles.turnList}>
              {turns.map((turn, index) => (
                <DelegationTurnItem
                  key={turn.id}
                  turn={turn}
                  catalogModel={turn.modelId ? modelMap.get(turn.modelId) : undefined}
                  hidePrompt={index === 0 && Boolean(normalizedPrompt) && turn.prompt.trim() === normalizedPrompt}
                />
              ))}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Bottom Action Bar */}
      <View
        style={[
          styles.actionBar,
          {
            backgroundColor: theme.background,
            borderTopColor: theme.border,
            paddingBottom: bottomBarInset,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to conversation"
          onPress={handleBack}
          style={({ pressed }) => [
            styles.actionButton,
            parentChatId ? styles.backCompactButton : styles.primaryButton,
            { backgroundColor: parentChatId ? theme.secondary : theme.foreground },
            pressed && styles.pressed,
          ]}
        >
          <Icon icon={ArrowLeft01Icon} size={16} color={parentChatId ? "foreground" : "background"} />
          <Text numberOfLines={1} style={[styles.actionLabel, { color: parentChatId ? theme.foreground : theme.background }]}>
            {parentChatId ? "Back" : "Back to conversation"}
          </Text>
        </Pressable>

        {Boolean(parentChatId) && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Follow up in chat"
            onPress={handleFollowUp}
            style={({ pressed }) => [
              styles.actionButton,
              styles.followUpButton,
              { backgroundColor: theme.foreground },
              pressed && styles.pressed,
            ]}
          >
            <Icon icon={BubbleChatIcon} size={16} color="background" />
            <Text numberOfLines={1} style={[styles.actionLabel, { color: theme.background }]}>
              Follow up in chat
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  )
}

function DelegationWithParent({
  childChatId,
  parentChatId,
}: {
  childChatId: string
  parentChatId: string
}) {
  const parent = useChat(parentChatId)
  const delegation = useMemo(
    () => parent?.delegations.find(item => item.childChatId === childChatId),
    [childChatId, parent?.delegations],
  )
  return <DelegationBody childChatId={childChatId} parentChatId={parentChatId} delegation={delegation} />
}

export function DelegationScreen({
  childChatId,
  parentChatId,
}: {
  childChatId: string
  parentChatId?: string
}) {
  if (parentChatId) return <DelegationWithParent childChatId={childChatId} parentChatId={parentChatId} />
  return <DelegationBody childChatId={childChatId} />
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { flex: 1 },
  metaCard: {
    borderRadius: 16,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 12,
  },
  metaHeader: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  metaHeaderText: { flex: 1, gap: 2, minWidth: 0 },
  title: { fontSize: 16, lineHeight: 22, fontWeight: "600" },
  subtitle: { fontSize: 13.5, lineHeight: 18 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  statusPillText: { fontSize: 13.5, lineHeight: 18, fontWeight: "600" },
  durationChip: { flexDirection: "row", alignItems: "center", gap: 4 },
  durationText: { fontSize: 13, lineHeight: 18, fontVariant: ["tabular-nums"] },
  continuationText: { fontSize: 13, lineHeight: 18 },
  detailsList: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    gap: 6,
  },
  detailRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  detailText: { fontSize: 13.5, lineHeight: 18, flexShrink: 1 },
  promptBox: {
    borderRadius: 12,
    borderCurve: "continuous",
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 4,
  },
  promptCaption: { fontSize: 12, lineHeight: 16, fontWeight: "500" },
  taskPromptText: { fontSize: 14.5, lineHeight: 20 },
  banner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    borderRadius: 14,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  bannerText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: "500" },
  sectionCard: {
    borderRadius: 14,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  sectionCaption: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
  fileList: { gap: 8 },
  fileRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 24 },
  fileName: { flex: 1, fontSize: 14, lineHeight: 20 },
  diffCounts: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 },
  diffText: { fontSize: 13, lineHeight: 18, fontVariant: ["tabular-nums"], fontWeight: "500" },
  transcriptSection: { gap: 12 },
  transcriptHeading: { fontSize: 13, lineHeight: 18, fontWeight: "600", paddingHorizontal: 2 },
  centeredState: { paddingVertical: 28, alignItems: "center", justifyContent: "center" },
  emptyText: { fontSize: 14.5, lineHeight: 20, textAlign: "center" },
  errorCard: {
    borderRadius: 14,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 12,
    alignItems: "flex-start",
  },
  errorText: { fontSize: 14, lineHeight: 20 },
  retryButton: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderCurve: "continuous",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  retryLabel: { fontSize: 14.5, lineHeight: 20, fontWeight: "600" },
  turnList: { gap: 22 },
  turn: { gap: 12 },
  promptBubble: {
    alignSelf: "flex-end",
    maxWidth: "86%",
    borderRadius: 18,
    borderCurve: "continuous",
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  promptText: { fontSize: 15.5, lineHeight: 21 },
  replyColumn: { gap: 8 },
  turnMetaRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  turnMetaMuted: { fontSize: 13, lineHeight: 18, fontVariant: ["tabular-nums"] },
  turnMetaModel: { fontSize: 13, lineHeight: 18, fontWeight: "500", flexShrink: 1 },
  inlineStatusRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  spinner: { transform: [{ scale: 0.76 }] },
  statusText: { fontSize: 14, lineHeight: 20, flexShrink: 1 },
  strong: { fontWeight: "500" },
  actionBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingTop: 10,
    flexDirection: "row",
    gap: 10,
  },
  actionButton: {
    minHeight: 44,
    borderRadius: 12,
    borderCurve: "continuous",
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  backCompactButton: { flexShrink: 0 },
  followUpButton: { flex: 1 },
  primaryButton: { flex: 1 },
  actionLabel: { fontSize: 14.5, lineHeight: 19, fontWeight: "600", flexShrink: 1 },
  pressed: { opacity: 0.72 },
})
