import {
  Alert02Icon,
  ArrowRight01Icon,
  ArrowUpRight01Icon,
  Folder01Icon,
  GitBranchIcon,
  GitCompareIcon,
  GitPullRequestIcon,
} from "@hugeicons/core-free-icons"
import { recordedModelName } from "@helios/shared/recordedModel"
import { participantDisplayLabel } from "@helios/shared/runtime"
import { Linking, Pressable, StyleSheet, Text, View } from "react-native"
import type { Computer, InboxChat, Model, Project } from "@/hub"
import { computerIcon } from "@/inbox/computer-tabs"
import { AgentIcon } from "@/ui/agent-icon"
import { Icon } from "@/ui/icon"
import { useTheme } from "@/ui/theme"
import { formatEffort, SheetModal } from "./composer-controls"

/** Workspace details sheet for a chat: project, folders, branch/worktree, computer, agents/model, PRs, and changes. */
export function WorkspaceSheet({
  visible,
  onClose,
  chat,
  project,
  computer,
  model,
  onOpenChanges,
}: {
  visible: boolean
  onClose: () => void
  chat: InboxChat
  project?: Project
  computer?: Computer
  model?: Model
  onOpenChanges: () => void
}) {
  const theme = useTheme()
  const projectName = project?.name ?? chat.folder
  const registeredFolders = (project?.folders ?? []).filter(folder => folder.computerId === chat.computerId)
  const activeListed = registeredFolders.some(folder => folder.name === chat.folder)
  const worktrees = chat.worktrees ?? 0
  const hasGit = Boolean(chat.branch || chat.inWorktree || worktrees > 0)

  const agents = chat.agents ?? []
  const provider = chat.providerKind ?? model?.providerKind
  const identity = chat.agentId ?? model?.agentId ?? model?.provider
  const modelName = model?.name ?? recordedModelName(chat.modelId)
  const effort = formatEffort(chat.reasoningEffort, model?.reasoningEffortLabels)
  const modelLabel = modelName && effort ? `${modelName} ${effort}` : modelName
  const hasAgents = agents.length > 0 || Boolean(provider) || Boolean(modelLabel)

  const pullRequests = chat.pullRequests ?? []
  const computerAvailable = computer?.available ?? true
  const computerKind = computer?.kind === "server" ? "Server" : "Laptop"

  return (
    <SheetModal visible={visible} title="Workspace" onClose={onClose}>
      <View style={styles.section}>
        <Text style={[styles.heading, { color: theme.muted }]}>Project</Text>
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <View style={styles.row}>
            <Icon icon={Folder01Icon} size={18} color="foreground" />
            <View style={styles.rowMain}>
              <Text numberOfLines={1} style={[styles.rowTitle, { color: theme.foreground }]}>{projectName}</Text>
              <Text numberOfLines={1} style={[styles.rowSub, { color: theme.muted }]}>
                Active checkout · {chat.folder}
              </Text>
            </View>
          </View>

          {!activeListed && (
            <View style={[styles.row, styles.rowBorder, { borderTopColor: theme.border }]}>
              <View style={styles.rowMain}>
                <Text numberOfLines={1} style={[styles.folderName, { color: theme.foreground }]}>{chat.folder}</Text>
              </View>
              <View style={[styles.badge, { backgroundColor: theme.secondary }]}>
                <Text style={[styles.badgeText, { color: theme.foreground }]}>Active</Text>
              </View>
            </View>
          )}

          {registeredFolders.map(folder => {
            const active = folder.name === chat.folder
            return (
              <View
                key={`${folder.computerId}:${folder.directory}`}
                style={[styles.row, styles.rowBorder, { borderTopColor: theme.border }]}
              >
                <View style={styles.rowMain}>
                  <Text numberOfLines={1} style={[styles.folderName, { color: theme.foreground }]}>{folder.name}</Text>
                  <Text numberOfLines={1} ellipsizeMode="middle" style={[styles.rowSub, { color: theme.muted }]}>
                    {folder.directory}
                  </Text>
                </View>
                {active && (
                  <View style={[styles.badge, { backgroundColor: theme.secondary }]}>
                    <Text style={[styles.badgeText, { color: theme.foreground }]}>Active</Text>
                  </View>
                )}
              </View>
            )
          })}
        </View>
      </View>

      {hasGit && (
        <View style={styles.section}>
          <Text style={[styles.heading, { color: theme.muted }]}>Git</Text>
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.row}>
              <Icon icon={GitBranchIcon} size={18} color="muted" />
              <View style={styles.rowMain}>
                <Text numberOfLines={1} style={[styles.rowTitle, { color: theme.foreground }]}>
                  {chat.branch ?? "Detached HEAD"}
                </Text>
                {worktrees > 0 && (
                  <Text style={[styles.rowSub, { color: theme.muted }]}>
                    {worktrees} {worktrees === 1 ? "worktree" : "worktrees"}
                  </Text>
                )}
              </View>
              {chat.inWorktree && (
                <View style={[styles.badge, { backgroundColor: theme.secondary }]}>
                  <Text style={[styles.badgeText, { color: theme.muted }]}>Worktree</Text>
                </View>
              )}
            </View>
          </View>
        </View>
      )}

      <View style={styles.section}>
        <Text style={[styles.heading, { color: theme.muted }]}>Computer</Text>
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <View style={styles.row}>
            <Icon icon={computerIcon(computer)} size={18} color={computerAvailable ? "foreground" : "attention"} />
            <View style={styles.rowMain}>
              <Text numberOfLines={1} style={[styles.rowTitle, { color: theme.foreground }]}>
                {computer?.name ?? chat.computerId}
              </Text>
              <Text style={[styles.rowSub, { color: theme.muted }]}>{computerKind}</Text>
            </View>
            <View
              style={[
                styles.badge,
                { backgroundColor: computerAvailable ? theme.successBackground : theme.attentionBackground },
              ]}
            >
              <Text
                style={[
                  styles.badgeText,
                  { color: computerAvailable ? theme.success : theme.attention },
                ]}
              >
                {computerAvailable ? "Online" : "Offline"}
              </Text>
            </View>
          </View>
          {Boolean(computer?.warning) && (
            <View style={[styles.row, styles.rowBorder, { borderTopColor: theme.border }]}>
              <Icon icon={Alert02Icon} size={16} color="attention" />
              <Text style={[styles.warningText, { color: theme.attention }]}>{computer?.warning}</Text>
            </View>
          )}
        </View>
      </View>

      {hasAgents && (
        <View style={styles.section}>
          <Text style={[styles.heading, { color: theme.muted }]}>{agents.length > 1 ? "Agents" : "Agent & model"}</Text>
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            {agents.length > 1 ? (
              agents.map((entry, index) => (
                <View
                  key={`${entry.providerKind}-${entry.agentId ?? index}`}
                  style={[styles.row, index > 0 && styles.rowBorder, index > 0 && { borderTopColor: theme.border }]}
                >
                  <AgentIcon agent={entry.providerKind} identity={entry.agentId ?? entry.label} size={18} />
                  <View style={styles.rowMain}>
                    <Text numberOfLines={1} style={[styles.rowTitle, { color: theme.foreground }]}>{entry.label}</Text>
                    {index === 0 && Boolean(modelLabel) && (
                      <Text numberOfLines={1} style={[styles.rowSub, { color: theme.muted }]}>{modelLabel}</Text>
                    )}
                  </View>
                </View>
              ))
            ) : (
              <View style={styles.row}>
                {provider && <AgentIcon agent={provider} identity={identity} size={18} />}
                <View style={styles.rowMain}>
                  <Text numberOfLines={1} style={[styles.rowTitle, { color: theme.foreground }]}>
                    {modelLabel ?? (provider ? participantDisplayLabel(undefined, provider) : "Agent")}
                  </Text>
                  {Boolean(modelLabel && provider) && (
                    <Text numberOfLines={1} style={[styles.rowSub, { color: theme.muted }]}>
                      {agents[0]?.label ?? participantDisplayLabel(undefined, provider)}
                    </Text>
                  )}
                </View>
              </View>
            )}
          </View>
        </View>
      )}

      {pullRequests.length > 0 && (
        <View style={styles.section}>
          <Text style={[styles.heading, { color: theme.muted }]}>Pull requests</Text>
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            {pullRequests.map((url, index) => {
              const label = url.replace(/^https:\/\/github\.com\//, "").replace("/pull/", "#")
              return (
                <Pressable
                  key={url}
                  accessibilityRole="link"
                  accessibilityLabel={`Open pull request ${label}`}
                  onPress={() => {
                    onClose()
                    void Linking.openURL(url).catch(() => {})
                  }}
                  style={({ pressed }) => [
                    styles.row,
                    index > 0 && styles.rowBorder,
                    index > 0 && { borderTopColor: theme.border },
                    pressed && { backgroundColor: theme.secondary },
                  ]}
                >
                  <Icon icon={GitPullRequestIcon} size={18} color="success" />
                  <Text numberOfLines={1} style={[styles.rowMain, styles.prText, { color: theme.mark }]}>{label}</Text>
                  <Icon icon={ArrowUpRight01Icon} size={16} color="muted" />
                </Pressable>
              )
            })}
          </View>
        </View>
      )}

      <View style={styles.actionSection}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Review changes"
          onPress={() => {
            onClose()
            onOpenChanges()
          }}
          style={({ pressed }) => [
            styles.card,
            styles.actionRow,
            { backgroundColor: theme.card, borderColor: theme.border },
            pressed && { backgroundColor: theme.secondary },
          ]}
        >
          <Icon icon={GitCompareIcon} size={18} color="foreground" />
          <Text style={[styles.rowMain, styles.rowTitle, { color: theme.foreground }]}>Review changes</Text>
          <Icon icon={ArrowRight01Icon} size={18} color="muted" />
        </Pressable>
      </View>
    </SheetModal>
  )
}

const styles = StyleSheet.create({
  section: { paddingHorizontal: 6, paddingTop: 10, gap: 6 },
  actionSection: { paddingHorizontal: 6, paddingTop: 14, paddingBottom: 4 },
  heading: { fontSize: 12.5, lineHeight: 16, fontWeight: "600", paddingHorizontal: 8 },
  card: {
    borderRadius: 14,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 46,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  actionRow: { minHeight: 48 },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth },
  rowMain: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { fontSize: 15, lineHeight: 20, fontWeight: "500" },
  folderName: { fontSize: 14.5, lineHeight: 19, fontWeight: "500" },
  rowSub: { fontSize: 12.5, lineHeight: 17 },
  prText: { fontSize: 14.5, lineHeight: 20, fontWeight: "500" },
  warningText: { flex: 1, fontSize: 13.5, lineHeight: 18, fontWeight: "500" },
  badge: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  badgeText: { fontSize: 12, lineHeight: 16, fontWeight: "600" },
})
