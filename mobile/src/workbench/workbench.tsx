import {
  ArrowUpRight01Icon,
  Folder01Icon,
  GitBranchIcon,
  GitPullRequestIcon,
  HelpCircleIcon,
  MessageMultiple01Icon,
  Note01Icon,
} from "@hugeicons/core-free-icons"
import { useHeaderHeight } from "expo-router/react-navigation"
import { useRouter } from "expo-router"
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import { ActivityIndicator, Linking, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { delegationStatus } from "@/chat/delegation-cards"
import { formatModelName, resolveModel } from "@/chat/model-names"
import { hub, useInbox, type ChatChanges, type ChatDetail, type Delegation, type Scratchpad, type SideChat } from "@/hub"
import { pullRequestLabel } from "@/inbox/chat-details-sheet"
import { computerIcon } from "@/inbox/computer-tabs"
import { age } from "@/inbox/groups"
import { errorMessage } from "@/pairing/pair-link"
import { AgentIcon } from "@/ui/agent-icon"
import { FileTypeIcon } from "@/ui/file-type-icon"
import { HeliosMark } from "@/ui/helios-mark"
import { Icon } from "@/ui/icon"
import { SheetRow } from "@/ui/sheet-row"
import { useTheme } from "@/ui/theme"

const previewedFiles = 5

type Loaded<T> = { value?: T; error?: string }

/** Everything beside the conversation: its changes, files, side chats, agents, pull requests and scratchpads. */
export function Workbench({ detail, open, onOpenChanges, onOpenDelegation }: {
  detail: ChatDetail
  open: boolean
  onOpenChanges: (file?: string) => void
  onOpenDelegation: (delegation: Delegation) => void
}) {
  const theme = useTheme()
  const router = useRouter()
  const headerHeight = useHeaderHeight()
  const insets = useSafeAreaInsets()
  const { projects, computers, models, chats } = useInbox()
  const { chat, sideChats, delegations, parentId } = detail
  const project = projects.find(item => item.id === chat.projectId)
  const computer = computers.find(item => item.id === chat.computerId)
  const parent = parentId ? chats.find(item => item.id === parentId) : undefined

  const [changes, setChanges] = useState<Loaded<ChatChanges>>({})
  const [scratchpads, setScratchpads] = useState<Loaded<Scratchpad[]>>({})
  const [refreshing, setRefreshing] = useState(false)
  const request = useRef(0)

  const load = useCallback(async () => {
    const current = ++request.current
    const read = async <T,>(work: Promise<T>, set: (update: (previous: Loaded<T>) => Loaded<T>) => void, message: string) => {
      try {
        const value = await work
        if (current === request.current) set(() => ({ value }))
      } catch (error) {
        // The last list stays readable beneath the error.
        if (current === request.current) set(previous => ({ value: previous.value, error: errorMessage(error, message) }))
      }
    }
    await Promise.all([
      read(hub.chatChanges(chat.id), setChanges, "Couldn’t load changes."),
      read(hub.scratchpads(chat.id), setScratchpads, "Couldn’t load scratchpads."),
    ])
  }, [chat.id])

  // Reads again each time the panel opens and when a response settles.
  const working = chat.status === "working"
  useEffect(() => {
    if (open) void load()
  }, [load, open, working])

  const files = changes.value?.files ?? []
  const totals = files.reduce((sum, file) => ({ additions: sum.additions + (file.additions ?? 0), deletions: sum.deletions + (file.deletions ?? 0) }), { additions: 0, deletions: 0 })
  const changesError = changes.error ?? changes.value?.error
  const pullRequests = chat.pullRequests ?? []

  return (
    <ScrollView
      contentContainerStyle={{ paddingTop: (process.env.EXPO_OS === "ios" ? headerHeight : 0) + 4, paddingBottom: Math.max(insets.bottom, 16) + 16 }}
      refreshControl={(
        <RefreshControl
          refreshing={refreshing}
          progressViewOffset={headerHeight}
          tintColor={theme.muted}
          onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)) }}
        />
      )}
    >
      {parentId && (
        <SheetRow title="Parent chat" subtitle={parent?.title} chevron icon={<Icon icon={MessageMultiple01Icon} size={21} />} onPress={() => router.navigate(`/chat/${parentId}`)} />
      )}

      <Section title="Changes" trailing={files.length > 0 ? <Counts {...totals} /> : undefined}>
        {!changes.value && !changesError && <ActivityIndicator size="small" color={theme.muted} style={styles.loading} />}
        {Boolean(changesError) && <Note text={changesError ?? ""} error />}
        {changes.value && !changesError && files.length === 0 && <Note text="No changes in this checkout." />}
        {files.slice(0, previewedFiles).map(file => {
          const slash = file.path.lastIndexOf("/")
          return (
            <SheetRow
              key={file.path}
              title={file.path.slice(slash + 1)}
              subtitle={slash > 0 ? file.path.slice(0, slash) : undefined}
              icon={<FileTypeIcon path={file.path} size={19} />}
              trailing={<Counts additions={file.additions} deletions={file.deletions} />}
              onPress={() => onOpenChanges(file.path)}
            />
          )
        })}
        {files.length > 0 && (
          <SheetRow
            title={files.length > previewedFiles ? `Review all ${files.length} files` : "Review changes"}
            chevron
            icon={<Icon icon={GitPullRequestIcon} size={21} />}
            onPress={() => onOpenChanges()}
          />
        )}
        <SheetRow title="Browse files" chevron icon={<Icon icon={Folder01Icon} size={21} />} onPress={() => router.push({ pathname: "/files/[id]", params: { id: chat.id } })} />
      </Section>

      {!parentId && (
        <Section title="Side chats">
          {sideChats.map(side => (
            <SideChatRow key={side.id} side={side} model={formatModelName(side.modelId, resolveModel(models, side.modelId))} onPress={() => router.push(`/chat/${side.id}`)} />
          ))}
          <SheetRow title="New side chat" icon={<Icon icon={MessageMultiple01Icon} size={21} />} onPress={() => router.push({ pathname: "/new", params: { parent: chat.id } })} />
        </Section>
      )}

      {delegations.length > 0 && (
        <Section title="Agents">
          {delegations.map(delegation => {
            const status = delegationStatus(delegation)
            return (
              <SheetRow
                key={delegation.id}
                title={delegation.title}
                subtitle={status.label}
                subtitleColor={status.color}
                icon={<AgentIcon agent={delegation.providerKind ?? "codex"} identity={delegation.agentId} size={21} />}
                trailing={status.active ? <HeliosMark size={16} /> : undefined}
                chevron
                onPress={() => onOpenDelegation(delegation)}
              />
            )
          })}
        </Section>
      )}

      {pullRequests.length > 0 && (
        <Section title="Pull requests">
          {pullRequests.map(url => (
            <SheetRow
              key={url}
              title={pullRequestLabel(url)}
              icon={<Icon icon={GitPullRequestIcon} size={21} color="success" />}
              trailing={<Icon icon={ArrowUpRight01Icon} size={19} color="muted" />}
              onPress={() => { void Linking.openURL(url).catch(() => {}) }}
            />
          ))}
        </Section>
      )}

      {(Boolean(scratchpads.value?.length) || scratchpads.error) && (
        <Section title="Scratchpads">
          {Boolean(scratchpads.error) && <Note text={scratchpads.error ?? ""} error />}
          {scratchpads.value?.map(pad => (
            <SheetRow
              key={pad.id}
              title={pad.name}
              value={age(pad.updatedAt)}
              icon={<Icon icon={Note01Icon} size={21} />}
              onPress={() => router.push({ pathname: "/scratchpad/[id]", params: { id: pad.id, chatId: chat.id } })}
            />
          ))}
        </Section>
      )}

      <Section title="Workspace">
        <SheetRow title={project?.name ?? chat.folder} subtitle={project && chat.folder !== project.name ? chat.folder : undefined} icon={<Icon icon={Folder01Icon} size={21} />} />
        {Boolean(chat.branch) && (
          <SheetRow title={chat.branch ?? ""} subtitle={chat.inWorktree ? "Worktree" : undefined} icon={<Icon icon={GitBranchIcon} size={21} />} />
        )}
        {computer && (
          <SheetRow
            title={computer.name}
            subtitle={computer.available ? computer.warning ?? "Connected" : "Offline"}
            subtitleColor={computer.available && !computer.warning ? "muted" : "attention"}
            icon={<Icon icon={computerIcon(computer)} size={21} />}
          />
        )}
      </Section>
    </ScrollView>
  )
}

function SideChatRow({ side, model, onPress }: { side: SideChat; model?: string; onPress: () => void }) {
  return (
    <SheetRow
      title={side.title}
      subtitle={side.preview ?? model}
      icon={side.providerKind ? <AgentIcon agent={side.providerKind} identity={side.agentId} size={21} /> : <Icon icon={MessageMultiple01Icon} size={21} />}
      value={side.status === "working" || side.status === "attention" ? undefined : age(side.updatedAt)}
      trailing={side.status === "working" ? <HeliosMark size={16} /> : side.status === "attention" ? <Icon icon={HelpCircleIcon} size={18} color="attention" /> : undefined}
      onPress={onPress}
    />
  )
}

function Section({ title, trailing, children }: { title: string; trailing?: ReactNode; children: ReactNode }) {
  const theme = useTheme()
  return (
    <View style={styles.section}>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={[styles.headingText, { color: theme.muted }]}>{title}</Text>
        {trailing}
      </View>
      {children}
    </View>
  )
}

function Note({ text, error }: { text: string; error?: boolean }) {
  const theme = useTheme()
  return <Text accessibilityRole={error ? "alert" : "text"} style={[styles.note, { color: error ? theme.destructive : theme.muted }]}>{text}</Text>
}

function Counts({ additions, deletions }: { additions?: number; deletions?: number }) {
  const theme = useTheme()
  if (!additions && !deletions) return null
  return (
    <View style={styles.counts}>
      {Boolean(additions) && <Text style={[styles.count, { color: theme.additions }]}>+{additions}</Text>}
      {Boolean(deletions) && <Text style={[styles.count, { color: theme.deletions }]}>−{deletions}</Text>}
    </View>
  )
}

const styles = StyleSheet.create({
  section: { paddingTop: 14 },
  heading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 22, paddingBottom: 4 },
  headingText: { fontSize: 15, lineHeight: 22, fontWeight: "500" },
  note: { fontSize: 15, lineHeight: 22, paddingHorizontal: 22, paddingVertical: 6 },
  loading: { alignSelf: "flex-start", marginLeft: 24, marginVertical: 10 },
  counts: { flexDirection: "row", gap: 6 },
  count: { fontSize: 14, lineHeight: 20, fontVariant: ["tabular-nums"] },
})
