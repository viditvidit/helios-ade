import { ArrowUpRight01Icon, FolderOpenIcon, GitPullRequestIcon, HelpCircleIcon } from "@hugeicons/core-free-icons"
import { participantDisplayLabel } from "@helios/shared/runtime"
import { Linking, StyleSheet, View } from "react-native"
import { formatEffort } from "@/chat/composer-controls"
import { formatModelName, resolveModel } from "@/chat/model-names"
import { formatPlainTitle } from "@/chat/prompt-text"
import { useInbox, type Computer, type InboxChat, type Model, type Project } from "@/hub"
import { AgentIcon } from "@/ui/agent-icon"
import { BottomSheet } from "@/ui/bottom-sheet"
import { Icon, workspaceBranchIcon } from "@/ui/icon"
import { SheetRow } from "@/ui/sheet-row"
import { computerIcon } from "./computer-tabs"
import { age } from "./groups"

/** What a long press on a chat row shows: the same facts as the desktop's hover card, in the app's bottom sheet. */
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
  const { computers, chats, models } = useInbox()
  const resolvedModel = model ?? resolveModel(models, chat.modelId)
  const agents = chat.agents ?? []
  const provider = chat.providerKind ?? resolvedModel?.providerKind ?? (chat.modelId ? "codex" : undefined)
  const identity = chat.agentId ?? resolvedModel?.agentId ?? resolvedModel?.provider
  const modelName = formatModelName(chat.modelId, resolvedModel)
  const effort = formatEffort(chat.reasoningEffort, resolvedModel?.reasoningEffortLabels)
  const modelLabel = [modelName, effort].filter(Boolean).join(" · ")
  const showTime = chat.status !== "working" && chat.status !== "attention"
  const worktrees = chat.worktrees ?? 0
  const worktreeLabel = worktrees > 0 ? `${worktrees} ${worktrees === 1 ? "worktree" : "worktrees"}` : undefined
  const branch = chat.inWorktree ? undefined : chat.branch
  const folder = chat.folder && chat.folder !== project?.name ? chat.folder : undefined

  return (
    <BottomSheet visible={visible} title={formatPlainTitle(chat.title, computers, chats, models)} onClose={onClose}>
      {Boolean(chat.action) && (
        <SheetRow title={chat.action ?? ""} icon={<Icon icon={HelpCircleIcon} size={21} color="attention" />} />
      )}
      {agents.length > 1 ? (
        <SheetRow
          title={agents.map(entry => entry.label).join(", ")}
          subtitle={modelLabel || undefined}
          icon={<AgentIcon agent={agents[0].providerKind} identity={agents[0].agentId ?? agents[0].label} size={21} />}
          trailing={(
            <View style={styles.agents}>
              {agents.slice(1).map((entry, index) => (
                <AgentIcon key={`${entry.providerKind}-${entry.agentId ?? index}`} agent={entry.providerKind} identity={entry.agentId ?? entry.label} size={18} />
              ))}
            </View>
          )}
        />
      ) : provider && (
        <SheetRow
          title={modelLabel || participantDisplayLabel(undefined, provider)}
          subtitle={modelLabel ? agents[0]?.label ?? participantDisplayLabel(undefined, provider) : undefined}
          icon={<AgentIcon agent={provider} identity={identity} size={21} />}
        />
      )}
      {computer && (
        <SheetRow
          title={computer.name}
          subtitle={computer.available ? undefined : "Offline"}
          value={showTime ? age(chat.updatedAt) : undefined}
          icon={<Icon icon={computerIcon(computer)} size={21} />}
        />
      )}
      {(project || folder) && (
        <SheetRow title={project?.name ?? folder ?? ""} subtitle={project ? folder : undefined} icon={<Icon icon={FolderOpenIcon} size={21} />} />
      )}
      {(branch || worktreeLabel) && (
        <SheetRow title={branch ?? worktreeLabel ?? ""} subtitle={branch ? worktreeLabel : undefined} icon={<Icon icon={workspaceBranchIcon} size={21} />} />
      )}
      {(chat.pullRequests ?? []).map(url => (
        <SheetRow
          key={url}
          title={pullRequestLabel(url)}
          icon={<Icon icon={GitPullRequestIcon} size={21} color="success" />}
          trailing={<Icon icon={ArrowUpRight01Icon} size={19} color="muted" />}
          onPress={() => { onClose(); void Linking.openURL(url).catch(() => {}) }}
        />
      ))}
    </BottomSheet>
  )
}

export function pullRequestLabel(url: string) {
  return url.replace(/^https:\/\/github\.com\//, "").replace("/pull/", "#")
}

const styles = StyleSheet.create({
  agents: { flexDirection: "row", alignItems: "center", gap: 6 },
})
