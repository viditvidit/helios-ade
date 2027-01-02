import { ArrowUpRight01Icon, HelpCircleIcon } from "@hugeicons/core-free-icons"
import { participantDisplayLabel } from "@helios/shared/runtime"
import { memo } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { useInbox, type Computer, type Delegation, type Model } from "@/hub"
import { computerIcon } from "@/inbox/computer-tabs"
import { AgentIcon } from "@/ui/agent-icon"
import { Icon, workspaceBranchIcon, type ThemeColor } from "@/ui/icon"
import { useTheme } from "@/ui/theme"
import { formatEffort } from "./composer-controls"
import { formatModelName, resolveModel } from "./model-names"
import { formatDuration, useElapsedMs } from "./turn-work"

const states: Record<Delegation["state"], { label: string; color: ThemeColor; active?: boolean }> = {
  queued: { label: "Queued", color: "muted", active: true },
  preparing: { label: "Preparing", color: "muted", active: true },
  starting: { label: "Starting", color: "muted", active: true },
  running: { label: "Running", color: "muted", active: true },
  completed: { label: "Completed", color: "muted" },
  interrupted: { label: "Stopped", color: "muted" },
  failed: { label: "Failed", color: "destructive" },
  uncertain: { label: "Uncertain", color: "attention" },
}

export function delegationStatus({ asking, state }: Delegation) {
  return asking ? { label: "Agent is asking a question", color: "attention" as const, active: false } : states[state]
}

/** What the parent did with the result, when that needs saying. */
function outcome({ continuation }: Delegation): string | undefined {
  switch (continuation) {
    case "held": return "Parent follow-up is held."
    case "stopped": return "Parent response stopped"
    case "discarded": return "Result discarded"
    default: return undefined
  }
}

const DelegationCard = memo(function DelegationCard({ delegation, computer, model, onOpen }: {
  delegation: Delegation
  computer?: Computer
  model?: Model
  onOpen: (delegation: Delegation) => void
}) {
  const theme = useTheme()
  const { title, asking, state, branch, permission, elsewhere, error, startedAt, finishedAt, additions = 0, deletions = 0 } = delegation
  const status = delegationStatus(delegation)
  const elapsedMs = useElapsedMs(startedAt ?? 0, finishedAt, Boolean(states[state].active && startedAt))
  const elapsed = startedAt && elapsedMs !== undefined ? formatDuration(elapsedMs) : undefined
  const agent = delegation.providerKind ?? model?.providerKind
  const agentName = participantDisplayLabel(undefined, agent)
  const modelName = formatModelName(delegation.modelId, model) ?? agentName
  const effort = formatEffort(delegation.reasoningEffort, model?.reasoningEffortLabels)
  const computerName = elsewhere ? computer?.name ?? (delegation.computerId === "local" ? "This computer" : delegation.computerId) : undefined
  const note = error?.trim() || (asking ? status.label : outcome(delegation))
  const detail = [styles.detail, { color: theme.muted }]

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, agentName, modelName, effort, permission, computerName, branch, status.label, elapsed, note !== status.label && note].filter(Boolean).join(", ")}
      accessibilityHint="Opens the delegated chat"
      onPress={() => onOpen(delegation)}
      style={({ pressed }) => [styles.card, { backgroundColor: pressed ? theme.secondary : theme.card, borderColor: theme.border }]}
    >
      <View style={styles.row}>
        <View style={styles.main}>
          <Text numberOfLines={1} style={[styles.title, { color: theme.foreground }]}>{title}</Text>
          <View style={styles.details}>
            <View style={styles.group}>
              <AgentIcon agent={agent} identity={delegation.agentId ?? model?.agentId ?? model?.provider} size={14} />
              <Text numberOfLines={1} style={detail}>{[modelName, effort].filter(Boolean).join(" ")}</Text>
            </View>
            {Boolean(permission) && <Text style={detail}>{permission}</Text>}
            {Boolean(computerName) && (
              <View style={styles.group}>
                <Icon icon={computerIcon(computer)} size={14} color="muted" />
                <Text numberOfLines={1} style={detail}>{computerName}</Text>
              </View>
            )}
            {Boolean(branch) && (
              <View style={[styles.group, styles.branch]}>
                <Icon icon={workspaceBranchIcon} size={13} color="muted" />
                <Text numberOfLines={1} style={[detail, styles.branch]}>{branch}</Text>
              </View>
            )}
          </View>
        </View>
        <View style={styles.trailing}>
          {asking
            ? <Icon icon={HelpCircleIcon} size={16} color="attention" />
            : state !== "completed" && <Text style={[styles.detail, { color: theme[status.color] }]}>{status.label}</Text>}
          {Boolean(elapsed) && <Text style={detail}>{elapsed}</Text>}
          {additions > 0 && <Text style={[styles.detail, { color: theme.additions }]}>+{additions}</Text>}
          {deletions > 0 && <Text style={[styles.detail, { color: theme.deletions }]}>-{deletions}</Text>}
          <Icon icon={ArrowUpRight01Icon} size={15} color="muted" />
        </View>
      </View>
      {Boolean(note) && (
        <Text numberOfLines={3} style={[styles.detail, { color: error?.trim() ? theme.destructive : asking ? theme.attention : theme.muted }]}>{note}</Text>
      )}
    </Pressable>
  )
})

/** Each request a turn handed to another agent. A card opens the child as a normal chat. */
export function DelegationCards({ delegations, onOpen }: {
  delegations: Delegation[]
  onOpen: (delegation: Delegation) => void
}) {
  const { computers, models } = useInbox()
  return (
    <View style={styles.list}>
      {delegations.map(delegation => (
        <DelegationCard
          key={delegation.id}
          delegation={delegation}
          computer={computers.find(item => item.id === delegation.computerId)}
          model={resolveModel(models, delegation.modelId)}
          onOpen={onOpen}
        />
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  list: { gap: 8 },
  card: {
    borderRadius: 14,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 6,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  main: { flex: 1, minWidth: 0, gap: 3 },
  title: { fontSize: 15, lineHeight: 20, fontWeight: "500" },
  // The model keeps its full name, so the branch gives way first.
  details: { flexDirection: "row", alignItems: "center", gap: 10, overflow: "hidden" },
  group: { flexDirection: "row", alignItems: "center", gap: 5, flexShrink: 0 },
  branch: { flexShrink: 1, minWidth: 0 },
  detail: { fontSize: 13, lineHeight: 18, fontVariant: ["tabular-nums"] },
  trailing: { flexDirection: "row", alignItems: "center", gap: 7, flexShrink: 0 },
})
