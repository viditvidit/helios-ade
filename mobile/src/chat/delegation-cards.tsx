import {
  AlertCircleIcon,
  ArrowRight01Icon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  GitBranchIcon,
} from "@hugeicons/core-free-icons"
import { recordedModelName } from "@helios/shared/recordedModel"
import { participantDisplayLabel, type ProviderKind } from "@helios/shared/runtime"
import { memo, useMemo } from "react"
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native"
import { useInbox, type Computer, type Delegation, type Model } from "@/hub"
import { computerIcon } from "@/inbox/computer-tabs"
import { AgentIcon } from "@/ui/agent-icon"
import { Icon, type ThemeColor } from "@/ui/icon"
import { useTheme } from "@/ui/theme"
import { formatDuration, useElapsedMs } from "./turn-work"

const activeStates = new Set<Delegation["state"]>(["queued", "preparing", "starting", "running"])

export function isDelegationActive(state: Delegation["state"]): boolean {
  return activeStates.has(state)
}

export function isDelegationAttention(delegation: Delegation): boolean {
  return Boolean(
    delegation.needsAttention
    || delegation.state === "uncertain"
    || delegation.continuation === "held",
  )
}

export function delegationContinuationLabel(continuation: Delegation["continuation"]): string | undefined {
  switch (continuation) {
    case "ready": return "Result ready"
    case "held": return "Parent follow-up is held."
    case "sent": return "Sent to parent"
    case "discarded": return "Result discarded"
    case "stopped": return "Parent response stopped"
    default: return undefined
  }
}

export function delegationStatusMeta(delegation: Delegation): {
  label: string
  color: ThemeColor
  spinner: boolean
  continuationNote?: string
} {
  const continuationNote = delegationContinuationLabel(delegation.continuation)
  if (delegation.needsAttention) {
    return {
      label: delegation.action?.trim() || "Needs attention",
      color: "attention",
      spinner: false,
      continuationNote: delegation.continuation === "held" ? undefined : continuationNote,
    }
  }
  switch (delegation.state) {
    case "queued":
      return { label: "Queued", color: "muted", spinner: true }
    case "preparing":
      return { label: "Preparing", color: "muted", spinner: true }
    case "starting":
      return { label: "Starting", color: "muted", spinner: true }
    case "running":
      return { label: "Running", color: "muted", spinner: true }
    case "failed":
      return { label: "Failed", color: "destructive", spinner: false, continuationNote }
    case "interrupted":
      return { label: "Stopped", color: "muted", spinner: false, continuationNote }
    case "uncertain":
      return { label: "Status uncertain", color: "attention", spinner: false, continuationNote }
    case "completed":
      if (delegation.continuation === "held") {
        return { label: "Held", color: "attention", spinner: false, continuationNote }
      }
      if (delegation.continuation === "discarded") {
        return { label: "Discarded", color: "muted", spinner: false, continuationNote }
      }
      if (delegation.continuation === "stopped") {
        return { label: "Stopped", color: "muted", spinner: false, continuationNote }
      }
      return { label: "Completed", color: "success", spinner: false, continuationNote }
  }
}

function previewSnippet(text: string): string {
  return text.replace(/\s+/g, " ").trim()
}

export function delegationComputerName(computer: Computer | undefined, computerId: string): string {
  return computer?.name ?? (computerId === "local" ? "This computer" : computerId)
}

const DelegationCardItem = memo(function DelegationCardItem({
  delegation,
  computer,
  model,
  onOpen,
}: {
  delegation: Delegation
  computer?: Computer
  model?: Model
  onOpen: (delegation: Delegation) => void
}) {
  const theme = useTheme()
  const active = isDelegationActive(delegation.state)
  const attention = isDelegationAttention(delegation)
  const elapsedMs = useElapsedMs(delegation.startedAt ?? 0, delegation.finishedAt, active && delegation.startedAt !== undefined)
  const showElapsed = delegation.startedAt !== undefined && elapsedMs !== undefined
  const status = delegationStatusMeta(delegation)

  const providerKind: ProviderKind | undefined = delegation.providerKind ?? model?.providerKind
  const identity = delegation.agentId ?? model?.agentId ?? model?.provider
  const agentName = participantDisplayLabel(undefined, providerKind)
  const modelName = model?.name ?? recordedModelName(delegation.modelId)
  const computerName = delegationComputerName(computer, delegation.computerId)
  const folderBranch = delegation.branch
    ? (delegation.worktree ? `${delegation.branch} · worktree` : delegation.branch)
    : (delegation.worktree ? "worktree" : undefined)

  const settled = !active
  const errorText = settled && delegation.error?.trim() ? previewSnippet(delegation.error) : undefined
  const resultText = settled && !errorText && delegation.result?.trim() ? previewSnippet(delegation.result) : undefined

  const borderColor = attention ? theme.attention : theme.border
  const backgroundColor = attention ? theme.attentionBackground : theme.card

  const a11yLabel = [
    delegation.title,
    status.label,
    showElapsed ? formatDuration(elapsedMs!) : undefined,
    computerName,
    delegation.folder,
    folderBranch,
  ].filter(Boolean).join(", ")

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityHint="Opens delegation result"
      onPress={() => onOpen(delegation)}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor, borderColor },
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.topRow}>
        <AgentIcon
          agent={providerKind}
          identity={identity}
          size={18}
          fallback={agentName ? agentName.slice(0, 2).toUpperCase() : "AG"}
        />
        <View style={styles.titleWrap}>
          <Text numberOfLines={2} style={[styles.title, { color: theme.foreground }]}>
            {delegation.title}
          </Text>
          {Boolean(modelName) && (
            <Text numberOfLines={1} style={[styles.modelText, { color: theme.muted }]}>
              {modelName}
            </Text>
          )}
        </View>
        <Icon icon={ArrowRight01Icon} size={16} color="muted" />
      </View>

      <View style={styles.metaRow}>
        <View style={styles.metaChip}>
          <Icon icon={computerIcon(computer)} size={13} color="muted" />
          <Text numberOfLines={1} style={[styles.metaText, { color: theme.muted }]}>
            {computerName}
          </Text>
        </View>
        {Boolean(delegation.folder) && (
          <Text numberOfLines={1} ellipsizeMode="middle" style={[styles.metaText, styles.folderText, { color: theme.muted }]}>
            {delegation.folder}
          </Text>
        )}
        {Boolean(folderBranch) && (
          <View style={[styles.metaChip, styles.branchChip]}>
            <Icon icon={GitBranchIcon} size={12} color="muted" />
            <Text numberOfLines={1} ellipsizeMode="middle" style={[styles.metaText, { color: theme.muted }]}>
              {folderBranch}
            </Text>
          </View>
        )}
      </View>

      <View style={styles.statusRow}>
        {status.spinner ? (
          <ActivityIndicator size="small" color={theme.muted} style={styles.spinner} />
        ) : status.color === "attention" ? (
          <Icon icon={AlertCircleIcon} size={14} color="attention" />
        ) : status.color === "destructive" ? (
          <Icon icon={AlertCircleIcon} size={14} color="destructive" />
        ) : status.color === "success" ? (
          <Icon icon={CheckmarkCircle02Icon} size={14} color="success" />
        ) : (
          <Icon icon={CancelCircleIcon} size={14} color="muted" />
        )}
        <Text
          numberOfLines={1}
          style={[
            styles.statusLabel,
            { color: theme[status.color] },
            (attention || status.color === "destructive") && styles.statusStrong,
          ]}
        >
          {status.label}
        </Text>
        {showElapsed && (
          <Text style={[styles.duration, { color: theme.muted }]}>
            · {formatDuration(elapsedMs!)}
          </Text>
        )}
        {status.continuationNote && status.continuationNote !== status.label && (
          <Text
            numberOfLines={1}
            style={[
              styles.continuation,
              { color: delegation.continuation === "held" ? theme.attention : theme.muted },
            ]}
          >
            · {status.continuationNote}
          </Text>
        )}
      </View>

      {Boolean(errorText) && (
        <Text numberOfLines={2} style={[styles.preview, { color: theme.destructive }]}>
          {errorText}
        </Text>
      )}
      {Boolean(resultText) && (
        <Text numberOfLines={2} style={[styles.preview, { color: theme.muted }]}>
          {resultText}
        </Text>
      )}
    </Pressable>
  )
})

export function DelegationCards({
  delegations,
  onOpen,
}: {
  delegations: Delegation[]
  onOpen: (delegation: Delegation) => void
}) {
  const { computers, models } = useInbox()
  const computerMap = useMemo(() => new Map(computers.map(item => [item.id, item])), [computers])
  const modelMap = useMemo(() => new Map(models.map(item => [item.id, item])), [models])

  if (delegations.length === 0) return null

  return (
    <View style={styles.list}>
      {delegations.map(delegation => (
        <DelegationCardItem
          key={delegation.id}
          delegation={delegation}
          computer={computerMap.get(delegation.computerId)}
          model={delegation.modelId ? modelMap.get(delegation.modelId) : undefined}
          onOpen={onOpen}
        />
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  list: { gap: 8 },
  card: {
    minHeight: 44,
    borderRadius: 14,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 7,
  },
  pressed: { opacity: 0.72 },
  topRow: { flexDirection: "row", alignItems: "flex-start", gap: 9 },
  titleWrap: { flex: 1, gap: 1, minWidth: 0 },
  title: { fontSize: 14.5, lineHeight: 20, fontWeight: "500" },
  modelText: { fontSize: 12.5, lineHeight: 16 },
  metaRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", columnGap: 10, rowGap: 4 },
  metaChip: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1, maxWidth: "100%" },
  branchChip: { flexShrink: 1 },
  folderText: { flexShrink: 1, maxWidth: "55%" },
  metaText: { fontSize: 12.5, lineHeight: 17, flexShrink: 1 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 5, flexWrap: "nowrap" },
  spinner: { transform: [{ scale: 0.7 }], marginHorizontal: -3 },
  statusLabel: { fontSize: 12.5, lineHeight: 17, flexShrink: 0 },
  statusStrong: { fontWeight: "600" },
  duration: { fontSize: 12.5, lineHeight: 17, fontVariant: ["tabular-nums"], flexShrink: 0 },
  continuation: { fontSize: 12.5, lineHeight: 17, flexShrink: 1 },
  preview: { fontSize: 13, lineHeight: 18 },
})
