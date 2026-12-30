import { Folder01Icon, GitBranchIcon, GitPullRequestIcon } from "@hugeicons/core-free-icons"
import { participantDisplayLabel } from "@helios/shared/runtime"
import { Linking, Modal, Pressable, StyleSheet, Text, View } from "react-native"
import { formatEffort } from "@/chat/composer-controls"
import { formatModelName, resolveModel } from "@/chat/model-names"
import { formatPlainTitle } from "@/chat/prompt-text"
import { useInbox, type Computer, type InboxChat, type Model, type Project } from "@/hub"
import { AgentIcon } from "@/ui/agent-icon"
import { Icon } from "@/ui/icon"
import { useTheme } from "@/ui/theme"
import { computerIcon } from "./computer-tabs"
import { age } from "./groups"

/** Long-press details card matching desktop's sidebar ChatHoverDetails. */
export function ChatDetailsSheet({
  visible,
  onClose,
  chat,
  computer,
  project,
  model,
}: {
  visible: boolean
  onClose: () => void
  chat: InboxChat
  computer?: Computer
  project?: Project
  model?: Model
}) {
  const theme = useTheme()
  const { computers, chats, models } = useInbox()
  const displayTitle = formatPlainTitle(chat.title, computers, chats, models)
  const resolvedModel = model ?? resolveModel(models, chat.modelId)
  const agents = chat.agents ?? []
  const provider = chat.providerKind ?? resolvedModel?.providerKind ?? (chat.modelId ? "codex" : undefined)
  const identity = chat.agentId ?? resolvedModel?.agentId ?? resolvedModel?.provider
  const modelName = formatModelName(chat.modelId, resolvedModel)
  const effort = formatEffort(chat.reasoningEffort, resolvedModel?.reasoningEffortLabels)
  const modelLabel = modelName && effort ? `${modelName} ${effort}` : modelName
  const deviceLabel = computer?.name
  const showTime = chat.status !== "working" && chat.status !== "attention"
  const worktrees = chat.worktrees ?? 0
  const showBranch = Boolean(chat.branch && !chat.inWorktree)
  const pullRequests = chat.pullRequests ?? []

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close chat details" />
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <View style={styles.headerRow}>
            <Text numberOfLines={2} style={[styles.title, { color: theme.foreground }]}>{displayTitle}</Text>
            <View style={styles.headerMeta}>
              {computer && <Icon icon={computerIcon(computer)} size={15} color="muted" />}
              {showTime && <Text style={[styles.time, { color: theme.muted }]}>{age(chat.updatedAt)}</Text>}
            </View>
          </View>

          <View style={styles.body}>
            {agents.length > 1 ? (
              <View style={styles.detailRow}>
                <View style={styles.agentGroup}>
                  {agents.map((entry, index) => (
                    <AgentIcon key={`${entry.providerKind}-${entry.agentId ?? index}`} agent={entry.providerKind} identity={entry.agentId ?? entry.label} size={16} />
                  ))}
                </View>
                {Boolean(deviceLabel) && <Text numberOfLines={1} style={[styles.detailText, { color: theme.muted }]}>{deviceLabel}</Text>}
              </View>
            ) : (provider || deviceLabel) && (
              <View style={styles.detailRow}>
                {provider && <AgentIcon agent={provider} identity={identity} size={16} />}
                <Text numberOfLines={1} style={[styles.detailText, { color: theme.muted }]}>
                  {[modelLabel ?? (provider ? participantDisplayLabel(undefined, provider) : undefined), deviceLabel].filter(Boolean).join(" · ")}
                </Text>
              </View>
            )}

            {(project || chat.folder) && (
              <View style={styles.detailRow}>
                <Icon icon={Folder01Icon} size={15} color="muted" />
                <Text numberOfLines={1} style={[styles.detailText, { color: theme.muted }]}>
                  {[project?.name, chat.folder && chat.folder !== project?.name ? chat.folder : undefined].filter(Boolean).join(" · ")}
                </Text>
              </View>
            )}

            {worktrees > 0 && (
              <View style={styles.detailRow}>
                <Icon icon={GitBranchIcon} size={15} color="muted" />
                <Text style={[styles.detailText, { color: theme.muted }]}>
                  {worktrees} {worktrees === 1 ? "worktree" : "worktrees"}
                </Text>
              </View>
            )}

            {showBranch && (
              <View style={styles.detailRow}>
                <Icon icon={GitBranchIcon} size={15} color="muted" />
                <Text numberOfLines={1} style={[styles.detailText, { color: theme.muted }]}>{chat.branch}</Text>
              </View>
            )}

            {pullRequests.map(url => {
              const label = url.replace(/^https:\/\/github\.com\//, "").replace("/pull/", "#")
              return (
                <Pressable
                  key={url}
                  onPress={() => { onClose(); void Linking.openURL(url).catch(() => {}) }}
                  style={({ pressed }) => [styles.detailRow, pressed && styles.pressed]}
                >
                  <Icon icon={GitPullRequestIcon} size={15} color="success" />
                  <Text numberOfLines={1} style={[styles.detailText, { color: theme.mark }]}>{label}</Text>
                </Pressable>
              )
            })}

            {Boolean(chat.action) && (
              <Text style={[styles.actionText, { color: theme.attention }]}>{chat.action}</Text>
            )}
          </View>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.42)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  card: {
    width: "100%",
    maxWidth: 340,
    borderRadius: 18,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 10,
  },
  headerRow: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  title: { flex: 1, fontSize: 15.5, lineHeight: 21, fontWeight: "600" },
  headerMeta: { flexDirection: "row", alignItems: "center", gap: 6, paddingTop: 2 },
  time: { fontSize: 13, lineHeight: 18, fontVariant: ["tabular-nums"] },
  body: { gap: 7 },
  detailRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  agentGroup: { flexDirection: "row", alignItems: "center", gap: 6 },
  detailText: { flex: 1, fontSize: 13.5, lineHeight: 18 },
  actionText: { fontSize: 13, lineHeight: 18, fontWeight: "500", paddingTop: 2 },
  pressed: { opacity: 0.65 },
})
