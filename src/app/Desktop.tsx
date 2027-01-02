import { openWebPreview } from "@/shared/previewLinks"
import { localWeb } from "@/shared/localWeb"
import { flushSync } from "react-dom"
import { mentionedChatIds } from "@/shared/chatMentions"
import { modelNameWithoutReasoning, recordedModelName } from "@/shared/recordedModel"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { visibleConversationTurns } from "@/shared/conversationHistory"
import { GitMenu } from "@/features/Workbench"
import { closeShell, useTerminalTabs, type SavedTerminalTab } from "@/features/Terminal"
import { compareProjectFolders, projectVisible, type ProjectFolder } from "@/shared/hub"
import { checkoutAccess, localFolderAccess, WorkspaceAccessContext, useWorkspaceAccess } from "@/features/Hub"
import { invoke, isTauri } from "@tauri-apps/api/core"
import { Add01Icon, Alert02Icon, GitPullRequestIcon, Globe02Icon, MessageMultiple01Icon, ArrowLeft01Icon, ArrowRight01Icon, ArrowLeftRightIcon, PlayIcon, SquareArrowUpRight02Icon, ArrowExpand01Icon, ArtificialIntelligence04Icon, BubbleChatIcon, ComputerIcon, File01Icon, Note01Icon, Search01Icon, Shield01Icon, ComputerTerminal01Icon, Folder01Icon, GlobalIcon, LayoutRightIcon, SidebarLeftIcon, Clock01Icon, SourceCodeIcon, PaintBoardIcon, Sun01Icon, Moon02Icon, SunriseIcon } from "@hugeicons/core-free-icons"
import { DropdownMenu } from "radix-ui"
import { AgentIcon } from "@/components/AgentIcon"
import { Icon } from "@/components/ui/icon"
import { IconButton } from "@/components/IconButton"
import { TitlebarNotices } from "@/components/TitlebarNotices"
import { Button } from "@/components/ui/button"
import { useSourceChat } from "@/features/Hub"
import { PendingApprovals } from "@/features/Hub"
import { SideChatPane } from "@/features/Hub"
import { CreateProjectDialog, ProjectFoldersDialog, type ProjectFolderClient } from "@/features/Hub"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { ResizableGroup, ResizablePanel } from "@/components/ui/resizable"
import { usePanelRef } from "react-resizable-panels"
import { eventShortcut, macMenuShortcut, shortcutKey, shortcutLabel, workspaceShortcutIds, workspaceShortcuts, type WorkspaceShortcut } from "@/shared/workspaceShortcuts"
import { pendingChatInput, useDesktopActivity } from "./useDesktopActivity"
import { useChatHistory } from "./useChatHistory"
import { ChatHistoryContext } from "@/shared/chatHistoryContext"
import { useUsageAlerts } from "./useUsageAlerts"
import { cycleWorkspaceFocus, findInWorkspace, openWorkspacePicker, rememberWorkspaceFocus } from "./workspaceFocus"
import { WorkspaceDivider } from "./WorkspaceDivider"
import { usePreference, useReadPreferences, useWorkspacePreferences } from "@/shared/PreferencesProvider"
import { usePublishNotices } from "@/shared/ChatNotices"
import { SettingsPage, ThemeSheet, type SettingsPanels } from "@/features/Settings"
import { ProjectRenameDialog } from "@/features/Settings"
import type { SettingsSection } from "@/features/Settings"
import { useCallback, useContext, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { Dispatch, ReactNode, Ref, SetStateAction } from "react"
import { canOpenRemotely, closeBrowser, discardBrowser, EditorLogo, editors, fileRootKey, installedEditors, openInEditor, rememberLastEditor, useLastEditor, useComputerWorkingTrees, useProjectScratchpads, ScratchpadsPage, UncommittedDiffTotals, prColor, prIcons, type EditorId, type OpenScratchpadTarget } from "@/features/Workbench"
import { DestinationHeader, HomeFloatingHeader, HomeHeaderActions, HomeHeaderNavigation, ProjectBreadcrumbPicker, RightSidebarToggle, SidebarHeader } from "./DesktopChrome"
import { localPorts, RunMenu, watchNewPort, type ProjectScript } from "@/features/Run"
import { showToast } from "@/shared/toasts"
import { QuickActionsMenu, QuickActionsRail, QuickCount, quickRailInset, type QuickAction, type QuickSubviewContext } from "./WorkspaceQuickActions"
import { mentionedScratchpadIds } from "@/shared/scratchpadMentions"
import { DestinationStrip } from "./DestinationStrip"
import { SwipeIndicator } from "./SwipeIndicator"
import { useNavigationHistory, type Destination, type NavigationEntry } from "./useNavigationHistory"
import { ProjectSidebar } from "./Sidebar/ProjectSidebar"
import { chatHoverGitQueries } from "./Sidebar/chatGitQueries"
import { useShortcutPullRequests } from "./useShortcutPullRequests"
import { useChatLifecycle } from "./Sidebar/useChatLifecycle"
import { ComputerSelector } from "./ComputerSelector"
import { DeviceWarningsProvider, type HubClient, type WarningChatTarget, type WarningTerminalTarget } from "@/features/Hub"
import type { DeviceCatalog } from "@/shared/devices"
import { useChatMoves } from "./useChatMoves"
import { SplitChatTab } from "./SplitChatHeader"
import { CHAT_PANE_MIN, SPLIT_WORKBENCH_BREAKPOINT, useSplitView, type ChatPane, type SplitSide } from "./useSplitView"
import { useSplitChatDrag } from "./useSplitChatDrag"
import { useSideChatRoute } from "./useSideChatRoute"
import { type ChatWindowRequest, ownChatWindow, saveChatWindowLayout, useChatWindows } from "./useChatWindows"
import type { WorkspaceAccess, WorkspaceComputer } from "@/shared/hosts"
import type { ComposerOperation, Mode, Model, RunnerUpdate, WorkspaceRunner } from "@/shared/runner"
import type { ChatAttachment } from "@/shared/chatAttachments"
import { SessionPanelFrame, SessionRouteFrame } from "@/components/SessionFrame"
import { isWorkbenchOpen, Workspace } from "./Workspace"
import { createLiveTurns, LiveTurns, chatMentionCatalog, ChatMentionCatalog, FindReferencedThread, FlushScratchpads, ModelMentionCatalog, ScratchpadMentionCatalog, type RuntimeComposerPanels } from "@/features/Conversations"
import {
  closeSession, closeWorkbenchTab, deleteSession, editProject, editSession, loadDesktop,
  openSession, projectKey, saveDesktop, setSessionPause, SessionSearch, SessionTime, sideChatParent, summaryOf, uid, workbenchTabs,
} from "@/features/Sessions"
import { projectName, type FileRoot, type Project, type Session, type ThreadAction, type Turn, type TurnReview, type WorkbenchTab } from "@/features/Sessions"
import { gitHubRefFromUrl } from "@/shared/github"
import { accountDevice, modelRunsOn } from "@/shared/devices"
import { activeRun, delegationHoldsChat, isAcpKind, runsByThread } from "@/shared/runtime"
import { activeWorkbenchTab, newSessionDraft, nextDraftFrom, openWorkbenchTab, promptTitle, selectWorkbenchTab, withDelegatedSettings, withNativeTitle } from "@/features/Sessions"
import type { DesktopState, SessionEdit } from "@/features/Sessions"

import { workbenchParent, type SpotlightAction } from "@/features/Sessions"
import { delegationWait, type DelegationView } from "@/shared/delegation"

function openChat(project: Project, id: string, delegations: readonly DelegationView[] = []): Project {
  const parent = workbenchParent(project, project.sessions.find(chat => chat.id === id), delegations)
  if (!parent) return openSession(project, id)
  return editSession(openSession(closeSession(project, id), parent.id), parent.id, session =>
    openWorkbenchTab(session, { kind: "side-chat", id: `side-chat:${id}`, chatId: id }))
}

function chatVisible(chat: Session) {
  return !chat.importInfo || chat.importInfo.shown || summaryOf(chat).ancestry.some(turn => !turn.id.startsWith("import-"))
}

type SaveProjectFolders = (projectId: string, folders: ProjectFolder[]) => Promise<void>

const workspaceIcons = { files: File01Icon, contents: Search01Icon, model: ArtificialIntelligence04Icon, computer: ComputerIcon, permissions: Shield01Icon, attention: Alert02Icon, fullView: ArrowExpand01Icon, splitView: LayoutRightIcon, focusPrimaryPane: BubbleChatIcon, focusSecondaryPane: BubbleChatIcon, navigateBack: ArrowLeft01Icon, navigateForward: ArrowRight01Icon }

const emptyDelegations: readonly DelegationView[] = []
const noModels: readonly Model[] = []

const appearanceModes = [
  { value: "light", label: "Light mode", icon: Sun01Icon, keywords: ["bright", "day"] },
  { value: "dark", label: "Dark mode", icon: Moon02Icon, keywords: ["night"] },
  { value: "auto", label: "Auto mode (by time of day)", icon: SunriseIcon, keywords: ["schedule", "automatic"] },
  { value: "system", label: "System mode", icon: ComputerIcon, keywords: ["os", "automatic"] },
] as const

function HomeDestinationStrip({ destination, select, loading, nativeOverlay, inHome }: {
  destination: Destination
  select: (destination: Destination) => void
  loading: boolean
  nativeOverlay: boolean
  inHome: boolean
}) {
  const sidebar = usePreference(state => state.preferences.sidebarVisible)
  return <DestinationStrip destination={destination} select={select} loading={loading} nativeOverlay={nativeOverlay} surface={inHome && sidebar} />
}

function CollapsedHomeNavigation({ nativeOverlay, canGoBack, canGoForward, onBack, onForward }: {
  nativeOverlay: boolean
  canGoBack: boolean
  canGoForward: boolean
  onBack: () => void
  onForward: () => void
}) {
  const sidebar = usePreference(state => state.preferences.sidebarVisible)
  const updatePreferences = usePreference(state => state.update)
  if (sidebar) return null
  return <HomeHeaderNavigation nativeOverlay={nativeOverlay}
    toggleSidebar={() => updatePreferences({ sidebarVisible: true })}
    canGoBack={canGoBack} canGoForward={canGoForward} onBack={onBack} onForward={onForward} />
}

function WorkbenchToggleSlot({ chatId, hasTabs, splitFits, showWhenOpen, toggleSidePane, sidePaneToggleRef }: {
  chatId?: string
  hasTabs: boolean
  splitFits: boolean
  showWhenOpen: boolean
  toggleSidePane: () => void
  sidePaneToggleRef: Ref<HTMLButtonElement>
}) {
  const sidePane = usePreference(state => isWorkbenchOpen(state.preferences, chatId, hasTabs, splitFits))
  if (sidePane !== showWhenOpen) return null
  return <RightSidebarToggle sidePane={sidePane} toggleSidePane={toggleSidePane} sidePaneToggleRef={sidePaneToggleRef} />
}

function QuickActionsMenuSlot({ chatId, hasTabs, splitFits, canGutter, title, actions }: {
  chatId?: string
  hasTabs: boolean
  splitFits: boolean
  canGutter: boolean
  title: string
  actions: QuickAction[]
}) {
  const sidePane = usePreference(state => isWorkbenchOpen(state.preferences, chatId, hasTabs, splitFits))
  return <QuickActionsMenu chatId={chatId} title={title} actions={actions} gutter={canGutter && !sidePane} />
}

function HomeMainSurface({ mainRef, chatId, hasTabs, splitFits, canGutter, quickTitle, quickActions, children }: {
  mainRef?: Ref<HTMLElement>
  chatId?: string
  hasTabs: boolean
  splitFits: boolean
  canGutter: boolean
  quickTitle: string
  quickActions: QuickAction[]
  children: ReactNode
}) {
  const sidePane = usePreference(state => isWorkbenchOpen(state.preferences, chatId, hasTabs, splitFits))
  const quickGutter = canGutter && !sidePane
  return <main ref={mainRef} tabIndex={-1} className={`${quickGutter ? quickRailInset : ""} @container/main relative flex min-h-0 min-w-0 flex-1 flex-col bg-background`}>
    {quickGutter && <QuickActionsRail chatId={chatId} title={quickTitle} actions={quickActions} />}
    {children}
  </main>
}

function HomeResizableLayout({ inHome, onCommitWidth, sidebarContent, mainContent }: {
  inHome: boolean
  onCommitWidth: (pixels: number) => void
  sidebarContent: ReactNode
  mainContent: ReactNode
}) {
  const sidebar = usePreference(state => state.preferences.sidebarVisible)
  const updatePreferences = usePreference(state => state.update)
  const sidebarPanel = usePanelRef()
  const sidebarWidth = useRef(256)
  useLayoutEffect(() => {
    sidebarPanel.current?.resize(sidebar ? sidebarWidth.current : 0)
  }, [sidebar, sidebarPanel])

  return <ResizableGroup orientation="horizontal"
    className={`col-start-1 row-start-1 ${inHome ? "" : "invisible"}`} inert={!inHome}
    onLayoutChanged={(_layout, { isUserInteraction }) => {
      if (!isUserInteraction) return
      const pixels = sidebarPanel.current?.getSize().inPixels ?? 0
      if (pixels >= 180) onCommitWidth(pixels)
    }}>
    <ResizablePanel id="projects" className="overflow-hidden!" panelRef={sidebarPanel} defaultSize={256} minSize={180} maxSize="36%" collapsible groupResizeBehavior="preserve-pixel-size"
      onResize={({ inPixels }) => {
        if (sidebar && inPixels === 0) updatePreferences({ sidebarVisible: false })
        else if (inPixels >= 180) sidebarWidth.current = inPixels
      }}>
      {/* Keep the list mounted at its usual width while collapsed. */}
      <div className={`h-full [contain:layout_style] ${sidebar ? "w-full" : "invisible w-(--sidebar-width,256px)"}`}
        inert={!sidebar}>
        {sidebarContent}
      </div>
    </ResizablePanel>
    <WorkspaceDivider aria-label="Resize project sidebar" hidden={!sidebar} />
    <ResizablePanel id="main">{mainContent}</ResizablePanel>
  </ResizableGroup>
}

export function Desktop({ runner, initialState, initialChatId, initialFolder, persistence: storage, projectFolderClient, listDevicePorts, settingsPanels, pluginsPage, runtimeRequests, worktreeActivity, readSource, queuedRuns = [], devices, hubClient, connecting = false }: {
  runner?: WorkspaceRunner
  initialState?: DesktopState
  initialFolder?: string
  initialChatId?: string
  persistence?: { watchWorkspace?: HubClient["watchWorkspace"]; save: (state: DesktopState) => Promise<void>; expireChat: (state: DesktopState, id: string) => Promise<boolean> }
  projectFolderClient?: ProjectFolderClient
  listDevicePorts?: (projectId: string, root: FileRoot) => Promise<number[]>
  settingsPanels?: (state: DesktopState, restore: Dispatch<SetStateAction<DesktopState>>, saveFolders: SaveProjectFolders, browse: () => void, hostId: string | undefined, initialProjectId: string | undefined, terminals: SavedTerminalTab[], focusHost?: { id: string; nonce: number }) => SettingsPanels
  /** Apps and skills shared by every agent, opened from the destination strip. */
  pluginsPage?: (sidebarHeader: ReactNode, header: ReactNode, active: boolean, project?: Project) => ReactNode
  runtimeRequests?: (thread: Pick<Session, "id" | "title">, hiddenDelegations: readonly DelegationView[]) => RuntimeComposerPanels
  worktreeActivity?: (owns: (id: string) => boolean) => ReactNode
  queuedRuns?: readonly import("@/shared/runtime").QueuedRun[]
  devices?: DeviceCatalog
  hubClient?: Pick<HubClient, "api">
  readSource?: import("@/shared/imports").ReadSourceChat
  connecting?: boolean
}) {
  const [desktop, setDesktop] = useState(() => initialState ?? loadDesktop())
  const [live] = useState(createLiveTurns)
  const persistence = useMemo(() => storage && ({
    save: (state: DesktopState) => storage.save(live.snapshot(state)),
    expireChat: (state: DesktopState, id: string) => storage.expireChat(live.snapshot(state), id),
  }), [storage, live])
  const desktopRef = useRef(desktop)
  useLayoutEffect(() => { desktopRef.current = desktop }, [desktop])
  const { preferences, update: updatePreferences } = useWorkspacePreferences()
  const readPreferences = useReadPreferences()
  const { defaultMode, defaultModel, browserRemember } = preferences
  const [destination, setDestination] = useState<Destination>("home")
  const inHome = destination === "home"
  const settingsOpen = destination === "settings"
  const scratchpadsOpen = destination === "scratchpads"
  const appsOpen = destination === "apps"
  const [appsVisited, setAppsVisited] = useState(false)
  useEffect(() => { if (appsOpen) setAppsVisited(true) }, [appsOpen])
  const [settingsVisited, setSettingsVisited] = useState(false)
  if (settingsOpen && !settingsVisited) setSettingsVisited(true)
  const [scratchpadsProjectId, setScratchpadsProjectId] = useState<string>()
  const [openScratchpad, setOpenScratchpad] = useState<OpenScratchpadTarget>()
  const [settingsProjectId, setSettingsProjectId] = useState<string>()
  const [settingsHost, setSettingsHost] = useState<{ id: string; nonce: number }>()
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("general")
  const [themeSheet, setThemeSheet] = useState(false)
  const [selection, setSelection] = useState<{ projectId?: string; chatId?: string; computer: WorkspaceComputer }>()
  const [computerRows, setComputerRows] = useState<{ projectId: string; rows: WorkspaceComputer[] }>()
  const [searchOpen, setSearchOpen] = useState(false)
  const [splitSearch, setSplitSearch] = useState(false)
  const [split, setSplit] = useSplitView()
  const [splitDelegations, setSplitDelegations] = useState<Record<string, { tabs: string[]; active?: string }>>({})
  const [splitFeedback, setSplitFeedback] = useState("")
  const [claimedSplitId, setClaimedSplitId] = useState<string>()
  const splitRequest = useRef(0)
  const selectRequest = useRef(0)
  const [workspaceWidth, setWorkspaceWidth] = useState(0)
  const settingsReturnFocus = useRef<HTMLElement>(null)
  const searchReturnFocus = useRef<HTMLElement>(null)
  const searchOpenedSettings = useRef(false)
  const chatReturnFocus = useRef<HTMLElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const desktopRoot = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const main = mainRef.current
    if (!main || !inHome || !split) return
    const measure = () => setWorkspaceWidth(main.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(main)
    return () => observer.disconnect()
  }, [inHome, split])
  const rightSidebarToggle = useRef<HTMLButtonElement>(null)
  const [chatDialog, setChatDialog] = useState<{ kind: "rename" | "delete"; projectId: string; id: string; title: string }>()
  const [removeWorktree, setRemoveWorktree] = useState(true)
  const [chatDialogError, setChatDialogError] = useState("")
  const [deletingChat, setDeletingChat] = useState(false)
  const [chatName, setChatName] = useState("")
  const [projectDialog, setProjectDialog] = useState<{ action: "rename" | "folders" | "delete"; projectId: string; trigger: HTMLElement }>()
  const [folderRefresh, setFolderRefresh] = useState(0)
  const projectSave = useRef<{ next: Project; previous?: Project; resolve: () => void; reject: (error: unknown) => void }>(undefined)
  const projectReturnFocus = useRef<HTMLElement>(null)
  const [folderDialog, setFolderDialog] = useState<{ initialFolder?: string } | undefined>(initialFolder ? { initialFolder } : undefined)
  const opening = Boolean(folderDialog)
  const [folderError, setFolderError] = useState("")
  const [storageError, setStorageError] = useState("")
  const [incomingChat, setIncomingChat] = useState<ChatWindowRequest | undefined>(() => initialChatId ? { select: initialChatId } : undefined)
  const [confirmChat, setConfirmChat] = useState<ChatWindowRequest>()
  // Commit the incoming revision before a pending autosave can use the previous project list.
  useEffect(() => storage?.watchWorkspace?.(() => desktopRef.current, next => flushSync(() => setDesktop(next)), setStorageError, setIncomingChat), [storage])
  const [cleanupError, setCleanupError] = useState(false)
  usePublishNotices("desktop-workspace", [
    ...folderError ? [{ id: "workspace-project", tone: "error" as const, text: `Couldn’t open the project. ${folderError}`, dismiss: () => setFolderError("") }] : [],
    ...storageError ? [{ id: "workspace-storage", tone: "error" as const, text: storageError, dismiss: () => setStorageError("") }] : [],
    ...cleanupError ? [{
      id: "workspace-cleanup", tone: "warning" as const,
      text: "Couldn’t close a workspace pane. Restart Helios to close any remaining preview or terminal.",
      dismiss: () => setCleanupError(false),
    }] : [],
  ])
  const [loadingReview, setLoadingReview] = useState(false)
  const [backgroundLaunch, setBackgroundLaunch] = useState<{ projectId: string; chatId: string; title: string }>()
  useEffect(() => {
    if (!backgroundLaunch) return
    const timer = window.setTimeout(() => setBackgroundLaunch(undefined), 6000)
    return () => window.clearTimeout(timer)
  }, [backgroundLaunch])
  const expiringChats = useRef(new Set<string>())
  const inflight = useRef(new Map<string, AbortController>())
  const [running, setRunning] = useState<ReadonlySet<string>>(new Set())
  const [runThreads, setRunThreads] = useState<ReadonlySet<string>>(new Set())
  const pendingApprovals = useContext(PendingApprovals)
  const chatWindows = useChatWindows({ desktopRef, setDesktop, persistence, onError: setStorageError, request: setIncomingChat })
  const { ensureHistory, loadOlder, loadComplete, getChat, isLoading } = useChatHistory(desktop, setDesktop, runner)
  const historyControls = useMemo(() => ({ ensureHistory, loadOlder, loadComplete, viewVisible: inHome }), [ensureHistory, loadOlder, loadComplete, inHome])
  const recentHistory = useRef<string[]>([])
  const runtimeSnapshot = useRef<import("@/shared/runtime").RunView[]>([])
  const runtimeReceiver = useRef<(runs: import("@/shared/runtime").RunView[]) => void>(undefined)
  const runHistoryRequests = useRef(new Set<string>())
  const mountedAt = useRef(Date.now())
  const seenDelegations = useRef(new Set<string>())
  const requestRunHistory = useCallback((id: string) => {
    if (runHistoryRequests.current.has(id)) return
    runHistoryRequests.current.add(id)
    void ensureHistory(id).then(() => {
      runHistoryRequests.current.delete(id)
      runtimeReceiver.current?.(runtimeSnapshot.current)
    }).catch(error => { runHistoryRequests.current.delete(id); setStorageError(String(error)) })
  }, [ensureHistory])

  useEffect(() => {
    let previousTasks: readonly DelegationView[] | undefined
    const receive = (runs: import("@/shared/runtime").RunView[]) => {
      const previous = runtimeSnapshot.current
      runtimeSnapshot.current = runs
      const tasks = runner?.delegations?.views() ?? emptyDelegations
      // A history load replays the same snapshot to merge newly loaded turns.
      // Admission, settlement, delegation changes and mixed batches also use the full merge.
      const sameTasks = tasks === previousTasks || (!tasks.length && previousTasks?.length === 0)
      const streaming = runs !== previous && sameTasks && runs.length === previous.length &&
        runs.every((run, index) => {
          const prior = previous[index]
          return run === prior || (run.id === prior.id && run.threadId === prior.threadId && run.assignmentId === prior.assignmentId && run.state === prior.state &&
            (run.state === "starting" || run.state === "running") && run.turn && live.publish(prior.turn, run.turn))
        })
      previousTasks = tasks
      if (streaming) return
      const byThread = runsByThread(runs)
      const nextRunning = new Set(runs.filter(r => !r.assignmentId && activeRun(r.state)).map(r => r.threadId))
      setRunning(current => current.size === nextRunning.size && [...nextRunning].every(id => current.has(id)) ? current : nextRunning)
      setRunThreads(current => current.size === byThread.size && [...byThread.keys()].every(id => current.has(id)) ? current : new Set(byThread.keys()))
      // A follow-up can move a delegated chat to another model. Settings chosen in the chat after that stay.
      const followUps = new Map<string, DelegationView>()
      for (const task of tasks) {
        if (seenDelegations.current.has(task.id)) continue
        seenDelegations.current.add(task.id)
        if ((task.child.updatedAt ?? 0) > mountedAt.current) followUps.set(task.child.id, task)
      }
      const needsHistory = new Set(runs.filter(run => activeRun(run.state)).map(run => run.threadId))
      for (const task of tasks) if (delegationWait(task) === "held") {
        needsHistory.add(task.parentThreadId)
        needsHistory.add(task.child.id)
      }
      const heldRuns = new Set(tasks.filter(task => delegationWait(task) === "held").flatMap(task => [task.id, task.parentRunId]))
      for (const id of needsHistory) if (getChat(id)?.history === "none" && !getChat(id)?.historyError) requestRunHistory(id)
      setDesktop(state => {
        let changed = false
        const projects = state.projects.map(project => {
          const sessions = [...project.sessions]
          for (const task of tasks) {
            if (project.sessions.some(chat => chat.id === task.parentThreadId) && !sessions.some(chat => chat.id === task.child.id)) {
              sessions.push({ ...task.child, draft: "" })
              changed = true
            }
          }
          return { ...project, sessions: sessions.map(saved => {
            const followUp = followUps.get(saved.id)
            const session = followUp ? withDelegatedSettings(saved, followUp.child) : saved
            if (session !== saved) changed = true
            // A settled run without its turn is already in the chat history.
            const updates = byThread.get(session.id)?.filter((run): run is typeof run & { turn: NonNullable<typeof run.turn> } => run.turn !== undefined)
            if (!updates?.length || session.history === "none") return session
            const turns = [...session.turns]
            const positions = new Map(turns.map((turn, index) => [turn.id, index]))
            const lastStarted = turns.at(-1)?.startedAt
            const added: typeof updates = []
            const applied: typeof updates = []
            for (const run of updates) {
              const index = positions.get(run.id)
              if (index !== undefined) { turns[index] = run.turn; applied.push(run); continue }
              const newer = run.turn.startedAt !== undefined && (lastStarted === undefined ? !turns.length || session.history !== "partial" : run.turn.startedAt > lastStarted)
              if (activeRun(run.state) || heldRuns.has(run.id) || newer) added.push(run)
            }
            added.sort((a, b) => a.sequence - b.sequence)
            for (const run of added) { turns.push(run.turn); applied.push(run) }
            const latest = applied.at(-1)
            const planId = latest?.turn.implementationPlanId
            const lastTurn: Turn | undefined = session.turns.at(-1)
            const enterAgent = planId && latest?.modelId === session.modelId && (!session.agentMode || session.agentMode === "plan") &&
              !lastTurn?.pendingAdmission && session.turns.find(turn => turn.id === latest.id)?.implementationPlanId !== planId
            // Run turns keep their object identity until the hub reports a newer sequence, so a reference check replaces serializing every transcript.
            if (!enterAgent && turns.length === session.turns.length && turns.every((turn, index) => turn === session.turns[index])) return session
            changed = true
            return withNativeTitle(enterAgent ? { ...session, turns, mode: "build" as const, agentMode: latest.agentMode } : { ...session, turns }, session.turns)
          }) }
        })
        return changed ? { ...state, projects } : state
      })
    }
    runtimeReceiver.current = receive
    const unsubscribe = runner?.subscribe?.(receive)
    return () => { runtimeReceiver.current = undefined; unsubscribe?.() }
  }, [runner, requestRunHistory, getChat, live])

  const [followingComputer, setFollowingComputer] = useState<{ key: string; target?: WorkspaceComputer; error?: string }>()
  const registeredProjects = useMemo(() => desktop.projects.filter(projectVisible), [desktop.projects])
  const dialogProject = registeredProjects.find(p => projectKey(p) === projectDialog?.projectId)
  const projectHasDetachedChat = dialogProject?.sessions.some(chat => chatWindows.moved.has(chat.id))
  const project = registeredProjects.find(item => projectKey(item) === desktop.projectId)
  const chatProject = useMemo(() => project && {
    ...project, sessions: project.sessions.filter(chatVisible),
  }, [project])
  const directory = project?.directory
  const projectId = project && projectKey(project)
  useEffect(() => { setSplitFeedback("") }, [projectId])
  const recordedHost = project?.hostId ?? "local"
  const additionalFolders = project?.folders
  const projectFolders = useMemo(() => directory
    ? [{ hostId: recordedHost, directory }, ...additionalFolders ?? []].sort(compareProjectFolders) : [], [directory, recordedHost, additionalFolders])
  const rows = computerRows?.projectId === projectId ? computerRows?.rows : undefined
  const delegations = runner?.delegations?.views() ?? emptyDelegations
  const computerName = useCallback((id: string) => id === "local" ? "This computer" : runner?.computerName?.(id) ?? id, [runner])
  const ownsChat = (id: string) => {
    const ownerProject = desktop.projects.find(item => item.sessions.some(chat => chat.id === id))
    const chat = ownerProject?.sessions.find(item => item.id === id)
    const rootId = (ownerProject && chat ? workbenchParent(ownerProject, chat, delegations)?.id : undefined) ?? id
    return chatWindows.owns(rootId)
  }
  const { moveChat, switchingTo } = useChatMoves({
    runner, connecting, computerName, owns: ownsChat,
    title: id => getChat(id)?.title ?? "Chat",
    apply: move => {
      const owner = desktopRef.current.projects.find(item => item.sessions.some(chat => chat.id === move.threadId))
      if (!owner) return false
      updateSession(projectKey(owner), move.threadId, chat => ({ ...chat, modelId: move.modelId, participantId: undefined, agentMode: undefined, reasoningEffort: undefined, fast: undefined }))
      setSelection(current => current?.chatId === move.threadId ? undefined : current)
      if (preferences.sideChatComputers?.[move.threadId]) selectSideComputer(move.threadId)
      return true
    },
  })
  const activeChat = chatProject?.sessions.find(chat => chat.id === project?.active && !chatWindows.moved.has(chat.id))
  const visibleSelection = workbenchParent(chatProject, activeChat, delegations) ?? activeChat
  const drafting = Boolean(chatProject && (desktop.draftProjectId === projectId || !chatProject.sessions.length ||
    (project?.active && !visibleSelection)))
  const savedDraft = projectId ? desktop.newDrafts?.[projectId] : undefined
  // The hub continues whatever chat owns an id, so a saved draft whose id already belongs to a chat or its recorded runs (even a deleted one) needs a new id.
  const draftIdTaken = Boolean(savedDraft && (runThreads.has(savedDraft.id) || desktop.projects.some(item => item.sessions.some(chat => chat.id === savedDraft.id))))
  const selectedSession = drafting ? undefined : visibleSelection
  const chatWorktree = selectedSession && runner?.chatWorktree?.(selectedSession.id)
  const chosen = selection?.projectId === projectId && selection?.chatId === selectedSession?.id ? selection?.computer : undefined
  const follow = Boolean(selectedSession && runner?.computerFor && (chatWorktree || (!chosen &&
    (selectedSession.participantId || summaryOf(selectedSession).lastTurn?.participantId || selectedSession.importInfo))))
  const preferredModel = (drafting ? savedDraft?.modelId : visibleSelection?.modelId) ?? defaultModel
  const preferredHost = preferredModel ? accountDevice(preferredModel.split("/")[0])?.hostId ?? "local" : undefined
  const foldersForSelection = useMemo(() => [
    ...projectFolders,
    ...(rows ?? []).flatMap(row => (row.folders ?? []).map(directory => ({ hostId: row.id, directory }))),
  ].sort(compareProjectFolders), [projectFolders, rows])
  const defaultFolder = foldersForSelection.find(folder => folder.hostId === preferredHost) ??
    foldersForSelection.find(folder => folder.hostId === "local" || rows?.some(row => row.id === folder.hostId && row.available)) ??
    foldersForSelection[0]
  const selectedHostId = follow ? undefined : chosen?.id ?? defaultFolder?.hostId
  useEffect(() => {
    if (!projectId || !runner?.computers) return
    let cancelled = false
    const remoteHost = selectedHostId && selectedHostId !== "local" ? selectedHostId : undefined
    void runner.computers(projectId, remoteHost).then(rows => {
      if (!cancelled) setComputerRows({ projectId, rows })
    }).catch(error => { if (!cancelled) setFolderError(String(error)) })
    return () => { cancelled = true }
  }, [runner, projectId, projectFolders, folderRefresh, selectedHostId])
  const checkoutComputer = useMemo<WorkspaceComputer | undefined>(() => {
    if (!selectedHostId || !directory) return
    const row = rows?.find(computer => computer.id === selectedHostId) ?? chosen
    const local = selectedHostId === "local"
    const registered = projectFolders.filter(folder => folder.hostId === selectedHostId).map(folder => folder.directory)
    const folders = local ? registered : [...new Set([...registered, ...row?.folders ?? []])]
    // A chat that started in its own worktree keeps working there; its source folder stays the registered project folder.
    const ownCheckout = chatWorktree?.state === "ready" && chatWorktree.computerId === selectedHostId ? chatWorktree : undefined
    const recent = visibleSelection && !drafting && runner?.lastCheckout?.(visibleSelection.id, selectedHostId, folders)
    const primary = recordedHost === selectedHostId ? directory : undefined
    const folder = (ownCheckout && folders.find(path => path === ownCheckout.checkout)) || recent || [primary, row?.directory].find(path => path && folders.includes(path)) || folders[0]
    const available = (row?.available ?? local) && !!folder && folders.includes(folder)
    const filesAvailable = (row?.filesAvailable ?? row?.available ?? local) && !!folder && folders.includes(folder)
    return { id: selectedHostId, kind: local ? "local" : "device", name: row?.name ?? (local ? "This computer" : runner?.computerName?.(selectedHostId) ?? selectedHostId),
      directory: ownCheckout?.directory ?? folder ?? "", projectFolder: folder, projectDirectory: directory, projectId, folders,
      available, filesAvailable, readiness: row?.readiness }
  }, [rows, chosen, selectedHostId, directory, projectId, projectFolders, runner, visibleSelection, drafting, recordedHost, chatWorktree?.state, chatWorktree?.directory])
  const draftId = useMemo(uid, [projectId, project?.active])
  const compatibleDefault = runner?.models?.some(model => model.id === defaultModel &&
    modelRunsOn(model.id, selectedHostId ?? "local")) ? defaultModel : undefined
  const draft = drafting && projectId ? savedDraft ?? newSessionDraft(draftId, {
    mode: project?.defaultMode ?? defaultMode, modelId: project?.agentDefaults?.[selectedHostId ?? "local"] ?? compatibleDefault,
  }) : undefined
  useEffect(() => {
    if (!projectId || !draftIdTaken) return
    setDesktop(state => {
      const saved = state.newDrafts?.[projectId]
      return saved ? { ...state, newDrafts: { ...state.newDrafts, [projectId]: { ...saved, id: uid() } } } : state
    })
  }, [projectId, draftIdTaken])
  const visibleChatId = selectedSession?.id

  const delegationByChild = useMemo(() => new Map(delegations.map(task => [task.child.id, task])), [delegations])
  const workingChats = useMemo(() => {
    const next = new Set(running)
    for (const task of delegations) {
      const request = pendingApprovals.get(task.child.id)
      if (delegationWait(task) === "waiting" && (!request || request.sending)) next.add(task.parentThreadId)
    }
    return next
  }, [running, delegations, pendingApprovals])
  const sidebarProjects = useMemo(() => registeredProjects.map(item => ({
    ...item,
    sessions: item.sessions.flatMap(chat => {
      if (!chatVisible(chat)) return []
      const parentThreadId = delegationByChild.get(chat.id)?.parentThreadId
      if (parentThreadId) return item.sessions.some(parent => parent.id === parentThreadId && chatVisible(parent)) ? [{ ...chat, parentThreadId }] : []
      return /^delegate-[0-9a-f]{40}$/.test(chat.id) ? [] : [chat]
    }),
  })), [registeredProjects, delegationByChild])
  const source = useSourceChat(selectedSession, readSource, selectedSession?.history !== "none" && selectedSession?.history !== "partial")
  const session = source.session ?? draft
  const relatedChats = useMemo(() => session?.id ? chatProject?.sessions.filter(item => workbenchParent(chatProject, item, delegations)?.id === session.id) ?? [] : [], [chatProject, session?.id, delegations])
  const activeId = session?.id
  const tabs = session ? workbenchTabs(session, relatedChats) : []
  const hasWorkbenchTabs = tabs.length > 0
  function canSplit(chat: Session, _owner: Project) {
    return Boolean(visibleChatId && chatVisible(chat) &&
      !preferences.archivedChats.includes(chat.id) && !chat.parentThreadId && !chat.importInfo?.parentNativeId &&
      !delegationByChild.has(chat.id) && !chat.id.startsWith("delegate-"))
  }
  function projectFoldersOf(item?: Project) {
    if (!item?.directory) return []
    return [{ hostId: item.hostId ?? "local", directory: item.directory }, ...item.folders ?? []].sort(compareProjectFolders)
  }
  const splitProject = split ? registeredProjects.find(item => projectKey(item) === split.projectId) : undefined
  const splitProjectId = splitProject && projectKey(splitProject)
  const splitDirectory = splitProject?.directory
  const splitFolders = useMemo(() => projectFoldersOf(splitProject), [splitProject?.directory, splitProject?.hostId, splitProject?.folders])
  const splitCandidate = splitProject?.sessions.find(chat => chat.id === split?.secondaryId)
  const validSplitId = splitCandidate && splitProject && canSplit(splitCandidate, splitProject) && splitCandidate.id !== visibleChatId &&
    !chatWindows.moved.has(splitCandidate.id) ? splitCandidate.id : undefined
  const splitChat = validSplitId && claimedSplitId === validSplitId ? splitCandidate : undefined
  const splitVisible = Boolean(splitChat && workspaceWidth >= CHAT_PANE_MIN * 2 + 1)
  const splitSecondaryId = split?.secondaryId
  const syncChatWindow = chatWindows.sync
  const heldChats = useMemo(
    () => [visibleChatId, validSplitId].filter((id): id is string => Boolean(id)),
    [visibleChatId, validSplitId],
  )
  const heldChatsRef = useRef(heldChats)
  const previousHeldRef = useRef<readonly string[]>(heldChats)
  heldChatsRef.current = heldChats
  useEffect(() => {
    if (projectId && project?.active && chatWindows.moved.has(project.active) && desktop.draftProjectId !== projectId) {
      setDesktop(state => state.projectId === projectId && state.draftProjectId !== projectId
        ? { ...state, draftProjectId: projectId } : state)
    }
  }, [projectId, project?.active, chatWindows.moved, desktop.draftProjectId])
  useEffect(() => {
    if (connecting) return
    if (splitSecondaryId && splitSecondaryId !== validSplitId) {
      setSplit(undefined)
      return
    }
    const released = previousHeldRef.current.some(id => !heldChats.includes(id))
    previousHeldRef.current = heldChats
    let current = true
    const sync = (flush: boolean) => {
      const prepare = flush && persistence ? persistence.save(desktopRef.current).catch(() => {}) : Promise.resolve()
      void prepare.then(() => current ? syncChatWindow(heldChats) : undefined).then(conflicts => {
        if (!current || !conflicts) return
        const conflictSet = new Set(conflicts)
        if (visibleChatId && conflictSet.has(visibleChatId)) {
          setDesktop(state => ({ ...state, projects: state.projects.map(project => closeSession(project, visibleChatId)) }))
        }
        if (validSplitId) {
          if (conflictSet.has(validSplitId)) setSplit(undefined)
          else setClaimedSplitId(validSplitId)
        } else {
          setClaimedSplitId(previous => previous === undefined ? previous : undefined)
        }
      })
    }
    sync(released)
    const onFocus = () => sync(false)
    window.addEventListener("focus", onFocus)
    return () => {
      current = false
      window.removeEventListener("focus", onFocus)
    }
  }, [visibleChatId, validSplitId, splitSecondaryId, heldChats, connecting, persistence, setSplit, syncChatWindow])
  const splitFits = !splitVisible || workspaceWidth >= CHAT_PANE_MIN * 2 + 170
  const readSidePane = useCallback(() => isWorkbenchOpen(readPreferences(), activeId, hasWorkbenchTabs, splitFits), [activeId, hasWorkbenchTabs, readPreferences, splitFits])
  const splitBlocksWorkbench = usePreference(state => {
    if (!splitVisible || splitFits || !activeId || !hasWorkbenchTabs) return false
    return state.preferences.chatContextVisible?.[activeId] ?? state.preferences.contextVisible
  })
  const setWorkbenchVisible = useCallback((visible: boolean, id = activeId) => {
    if (!id) return
    updatePreferences(current => current.chatContextVisible?.[id] === visible
      ? current
      : { chatContextVisible: { ...current.chatContextVisible, [id]: visible } })
  }, [activeId, updatePreferences])
  const mac = navigator.platform.startsWith("Mac")
  const nativeOverlay = isTauri() && mac
  const pendingInput = useMemo(() => pendingChatInput(sidebarProjects, pendingApprovals, preferences.archivedChats), [sidebarProjects, pendingApprovals, preferences.archivedChats])
  const planDecisions = useMemo(() => {
    const decisions = new Set<string>()
    const planModels = new Set(runner?.models?.filter(model => model.capabilities?.readOnlyPlan).map(model => model.id))
    for (const owner of sidebarProjects) {
      for (const chat of owner.sessions) {
        if (preferences.archivedChats.includes(chat.id)) continue
        if (workingChats.has(chat.id)) continue
        const turn = summaryOf(chat).lastTurn
        if (turn?.hasProposedPlan && (!turn.providerKind || turn.providerKind === "codex") &&
          !turn.stopped && !turn.error && turn.id !== chat.dismissedPlanTurnId &&
          planModels.has(chat.modelId ?? turn.modelId ?? "")) {
          decisions.add(chat.id)
        }
      }
    }
    return decisions
  }, [sidebarProjects, workingChats, preferences.archivedChats, runner?.models])
  const { lifecycle, markCompleted } = useChatLifecycle(sidebarProjects)
  // The main window alone sets the Dock badge and sends notifications.
  useDesktopActivity(sidebarProjects, pendingInput, preferences, workingChats, connecting || Boolean(ownChatWindow), mac && !ownChatWindow)
  useEffect(() => {
    const open = (event: Event) => { const section = (event as CustomEvent<SettingsSection>).detail; setSettingsHost(undefined); setSettingsSection(section); setDestination("settings") }
    window.addEventListener("helios:open-settings", open)
    return () => window.removeEventListener("helios:open-settings", open)
  }, [])
  useUsageAlerts(ownChatWindow ? undefined : runner?.usage, () => { setSettingsSection("usage"); setDestination("settings") })
  const scratchpads = useProjectScratchpads(projectId, runner)
  const effectiveScratchpadsProjectId = (scratchpadsProjectId && registeredProjects.some(item => projectKey(item) === scratchpadsProjectId))
    ? scratchpadsProjectId
    : projectId ?? (registeredProjects[0] ? projectKey(registeredProjects[0]) : undefined)
  const scratchpadsProject = registeredProjects.find(item => projectKey(item) === effectiveScratchpadsProjectId)
  const { chats: chatTerminals, edit: editTerminalTabs, forget: forgetTerminals, reveal: revealTerminal, remove: removeTerminal } = useTerminalTabs(activeId, setStorageError)
  const terminalTabs = activeId ? chatTerminals[activeId] : undefined
  const terminal = Boolean(terminalTabs?.visible)
  const inheritedWorkspace = useWorkspaceAccess()
  const localFolder = checkoutComputer?.kind === "local" ? checkoutComputer.projectFolder : undefined
  const offlineWorkspace = useMemo(() => localFolder && directory && localFolder !== directory
    ? localFolderAccess(inheritedWorkspace, directory, localFolder) : undefined, [inheritedWorkspace, directory, localFolder])
  const mainDelegation = session && delegationByChild.get(session.id)
  const activeTab = session && activeWorkbenchTab(session, tabs)
  const activeView = tabs.find(tab => tab.id === activeTab)
  const activeSideChatId = activeView?.kind === "side-chat" ? activeView.chatId : undefined
  const visibleSideChatId = usePreference(state => activeSideChatId && isWorkbenchOpen(state.preferences, activeId, hasWorkbenchTabs, splitFits) ? activeSideChatId : undefined)
  function delegatedTabs(owner: Project | undefined, parentId: string | undefined) {
    const state = splitVisible && parentId ? splitDelegations[parentId] : undefined
    return (state?.tabs ?? []).flatMap(id => {
      const chat = owner?.sessions.find(item => item.id === id)
      return chat && chatVisible(chat) && delegationByChild.has(id) ? [chat] : []
    })
  }
  const primaryDelegationTabs = delegatedTabs(chatProject, activeId)
  const secondaryDelegationTabs = delegatedTabs(splitProject, splitChat?.id)
  const primaryChild = primaryDelegationTabs.find(chat => activeId && chat.id === splitDelegations[activeId]?.active)
  const secondaryChild = secondaryDelegationTabs.find(chat => splitChat && chat.id === splitDelegations[splitChat.id]?.active)
  const hiddenDelegations = delegations.filter(task => task.child.id !== visibleSideChatId && task.child.id !== primaryChild?.id && relatedChats.some(chat => chat.id === task.child.id))
  const changesTab = tabs.find((tab): tab is Extract<WorkbenchTab, { kind: "panel"; id: "changes" }> => tab.kind === "panel" && tab.id === "changes")
  const targetPaneChatId = activeSideChatId ?? changesTab?.chatId
  const paneChatId = usePreference(state => targetPaneChatId && isWorkbenchOpen(state.preferences, activeId, hasWorkbenchTabs, splitFits) ? targetPaneChatId : undefined)
  const paneMatch = paneChatId ? (() => {
    const local = chatProject?.sessions.find(chat => chat.id === paneChatId)
    if (local && chatProject) return { project: chatProject, chat: local }
    for (const item of registeredProjects) {
      const found = item.sessions.find(chat => chat.id === paneChatId && chatVisible(chat))
      if (found) return { project: item, chat: found }
    }
  })() : undefined
  const paneChat = paneMatch?.chat
  const paneProject = paneMatch?.project
  const paneProjectId = paneProject && projectKey(paneProject)
  const paneDirectory = paneProject?.directory
  const paneFolders = useMemo(() => projectFoldersOf(paneProject), [paneProject?.directory, paneProject?.hostId, paneProject?.folders])
  const splitHost = splitChat && preferences.sideChatComputers?.[splitChat.id]
  const splitRoute = useSideChatRoute({ chat: splitChat, runner, projectId: splitProjectId, directory: splitDirectory, projectFolders: splitFolders, selectedHost: splitHost })
  const splitComputer = splitRoute.computer
  const primaryChildRoute = useSideChatRoute({ chat: primaryChild, runner, projectId, directory, projectFolders,
    delegatedDirectory: primaryChild && delegationByChild.get(primaryChild.id)?.directory })
  const secondaryChildRoute = useSideChatRoute({ chat: secondaryChild, runner, projectId: splitProjectId, directory: splitDirectory, projectFolders: splitFolders,
    delegatedDirectory: secondaryChild && delegationByChild.get(secondaryChild.id)?.directory })
  const primaryChildSource = useSourceChat(primaryChild, readSource, primaryChild?.history !== "none" && primaryChild?.history !== "partial")
  const secondaryChildSource = useSourceChat(secondaryChild, readSource, secondaryChild?.history !== "none" && secondaryChild?.history !== "partial")
  useEffect(() => {
    const ids = new Set(running)
    for (const task of delegations) if (delegationWait(task) === "held") { ids.add(task.parentThreadId); ids.add(task.child.id) }
    for (const id of ids) if (getChat(id)?.history === "none" && !getChat(id)?.historyError) requestRunHistory(id)
  }, [desktop.projects, running, delegations, getChat, requestRunHistory])
  useEffect(() => {
    for (const chat of [selectedSession, paneChat, splitChat, primaryChild, secondaryChild]) if (chat?.history === "none" && !chat.historyError) {
      void ensureHistory(chat.id).catch(error => setStorageError(String(error)))
    }
  }, [selectedSession, paneChat, splitChat, primaryChild, secondaryChild, ensureHistory])
  useEffect(() => {
    if (!runner?.readThreadPage || !runner.forgetThreadHistory) return
    for (const id of [activeId, paneChat?.id, primaryChild?.id, secondaryChild?.id]) if (id) {
      recentHistory.current = [id, ...recentHistory.current.filter(item => item !== id)].slice(0, 8)
    }
    const keep = new Set([...recentHistory.current, ...relatedChats.map(chat => chat.id), ...running])
    if (activeId) keep.add(activeId)
    if (splitChat) keep.add(splitChat.id)
    for (const item of queuedRuns) keep.add(item.threadId)
    for (const task of delegations) if (delegationWait(task)) { keep.add(task.parentThreadId); keep.add(task.child.id) }
    const candidates = new Map(desktop.projects.flatMap(project => project.sessions.flatMap(chat => {
      if (chat.history === "none" || keep.has(chat.id) || chat.queued || inflight.current.has(chat.id) || isLoading(chat.id) || chat.turns.some(turn => turn.pendingAdmission)) return []
      // Partial histories contain only hub pages and run updates; local sends first load the complete history.
      if (chat.history !== "partial" && !runner?.canUnloadThreadHistory?.(chat.id, chat.turns)) return []
      return [[chat.id, chat.turns] as const]
    })))
    if (!candidates.size) return
    for (const id of candidates.keys()) runner.forgetThreadHistory(id)
    const lighter = runner.releaseRunTurns?.(candidates.keys())
    if (lighter) runtimeSnapshot.current = lighter
    setDesktop(state => {
      const project = state.projects.find(project => projectKey(project) === state.projectId)
      const tasks = runner.delegations?.views() ?? []
      const selected = project?.sessions.find(chat => chat.id === project.active)
      const current = workbenchParent(project, selected, tasks) ?? selected
      const family = new Set(project?.sessions.filter(chat => chat.id === current?.id || workbenchParent(project, chat, tasks)?.id === current?.id).map(chat => chat.id) ?? [])
      const live = new Set(runtimeSnapshot.current.filter(run => activeRun(run.state)).map(run => run.threadId))
      for (const task of tasks) if (delegationWait(task)) { live.add(task.parentThreadId); live.add(task.child.id) }
      return { ...state, projects: state.projects.map(project => ({ ...project, sessions: project.sessions.map(chat => {
        if (candidates.get(chat.id) !== chat.turns || family.has(chat.id) || chat.queued || live.has(chat.id) || inflight.current.has(chat.id) || isLoading(chat.id)) return chat
        const run = runner.lastChatRun?.(chat.id)
        return { ...chat, summary: { ...summaryOf(chat), computerId: run?.hostId ?? chat.summary?.computerId,
          directory: run?.directory ?? chat.summary?.directory, runBranch: run?.branch ?? chat.summary?.runBranch },
          turns: [], history: "none" as const, historyBefore: undefined, historyPageToken: undefined, historyError: undefined }
      }) })) }
    })
  }, [activeId, paneChat?.id, splitChat?.id, primaryChild?.id, secondaryChild?.id, desktop.projects, running, queuedRuns, relatedChats, delegations, runner, isLoading])
  useEffect(() => {
    for (const chat of [selectedSession, paneChat, splitChat]) if (chat?.importInfo && (chat.history === "none" || chat.history === "partial")) {
      void loadComplete(chat.id).catch(error => setStorageError(String(error)))
    }
  }, [selectedSession?.id, selectedSession?.history, paneChat?.id, paneChat?.history, splitChat?.id, splitChat?.history, loadComplete])
  const paneDelegation = paneChat && delegationByChild.get(paneChat.id)
  const paneHost = paneChat && preferences.sideChatComputers?.[paneChat.id]
  const reviewInSplit = paneChat?.id != null && paneChat.id === splitChat?.id
  const workbenchRoute = useSideChatRoute({ chat: reviewInSplit ? undefined : paneChat, runner,
    projectId: paneProjectId, directory: paneDirectory, projectFolders: paneFolders,
    selectedHost: paneHost, delegatedDirectory: paneDelegation?.directory })
  const paneRoute = reviewInSplit ? splitRoute : workbenchRoute
  useEffect(() => {
    if (settingsOpen || !settingsHost) return
    setSettingsHost(undefined)
    setFolderRefresh(value => value + 1)
    if (splitRoute.computer?.id === settingsHost.id) splitRoute.retry()
    if (workbenchRoute.computer?.id === settingsHost.id) workbenchRoute.retry()
  }, [settingsOpen, settingsHost])
  const [delegatedComputer, setDelegatedComputer] = useState<{ id: string; directory: string; computer?: WorkspaceComputer; error?: string }>()
  useEffect(() => {
    if (!mainDelegation || !directory || !runner?.computerFor) return
    let live = true
    void runner.computerFor(directory, mainDelegation.child.id, undefined, mainDelegation.child.modelId).then(target => {
      if (live) setDelegatedComputer({ id: mainDelegation.id, directory: mainDelegation.directory, computer: target })
    }).catch(error => { if (live) setDelegatedComputer({ id: mainDelegation.id, directory: mainDelegation.directory, error: String(error) }) })
    return () => { live = false }
  }, [mainDelegation?.id, mainDelegation?.directory, directory, runner])
  const childRoute = mainDelegation && delegatedComputer?.id === mainDelegation.id && delegatedComputer.directory === mainDelegation.directory ? delegatedComputer : undefined
  const childComputer = childRoute?.computer
  const computer: WorkspaceComputer | undefined = mainDelegation ? childComputer : checkoutComputer
  const parentParticipant = session?.participantId ?? (session && summaryOf(session).lastTurn?.participantId)
  const followedHost = directory && session ? runner?.remoteExecutionHost?.(directory, session.id, parentParticipant, session.modelId) : undefined
  // Changing the model re-resolves the followed computer, but the chat's last known one stays until the lookup settles,
  // so the checkouts and their Git trees (and the Changes list) don't reset to "Checking Git changes…" on every switch.
  const followKey = JSON.stringify([projectId, session?.id, parentParticipant, session?.modelId, (session && summaryOf(session).lastTurn?.id), followedHost])
  const followChat = JSON.stringify([projectId, session?.id, chatWorktree?.directory, chatWorktree?.computerId, chatWorktree?.state])
  useEffect(() => {
    if (computer) { setFollowingComputer(undefined); return }
    if (!directory || !selectedSession?.id || !runner?.computerFor) return
    let cancelled = false
    void runner.computerFor(directory, selectedSession.id, parentParticipant, session?.modelId).then(target => {
      if (!cancelled) setFollowingComputer({ key: followChat, target })
    }).catch(error => { if (!cancelled) setFollowingComputer({ key: followChat, error: String(error) }) })
    return () => { cancelled = true }
  }, [computer, directory, source.session?.id, session?.modelId, parentParticipant, followKey, followChat, folderRefresh, runner])
  const followedComputer = followingComputer?.key === followChat ? followingComputer : undefined
  const mainComputer = computer ?? followedComputer?.target
  const unavailableName = mainComputer?.available === false ? mainComputer.name : undefined
  const filesUnavailableName = mainComputer && (mainComputer.filesAvailable ?? mainComputer.available) === false ? mainComputer.name : undefined
  const unavailableWorkspace = useMemo<WorkspaceAccess | undefined>(() => {
    if (!filesUnavailableName) return
    const unavailable = async () => { throw new Error(`${filesUnavailableName} is unavailable. Reconnect it or select another registered folder.`) }
    return { id: `unavailable:${projectId}:${filesUnavailableName}`, remote: () => true, label: () => filesUnavailableName, invoke: unavailable, preview: unavailable }
  }, [projectId, filesUnavailableName])
  const workspace = unavailableWorkspace ?? runner?.workspaceFor?.(session?.id ?? "", parentParticipant, session?.modelId, mainComputer) ?? offlineWorkspace ?? inheritedWorkspace
  const viewedHost = mainComputer?.id ?? recordedHost
  const viewedFolder = mainComputer?.directory ?? (follow ? "" : directory ?? "")
  const checkouts = useMemo(() => {
    const folders = new Set([viewedFolder])
    if (viewedFolder) {
      for (const root of foldersForSelection) if (root.hostId === viewedHost) folders.add(root.directory)
    }
    return Array.from(folders, folder => {
      const root = { computerId: viewedHost, directory: folder }
      if (folder === viewedFolder || unavailableWorkspace) return { root, access: workspace }
      const target: WorkspaceComputer = { id: viewedHost, name: viewedHost, kind: viewedHost === "local" ? "local" : "device",
        directory: folder, projectFolder: folder, projectDirectory: directory, projectId, available: true }
      return { root, access: runner?.workspaceFor?.("", undefined, undefined, target) ?? inheritedWorkspace }
    })
  }, [foldersForSelection, viewedFolder, viewedHost, unavailableWorkspace, workspace, directory, projectId, runner, inheritedWorkspace])
  const allCheckouts = useMemo(() => {
    const combined = new Map(checkouts.map(checkout => [fileRootKey(checkout.root), checkout]))
    for (const checkout of [...paneRoute.checkouts, ...splitRoute.checkouts, ...primaryChildRoute.checkouts, ...secondaryChildRoute.checkouts]) {
      const key = fileRootKey(checkout.root)
      if (!combined.has(key)) combined.set(key, checkout)
    }
    return [...combined.values()]
  }, [checkouts, paneRoute.checkouts, splitRoute.checkouts, primaryChildRoute.checkouts, secondaryChildRoute.checkouts])
  const { trees: workingTrees } = useComputerWorkingTrees(allCheckouts)
  const trees = useMemo(() => workingTrees.slice(0, checkouts.length), [workingTrees, checkouts.length])
  const treeByRoot = useMemo(() => new Map(workingTrees.map(tree => [fileRootKey(tree.root), tree])), [workingTrees])
  const paneTrees = useMemo(() => paneRoute.checkouts.map(checkout => treeByRoot.get(fileRootKey(checkout.root))!), [paneRoute.checkouts, treeByRoot])
  const splitTrees = useMemo(() => splitRoute.checkouts.map(checkout => treeByRoot.get(fileRootKey(checkout.root))!), [splitRoute.checkouts, treeByRoot])
  const splitSource = useSourceChat(splitChat, readSource, splitChat?.history !== "none" && splitChat?.history !== "partial")
  const splitRootAccess = useCallback((root: FileRoot) => {
    const direct = [...splitRoute.checkouts, ...paneRoute.checkouts, ...primaryChildRoute.checkouts, ...secondaryChildRoute.checkouts].find(checkout => fileRootKey(checkout.root) === fileRootKey(root))?.access
    if (direct) return direct
    const owner = registeredProjects.find(item => projectFoldersOf(item).some(folder => folder.hostId === root.computerId && folder.directory === root.directory))
    return owner ? checkoutAccess(runner, root, owner.directory, projectKey(owner)) : undefined
  }, [paneRoute.checkouts, registeredProjects, runner, splitRoute.checkouts, primaryChildRoute.checkouts, secondaryChildRoute.checkouts])
  const workbenchSource = useSourceChat(reviewInSplit ? undefined : paneChat, readSource, paneChat?.history !== "none" && paneChat?.history !== "partial")
  const paneSource = reviewInSplit ? splitSource : workbenchSource
  const reviewChat = changesTab?.chatId && paneSource.session?.id === changesTab.chatId ? paneSource.session : undefined
  const commitSidebarWidth = useCallback((pixels: number) => {
    desktopRoot.current?.style.setProperty("--sidebar-width", `${pixels}px`)
  }, [])

  useEffect(() => {
    const keys = new Map<string, string[]>()
    for (const project of desktop.projects) if (project.id && (project.hostId ?? "local") === "local") {
      keys.set(project.directory, [...keys.get(project.directory) ?? [], project.id])
    }
    updatePreferences(current => {
      const next = [...new Set(current.expandedProjects.flatMap(key => keys.get(key) ?? key))]
      return next.length === current.expandedProjects.length && next.every((key, index) => key === current.expandedProjects[index])
        ? current : { expandedProjects: next }
    })
  }, [desktop.projects, updatePreferences])

  const openSettings = useCallback((section: SettingsSection = "general", hostId?: string) => {
    if (!settingsOpen && document.activeElement instanceof HTMLElement) settingsReturnFocus.current = document.activeElement
    setSettingsProjectId(undefined)
    setSettingsHost(hostId ? current => ({ id: hostId, nonce: (current?.nonce ?? 0) + 1 }) : undefined)
    setSettingsSection(section)
    setDestination("settings")
  }, [settingsOpen])

  const openDestination = useCallback((next: Destination) => {
    if (next === "settings") {
      openSettings(settingsSection)
      return
    }
    if (next === "scratchpads") {
      if (destination === "scratchpads" && openScratchpad) setOpenScratchpad(undefined)
      else if (!scratchpadsProjectId && projectId) setScratchpadsProjectId(projectId)
      setDestination("scratchpads")
      return
    }
    setDestination(next)
  }, [destination, openScratchpad, openSettings, projectId, scratchpadsProjectId, settingsSection])

  const currentNavEntry = useMemo<NavigationEntry>(() => {
    if (destination === "settings") return { destination: "settings", section: settingsSection, projectId: settingsProjectId }
    if (destination === "apps") return { destination: "apps" }
    if (destination === "scratchpads") {
      return {
        destination: "scratchpads",
        projectId: openScratchpad ? effectiveScratchpadsProjectId : undefined,
        scratchpadId: openScratchpad?.kind === "pad" ? openScratchpad.id : undefined,
        draftId: openScratchpad?.kind === "draft" ? openScratchpad.draftId : undefined,
      }
    }
    return { destination: "home", projectId, sessionId: drafting ? undefined : selectedSession?.id, drafting }
  }, [destination, settingsSection, settingsProjectId, effectiveScratchpadsProjectId, openScratchpad, projectId, selectedSession?.id, drafting])

  const restoreNavigation = useCallback((entry: NavigationEntry): boolean => {
    if (entry.destination === "settings") {
      setSettingsSection(entry.section)
      setSettingsProjectId(entry.projectId)
      setDestination("settings")
      return true
    }
    if (entry.destination === "apps") {
      setDestination("apps")
      return true
    }
    if (entry.destination === "scratchpads") {
      const targetProject = entry.projectId
        ? desktopRef.current.projects.find(item => projectKey(item) === entry.projectId && projectVisible(item))
        : undefined
      if (entry.projectId && !targetProject) return false
      if (entry.scratchpadId && !scratchpads.padsFor(entry.projectId).some(pad => pad.id === entry.scratchpadId)) return false
      if (entry.draftId && !scratchpads.draftsFor(entry.projectId).some(draft => draft.draftId === entry.draftId)) return false
      setScratchpadsProjectId(entry.projectId)
      if (entry.scratchpadId) {
        setOpenScratchpad({ kind: "pad", id: entry.scratchpadId })
      } else if (entry.draftId) {
        setOpenScratchpad({ kind: "draft", draftId: entry.draftId })
      } else {
        setOpenScratchpad(undefined)
      }
      setDestination("scratchpads")
      return true
    }
    const targetProject = entry.projectId
      ? desktopRef.current.projects.find(item => projectKey(item) === entry.projectId && projectVisible(item))
      : undefined
    if (entry.projectId && !targetProject) return false
    if (entry.drafting && entry.projectId) {
      setDesktop(state => ({ ...state, projectId: entry.projectId, draftProjectId: entry.projectId }))
      setDestination("home")
      return true
    }
    if (entry.sessionId && targetProject) {
      const chat = targetProject.sessions.find(item => item.id === entry.sessionId && chatVisible(item))
      if (!chat) return false
      const ownerId = projectKey(targetProject)
      const parent = workbenchParent(targetProject, chat, delegations)
      if (chatWindows.isMoved(parent?.id ?? chat.id)) return false
      const openInWorkbench = parent && chatVisible(parent)
      // Start the read before rendering the new pane. The visibility effect shares this request.
      if (chat.history === "none" && !chat.historyError) void ensureHistory(chat.id).catch(error => setStorageError(String(error)))
      if (openInWorkbench) setWorkbenchVisible(true, parent.id)
      setDesktop(state => editProject({ ...state, projectId: ownerId, draftProjectId: undefined }, ownerId, current =>
        openInWorkbench ? openChat(current, chat.id, delegations) : openSession(current, chat.id)))
      setDestination("home")
      return true
    }
    if (entry.projectId) {
      setDesktop(state => ({ ...state, projectId: entry.projectId, draftProjectId: undefined }))
    }
    setDestination("home")
    return true
  }, [delegations, scratchpads, setWorkbenchVisible, ensureHistory, chatWindows.isMoved])

  const navHistory = useNavigationHistory(
    currentNavEntry,
    restoreNavigation,
    !connecting && !opening && !searchOpen && !chatDialog && !projectDialog,
  )

  const closeSettings = useCallback(() => {
    if (connecting) return
    if (!navHistory.goBack()) setDestination("home")
    requestAnimationFrame(() => {
      const trigger = settingsReturnFocus.current
      if (trigger?.isConnected) trigger.focus()
      else mainRef.current?.focus()
    })
  }, [connecting, navHistory])

  const openSearch = useCallback((forSplit = false) => {
    if (document.activeElement instanceof HTMLElement) searchReturnFocus.current = document.activeElement
    setSplitSearch(forSplit)
    setSearchOpen(true)
  }, [])

  const editCurrent = useCallback((update: SessionEdit) => {
    if (!projectId || !activeId) return
    const apply = (current: Session) => ({ ...current, ...(typeof update === "function" ? update(current) : update) })
    setDesktop(state => {
      const project = state.projects.find(project => projectKey(project) === projectId)
      if (!project) return state
      // A file upload can finish after the first send promotes its draft.
      if (!draft || project.sessions.some(chat => chat.id === draft.id)) {
        return editProject(state, projectId, project => editSession(project, activeId, apply))
      }
      return { ...state, newDrafts: { ...state.newDrafts, [projectId]: apply(state.newDrafts?.[projectId] ?? draft) } }
    })
  }, [projectId, activeId, draft])

  const toggleWorkbench = useCallback(() => {
    const open = readSidePane()
    if (!open && splitVisible && !splitFits) {
      setSplitFeedback("Widen the window or close the split to show the right sidebar.")
      return
    }
    if (!open && !hasWorkbenchTabs) {
      const tab = localWeb ? { id: "files", kind: "panel" } as const : { id: uid(), kind: "browser" } as const
      editCurrent(current => openWorkbenchTab(current, tab))
    }
    setSplitFeedback("")
    setWorkbenchVisible(!open)
  }, [editCurrent, hasWorkbenchTabs, readSidePane, setWorkbenchVisible, splitFits, splitVisible])

  const openWorkbenchBrowser = useCallback(() => {
    if (localWeb || !activeId || connecting || !inHome || searchOpen || chatDialog || opening) return false
    if (document.querySelector('[data-slot="dialog-content"][data-state="open"], [role="listbox"][data-state="open"]')) return false
    const tab = { id: uid(), kind: "browser" } as const
    editCurrent(current => openWorkbenchTab(current, tab))
    setWorkbenchVisible(true)
    requestAnimationFrame(() => mainRef.current?.querySelector<HTMLButtonElement>('[data-slot="workbench-header"] [role="tab"][data-state="active"]')?.focus({ preventScroll: true }))
    return true
  }, [activeId, chatDialog, connecting, editCurrent, inHome, opening, searchOpen, setWorkbenchVisible])

  const openNewScratchpad = useCallback(() => {
    if (connecting || searchOpen || chatDialog || opening) return false
    if (scratchpadsOpen) {
      if (!effectiveScratchpadsProjectId) return false
      const created = scratchpads.createDraft(effectiveScratchpadsProjectId)
      if (!created) return false
      setOpenScratchpad({ kind: "draft", draftId: created.draftId })
      return true
    }
    if (!activeId || !projectId || !inHome) return false
    const created = scratchpads.createDraft(projectId)
    if (!created) return false
    editCurrent(current => openWorkbenchTab(current, { id: `scratchpad-draft:${created.draftId}`, kind: "scratchpad", draftId: created.draftId }))
    setWorkbenchVisible(true)
    requestAnimationFrame(() => mainRef.current?.querySelector<HTMLButtonElement>('[data-slot="workbench-header"] [role="tab"][data-state="active"]')?.focus({ preventScroll: true }))
    return true
  }, [activeId, projectId, connecting, inHome, scratchpadsOpen, effectiveScratchpadsProjectId, searchOpen, chatDialog, opening, scratchpads, editCurrent, setWorkbenchVisible])

  const addScratchpadToChat = useCallback((targetProjectId: string, padId: string) => {
    const targetProject = desktopRef.current.projects.find(item => projectKey(item) === targetProjectId)
    if (!targetProject) return
    const token = `@scratchpad:{${padId}} `
    const targetChatId = targetProject.active && targetProject.sessions.some(chat => chat.id === targetProject.active && chatVisible(chat))
      ? targetProject.active
      : undefined
    setDestination("home")
    if (targetChatId) {
      setDesktop(state => editProject({ ...state, projectId: targetProjectId, draftProjectId: undefined }, targetProjectId, current =>
        editSession(openSession(current, targetChatId), targetChatId, chat => ({
          ...chat,
          draft: chat.draft.trim() ? `${chat.draft.trimEnd()}\n\n${token}` : token,
        }))))
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const field = document.querySelector<HTMLElement>(`[data-chat-id="${CSS.escape(targetChatId)}"] [role="textbox"]`)
        field?.focus({ preventScroll: true })
      }))
    } else {
      setDesktop(state => {
        const existing = state.newDrafts?.[targetProjectId] ?? newSessionDraft(uid(), {
          mode: targetProject.defaultMode ?? defaultMode,
          modelId: targetProject.agentDefaults?.[selectedHostId ?? "local"] ?? compatibleDefault,
        })
        const draftText = existing.draft.trim() ? `${existing.draft.trimEnd()}\n\n${token}` : token
        return {
          ...state,
          projectId: targetProjectId,
          draftProjectId: targetProjectId,
          newDrafts: { ...state.newDrafts, [targetProjectId]: { ...existing, draft: draftText } },
        }
      })
      requestAnimationFrame(() => requestAnimationFrame(() => {
        mainRef.current?.querySelector<HTMLElement>('[data-slot="session-start"] [role="textbox"]')?.focus({ preventScroll: true })
      }))
    }
  }, [compatibleDefault, defaultMode, selectedHostId])

  const openScratchpadTab = useCallback((scratchpadId: string) => {
    if (!activeId) return
    editCurrent(current => openWorkbenchTab(current, { id: `scratchpad:${scratchpadId}`, kind: "scratchpad", scratchpadId }))
    setWorkbenchVisible(true)
  }, [activeId, editCurrent, setWorkbenchVisible])

  const scratchpadCatalog = useMemo(() => new Map(
    scratchpads.pads.map(pad => [pad.id, { id: pad.id, title: pad.title, updatedAt: pad.updatedAt, open: () => openScratchpadTab(pad.id) }]),
  ), [scratchpads.pads, openScratchpadTab])

  const removeScratchpadTabs = useCallback((targetProjectId: string, match: (tab: WorkbenchTab) => boolean) => {
    setDesktop(state => {
      let next = editProject(state, targetProjectId, current => ({
        ...current,
        sessions: current.sessions.map(item => {
          const targets = workbenchTabs(item).filter(match)
          return targets.length ? targets.reduce((acc, tab) => closeWorkbenchTab(acc, tab.id), item) : item
        }),
      }))
      const projectDraft = next.newDrafts?.[targetProjectId]
      if (projectDraft) {
        const targets = workbenchTabs(projectDraft).filter(match)
        if (targets.length) {
          next = {
            ...next,
            newDrafts: { ...next.newDrafts, [targetProjectId]: targets.reduce((acc, tab) => closeWorkbenchTab(acc, tab.id), projectDraft) },
          }
        }
      }
      return next
    })
  }, [])

  const toggleTerminal = useCallback(() => {
    if (!activeId) return
    if (projectId && draft) setDesktop(state => state.newDrafts?.[projectId] ? state :
      { ...state, newDrafts: { ...state.newDrafts, [projectId]: draft } })
    editTerminalTabs(current => ({ ...current, visible: !current.visible }))
  }, [activeId, projectId, draft, editTerminalTabs])

  useEffect(() => {
    const pending = projectSave.current
    const receipt = pending && desktop.projects.some(project => projectKey(project) === projectKey(pending.next) && project.folders === pending.next.folders) ? pending : undefined
    if (receipt) projectSave.current = undefined

    function save() {
      function saveDevice(hubConnected: boolean, hubError = "") {
        try {
          if (!receipt || !hubError) {
            if (ownChatWindow) saveChatWindowLayout(desktop, browserRemember)
            else saveDesktop(hubConnected ? desktop : live.snapshot(desktop), hubConnected, browserRemember)
          }
          setStorageError(hubError)
          if (!persistence) receipt?.resolve()
        } catch (error) {
          const deviceError = error instanceof DOMException && error.name === "QuotaExceededError"
            ? hubConnected ? "Chats are saved in the hub, but device storage is full. Reduce unsent drafts to save local drafts and layout."
              : hubError ? "The local recovery copy also exceeds the app’s storage limit."
              : "Device storage is full. Connect to the hub to save chats outside device storage."
            : `Couldn’t save the device workspace: ${String(error)}`
          setStorageError([hubError, deviceError].filter(Boolean).join(" "))
          if (!persistence) rollback(error)
        }
      }
      function rollback(error: unknown) {
        if (!receipt) return
        const { next, previous } = receipt
        const id = projectKey(next)
        setDesktop(state => ({ ...state, projects: previous ? state.projects.map(project =>
          projectKey(project) === id ? { ...project, registration: previous.registration, folders: previous.folders } : project
        ) : state.projects.filter(project => projectKey(project) !== id) }))
        receipt.reject(error)
      }
      if (persistence) void persistence.save(desktop).then(() => {
        saveDevice(true)
        receipt?.resolve()
      }, error => {
        saveDevice(false, String(error))
        rollback(error)
      })
      else saveDevice(false)
    }
    if (receipt) return save()
    // A busy stream must not keep deferring an edit already due to be saved.
    let pendingEdit = true
    let timer = window.setTimeout(() => { pendingEdit = false; save() }, 250)
    const unsubscribe = live.subscribe(() => {
      if (pendingEdit) return
      window.clearTimeout(timer)
      timer = window.setTimeout(save, 250)
    })
    window.addEventListener("pagehide", save, { once: true })
    return () => {
      unsubscribe()
      window.clearTimeout(timer)
      window.removeEventListener("pagehide", save)
    }
  }, [desktop, persistence, browserRemember, live])

  function saveProject(next: Project, previous?: Project) {
    return new Promise<void>((resolve, reject) => {
      projectSave.current = { next, previous, resolve: () => { setFolderRefresh(value => value + 1); resolve() }, reject }
      setDesktop(state => previous ? editProject(state, projectKey(previous), project => ({ ...project, registration: next.registration, folders: next.folders })) : { ...state, projects: [...state.projects, next] })
    })
  }

  const saveProjectFolders: SaveProjectFolders = (id, folders) => {
    const previous = desktop.projects.find(project => projectKey(project) === id)
    if (!previous) return Promise.reject(new Error("Open a registered project before adding folders"))
    return saveProject({ ...previous, folders }, previous)
  }

  const browse = useCallback(() => {
    if (connecting || opening) return
    if (document.activeElement instanceof HTMLElement) projectReturnFocus.current = document.activeElement
    setFolderError("")
    setFolderDialog({})
  }, [connecting, opening])

  async function registerProject(folders: ProjectFolder[], name: string, previous?: Project) {
    const [recorded, ...rest] = [...folders].sort(compareProjectFolders)
    if (!recorded) return
    if (rest.length > 64) throw new Error("A project can have up to 64 additional folders.")
    const next: Project = previous ? { ...previous, registration: "added" }
      : { ...recorded, id: uid(), workspaceId: uid(), registration: "added", name, folders: rest, sessions: [], tabs: [] }
    if (!previous || !projectVisible(previous)) await saveProject(next, previous)
    setSelection(undefined)
    setDesktop(state => ({ ...state, projectId: projectKey(next), draftProjectId: undefined }))
    setFolderDialog(undefined)
    setDestination("home")
  }

  const newSession = useCallback(() => {
    if (!projectId) return void browse()
    setDesktop(state => {
      const saved = state.newDrafts?.[projectId]
      return { ...state, draftProjectId: projectId, newDrafts: saved?.temporary
        ? { ...state.newDrafts, [projectId]: { ...saved, temporary: false } } : state.newDrafts }
    })
    setDestination("home")
    requestAnimationFrame(() => mainRef.current?.querySelector<HTMLElement>('[data-slot="session-start"] [role="textbox"]')?.focus())
  }, [browse, projectId])

  function runWorkspaceShortcut(id: WorkspaceShortcut, from: Element | null, previewFocused = false) {
    if (id === "navigateBack") {
      if (!mac && from?.closest('[data-slot="session-bottom-pane"]')) return false
      return navHistory.goBack()
    }
    if (id === "navigateForward") {
      if (!mac && from?.closest('[data-slot="session-bottom-pane"]')) return false
      return navHistory.goForward()
    }
    if (id === "splitView") {
      if (!inHome || !visibleChatId) return false
      if (split) closeSplit()
      else openSearch(true)
      return true
    }
    if (id === "focusPrimaryPane" || id === "focusSecondaryPane") return focusChatPane(id === "focusPrimaryPane" ? "primary" : "secondary")
    if (id === "focusNext") return cycleWorkspaceFocus(previewFocused ? document.querySelector('[data-slot="workbench"]') : from, 1)
    if (id === "attention") {
      const focusedChat = splitVisible && split?.activePane === "secondary" ? secondaryChild?.id ?? splitChat?.id : primaryChild?.id ?? activeId
      const current = pendingInput.findIndex(({ chat }) => chat.id === (visibleSideChatId ?? focusedChat))
      const next = pendingInput[(current + 1) % pendingInput.length]
      if (!next) return false
      void selectSession(next.chat.id, next.project).then(() => requestAnimationFrame(() => {
        // A full-screen workbench holds the main chat's composer in a second element with the same chat ID.
        const chats = [...mainRef.current?.querySelectorAll(`[data-chat-id="${CSS.escape(next.chat.id)}"]`) ?? []].filter(element => !element.closest("[inert]") && element.getClientRects().length)
        const requestSelector = `[data-approval-id="${CSS.escape(next.request.id)}"]`
        const chat = chats.find(element => element.querySelector(requestSelector)) ?? chats[0]
        const request = chat?.querySelector<HTMLElement>(requestSelector)
        const field = request?.querySelector<HTMLElement>('input:not([type="hidden"]), textarea')
        const focus = field ?? request ?? chat?.querySelector<HTMLElement>('[data-composer-position]')
        focus?.focus()
      }))
      return true
    }
    if (id === "theme") {
      setThemeSheet(true)
      return true
    }
    // Terminals own Ctrl+letter chords on non-Mac platforms, so only chat-wide actions remain available there.
    if (!inHome || !activeId || from?.closest('[data-slot="session-bottom-pane"]') && (!mac || id !== "files" && id !== "contents" && id !== "fullView")) return false
    if (id === "fullView") {
      // Full view applies to an open right sidebar; with it hidden, the shortcut opens the sidebar first.
      if (readSidePane()) window.dispatchEvent(new Event("helios-toggle-full-view"))
      else toggleWorkbench()
      return true
    }
    if (id === "find") return findInWorkspace(from, previewFocused)
    if (id === "model" || id === "computer" || id === "permissions") return openWorkspacePicker(from, id)
    setWorkbenchVisible(true)
    editCurrent(current => openWorkbenchTab(current, { kind: "panel", id: "files" }))
    requestAnimationFrame(() => document.querySelector("[data-project-search]")?.dispatchEvent(
      new CustomEvent("helios-project-search", { detail: id === "contents" }),
    ))
    return true
  }

  const readWorkspaceKey = useEffectEvent((id: WorkspaceShortcut) => shortcutKey(id, preferences.shortcuts))
  function historyIndentTarget(id: WorkspaceShortcut | undefined, from: Element | null, chord: string) {
    if ((id !== "navigateBack" && id !== "navigateForward") || chord !== workspaceShortcuts[id].key) return null
    return from?.closest('.cm-content[contenteditable="true"]')
  }
  const dispatchWorkspaceShortcut = useEffectEvent((id: WorkspaceShortcut | undefined, from: Element | null, previewFocused = false) => {
    if (!id || connecting || chatDialog || opening || searchOpen ||
      document.querySelector('[data-slot="dialog-content"][data-state="open"], [data-slot="thread-menu"], [data-slot="workspace-menu"], [data-slot="git-menu"], [role="listbox"][data-state="open"]')) return false
    return runWorkspaceShortcut(id, from, previewFocused)
  })

  useEffect(() => {
    document.addEventListener("focusin", rememberWorkspaceFocus)
    function onNativeShortcut(event: Event) {
      const detail = (event as CustomEvent<{ id: WorkspaceShortcut; preview: boolean }>).detail
      if (!detail || !workspaceShortcutIds.includes(detail.id)) return
      const target = document.activeElement
      if (target?.hasAttribute("data-shortcut-recording")) {
        target.dispatchEvent(new CustomEvent("helios-record-shortcut", { bubbles: true, detail: readWorkspaceKey(detail.id) }))
        return
      }
      const editor = !detail.preview && historyIndentTarget(detail.id, target, readWorkspaceKey(detail.id))
      if (editor) {
        const back = detail.id === "navigateBack"
        // AppKit consumed the key equivalent. Give CodeMirror its original shortcut locally.
        editor.dispatchEvent(new KeyboardEvent("keydown", {
          key: back ? "[" : "]", code: back ? "BracketLeft" : "BracketRight", metaKey: true, cancelable: true,
        }))
        event.preventDefault()
      } else if (dispatchWorkspaceShortcut(detail.id, target, detail.preview)) event.preventDefault()
    }
    window.addEventListener("helios-workspace-shortcut", onNativeShortcut)
    return () => {
      document.removeEventListener("focusin", rememberWorkspaceFocus)
      window.removeEventListener("helios-workspace-shortcut", onNativeShortcut)
    }
  }, [])

  useEffect(() => {
    if (!nativeOverlay) return
    const bindings = Object.fromEntries(workspaceShortcutIds.map(id => [id, macMenuShortcut(shortcutKey(id, preferences.shortcuts))]))
    void invoke("set_workspace_shortcuts", { bindings }).catch(console.error)
  }, [nativeOverlay, preferences.shortcuts])

  useEffect(() => {
    function browserShortcut(action: "address" | "refresh") {
      if (!readSidePane() || connecting || !inHome || chatDialog || searchOpen ||
          document.querySelector('[role="dialog"][data-state="open"], [role="listbox"][data-state="open"], [role="menu"][data-state="open"]')) return false
      const browser = mainRef.current?.querySelector('[data-slot="workbench-view"][data-state="active"] [data-slot="browser-address"]')
      if (action === "address") {
        const input = browser?.querySelector("input")
        if (!input) return false
        input.focus()
        input.select()
      } else {
        const refresh = browser?.querySelector<HTMLButtonElement>('[aria-label="Refresh"]:enabled')
        if (!refresh) return false
        refresh.click()
      }
      return true
    }
    function onShortcut(event: KeyboardEvent) {
      if (connecting) return
      if (chatDialog || event.defaultPrevented || event.repeat || event.isComposing) return
      const chord = eventShortcut(event, mac)
      const action = chord ? workspaceShortcutIds.find(id => shortcutKey(id, preferences.shortcuts) === chord) : undefined
      if (historyIndentTarget(action, document.activeElement, chord)) return
      if (dispatchWorkspaceShortcut(action, document.activeElement)) { event.preventDefault(); return }
      if (!event.metaKey && !event.ctrlKey) return
      const key = event.key.toLowerCase()
      if (!event.altKey && !event.shiftKey && key === "k" && searchOpen) {
        event.preventDefault()
        setSearchOpen(false)
        return
      }
      if (document.querySelector('[data-slot="dialog-content"][data-state="open"], [data-slot="thread-menu"], [data-slot="workspace-menu"], [data-slot="git-menu"], [role="listbox"][data-state="open"]')) return
      const command = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
      if (command && !event.altKey && !event.shiftKey && (key === "l" || key === "r") &&
          (mac || !document.activeElement?.closest('[data-slot="session-bottom-pane"]')) &&
          browserShortcut(key === "l" ? "address" : "refresh")) {
        event.preventDefault()
        return
      }
      if (inHome && command && !event.shiftKey && (event.code === "KeyB" || key === "b")) {
        if (event.altKey && !activeId) return
        event.preventDefault()
        if (event.altKey) toggleWorkbench()
        else updatePreferences(current => ({ sidebarVisible: !current.sidebarVisible }))
        return
      }
      // Command (Control elsewhere) plus 1-9 opens the nth chat in the sidebar as listed. Terminals keep Control chords.
      if (inHome && command && !event.altKey && !event.shiftKey && /^[1-9]$/.test(key) && !(!mac && document.activeElement?.closest('[data-slot="session-bottom-pane"]'))) {
        const row = document.querySelectorAll<HTMLElement>('[data-slot="sidebar-chat-select"]')[Number(key) - 1]
        if (row) {
          event.preventDefault()
          row.click()
        }
        return
      }
      if (event.altKey) return
      if (!event.shiftKey && key === ",") {
        event.preventDefault()
        if (settingsOpen) closeSettings()
        else openSettings()
        return
      }
      if (!event.shiftKey && key === "k") {
        event.preventDefault()
        openSearch()
      } else if (settingsOpen) return
      else if (event.shiftKey && key === "o") {
        event.preventDefault()
        void browse()
      } else if (command && !event.shiftKey && key === "t") {
        if (openWorkbenchBrowser()) event.preventDefault()
      } else if (inHome && key === "tab" && event.ctrlKey && !event.metaKey && readSidePane() && projectId && activeId) {
        event.preventDefault()
        editCurrent(current => {
          const tabs = workbenchTabs(current, relatedChats)
          const order = tabs.map(tab => tab.id)
          if (order.length < 2) return current
          const index = order.indexOf(activeWorkbenchTab(current, tabs))
          const offset = event.shiftKey ? -1 : 1
          return selectWorkbenchTab(current, order[(index + offset + order.length) % order.length])
        })
        requestAnimationFrame(() => mainRef.current?.querySelector<HTMLButtonElement>('[data-slot="workbench-header"] [role="tab"][data-state="active"]')?.focus({ preventScroll: true }))
      } else if (inHome && !event.shiftKey && activeId && (
        (mac && command && key === "j") || (event.ctrlKey && !event.metaKey && key === "`")
      )) {
        event.preventDefault()
        toggleTerminal()
      } else if (key === "n") {
        event.preventDefault()
        if (event.shiftKey) runSpotlight("temporary")
        else newSession()
      }
    }
    function onNewWorkbenchTab(event: Event) {
      if (openWorkbenchBrowser()) event.preventDefault()
    }
    function onBrowserShortcut(event: Event) {
      const action = (event as CustomEvent).detail
      if ((action === "address" || action === "refresh") && browserShortcut(action)) event.preventDefault()
    }
    window.addEventListener("keydown", onShortcut)
    window.addEventListener("helios-new-workbench-tab", onNewWorkbenchTab)
    window.addEventListener("helios-browser-shortcut", onBrowserShortcut)
    return () => {
      window.removeEventListener("keydown", onShortcut)
      window.removeEventListener("helios-new-workbench-tab", onNewWorkbenchTab)
      window.removeEventListener("helios-browser-shortcut", onBrowserShortcut)
    }
  }, [activeId, browse, chatDialog, closeSettings, connecting, editCurrent, inHome, projectId, mac, newSession, openSearch, openSettings, openWorkbenchBrowser, preferences.shortcuts, readSidePane, relatedChats, searchOpen, settingsOpen, toggleTerminal, toggleWorkbench, updatePreferences])

  function activatePane(activePane: ChatPane) {
    setSplit(current => current && current.activePane !== activePane ? { ...current, activePane } : current)
  }

  function focusChatPane(pane: ChatPane) {
    const element = mainRef.current?.querySelector<HTMLElement>(`[data-chat-pane="${pane}"]`)
    if (!element) return false
    const focus = () => {
      const content = element.querySelector("[data-visible-split-chat]") ?? element
      const prompt = content.querySelector<HTMLElement>('form[aria-label="Prompt composer"] [role="textbox"]')
      const target = prompt ?? element
      target.focus({ preventScroll: true })
    }
    if (mainRef.current?.querySelector("[data-workbench-full-view]")) {
      window.dispatchEvent(new Event("helios-toggle-full-view"))
      requestAnimationFrame(focus)
    } else focus()
    activatePane(pane)
    return true
  }

  function closeSplit() {
    splitRequest.current++
    setSplit(undefined)
    setSplitFeedback("")
    requestAnimationFrame(() => focusChatPane("primary"))
  }

  function swapSplit() {
    const focused = document.activeElement
    setSplit(current => current && { ...current, side: current.side === "right" ? "left" : "right" })
    if (focused instanceof HTMLElement) requestAnimationFrame(() => focused.focus({ preventScroll: true }))
  }

  function maximizeSplit() {
    if (!splitChat || !splitProjectId) return
    const id = splitChat.id
    const target = splitHost ? splitComputer ?? {
      id: splitHost, name: computerName(splitHost), kind: splitHost === "local" ? "local" as const : "device" as const,
      directory: "", projectId: splitProjectId, available: false,
    } : undefined
    setSelection(target ? { projectId: splitProjectId, chatId: id, computer: target } : undefined)
    setDesktop(state => editProject({ ...state, projectId: splitProjectId, draftProjectId: undefined }, splitProjectId, owner => openSession(owner, id)))
    closeSplit()
  }

  async function openSplit(id: string, owner = project, side?: SplitSide) {
    const chat = owner?.sessions.find(chat => chat.id === id)
    const ownerId = owner && projectKey(owner)
    if (!owner || !ownerId || !chat || !projectId || !canSplit(chat, owner)) {
      setSplitFeedback("Choose a top-level chat to open a split.")
      return
    }
    const request = ++splitRequest.current
    const active = project?.active
    const width = mainRef.current?.clientWidth ?? 0
    const fits = width >= CHAT_PANE_MIN * 2 + 1
    const shouldClaim = fits || id === visibleChatId
    if (await chatWindows.claim(id, shouldClaim)) return
    if (request !== splitRequest.current) {
      if (shouldClaim) void chatWindows.sync(heldChatsRef.current)
      return
    }
    const currentPrimary = desktopRef.current.projects.find(item => projectKey(item) === projectId)
    const currentOwner = desktopRef.current.projects.find(item => projectKey(item) === ownerId)
    if (desktopRef.current.projectId !== projectId || currentPrimary?.active !== active || !currentOwner?.sessions.some(chat => chat.id === id)) {
      if (shouldClaim) void chatWindows.sync(heldChatsRef.current)
      return
    }
    setDestination("home")
    if (id === visibleChatId || (!side && splitVisible && id === splitChat?.id)) {
      setSplitFeedback("")
      requestAnimationFrame(() => focusChatPane(id === visibleChatId ? "primary" : "secondary"))
      return
    }
    if (!fits) {
      setSplitFeedback("Widen the workspace or hide the project sidebar to open a split.")
      return
    }
    const currentPrefs = readPreferences()
    const currentlyWantsWorkbench = Boolean(activeId && hasWorkbenchTabs && (currentPrefs.chatContextVisible?.[activeId] ?? currentPrefs.contextVisible))
    if (!splitVisible && currentlyWantsWorkbench && width < SPLIT_WORKBENCH_BREAKPOINT) setWorkbenchVisible(false)
    setWorkspaceWidth(width)
    setSplitFeedback("")
    setClaimedSplitId(id)
    setSplit(current => ({ projectId: ownerId, secondaryId: id, activePane: "secondary",
      side: side ?? current?.side ?? "right", ratio: side ? 0.5 : current?.ratio ?? 0.5 }))
    requestAnimationFrame(() => focusChatPane("secondary"))
  }

  function selectSidebarChat(id: string, owner = project) {
    const chat = owner?.sessions.find(chat => chat.id === id)
    if (splitVisible && split?.activePane === "secondary" && chat && owner && id !== visibleChatId && canSplit(chat, owner)) {
      return openSplit(id, owner)
    }
    return selectSession(id, owner)
  }

  const { startDrag: startChatDrag, overlay: dragOverlay } = useSplitChatDrag(async (chat, owner, zone) => {
    if (zone === "center") await selectSidebarChat(chat.id, owner)
    else await openSplit(chat.id, owner, zone)
  })

  const closeFocusedSplit = useEffectEvent((event: Event) => {
    if (event.defaultPrevented || (event instanceof CustomEvent && event.detail) || !splitVisible || !split || !inHome) return
    const focused = document.activeElement
    if (focused?.closest('[data-slot="session-bottom-pane"], [data-slot="workbench"]')) return
    const pane = (focused?.closest<HTMLElement>('[data-chat-pane]')?.dataset.chatPane as ChatPane | undefined) ?? split.activePane
    event.preventDefault()
    const child = pane === "primary" ? primaryChild : secondaryChild
    const parent = pane === "primary" ? activeId : splitChat?.id
    if (child && parent) closeSplitDelegation(parent, pane, child.id)
    else if (pane === "primary") maximizeSplit()
    else closeSplit()
  })
  useEffect(() => {
    function closeNative(event: Event) { closeFocusedSplit(event) }
    function closeDOM(event: KeyboardEvent) {
      if (event.key.toLowerCase() === "w" && (mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) &&
          !event.altKey && !event.shiftKey && !(mac && isTauri())) closeFocusedSplit(event)
    }
    window.addEventListener("helios-close-workbench", closeNative, true)
    window.addEventListener("keydown", closeDOM)
    return () => {
      window.removeEventListener("helios-close-workbench", closeNative, true)
      window.removeEventListener("keydown", closeDOM)
    }
  }, [mac])

  function selectSplitDelegation(parentId: string, pane: ChatPane, id?: string) {
    setSplitDelegations(current => {
      const tabs = current[parentId]?.tabs ?? []
      return { ...current, [parentId]: { tabs: id && !tabs.includes(id) ? [...tabs, id] : tabs, active: id } }
    })
    if (id && id === visibleSideChatId) setWorkbenchVisible(false)
    requestAnimationFrame(() => focusChatPane(pane))
  }

  function closeSplitDelegation(parentId: string, pane: ChatPane, id: string) {
    setSplitDelegations(current => {
      const state = current[parentId]
      if (!state) return current
      return { ...current, [parentId]: { tabs: state.tabs.filter(tab => tab !== id), active: state.active === id ? undefined : state.active } }
    })
    requestAnimationFrame(() => focusChatPane(pane))
  }

  async function selectSession(id: string, target = project, forcePrimary = false, incoming?: ChatWindowRequest) {
    const selected = target?.sessions.find(chat => chat.id === id)
    if (!selected || !chatVisible(selected)) return
    const owner = workbenchParent(target, selected, delegations)?.id ?? id
    const request = ++selectRequest.current
    if (await chatWindows.claim(owner, true, incoming)) return
    if (request !== selectRequest.current) {
      void chatWindows.sync(heldChatsRef.current)
      return
    }
    if (incoming?.requestId) {
      setSearchOpen(false)
      setConfirmChat(incoming)
    }
    if (selected.history === "none" && !selected.historyError) void ensureHistory(id).catch(error => setStorageError(String(error)))
    setSplitFeedback("")
    if (!forcePrimary && splitVisible && delegationByChild.has(id)) {
      const owners = new Set<string>([id])
      let parent = workbenchParent(target, selected, delegations)
      while (parent && !owners.has(parent.id)) {
        if (parent.id === splitChat?.id || parent.id === visibleChatId) {
          setDestination("home")
          selectSplitDelegation(parent.id, parent.id === splitChat?.id ? "secondary" : "primary", id)
          return
        }
        owners.add(parent.id)
        parent = workbenchParent(target, parent, delegations)
      }
    }
    if (!forcePrimary && splitVisible && (id === splitChat?.id || id === visibleChatId)) {
      setDestination("home")
      selectSplitDelegation(id, id === splitChat?.id ? "secondary" : "primary")
      return
    }
    if (target) {
      const chat = target.sessions.find(chat => chat.id === id)
      if (!chat || !chatVisible(chat)) return
      const parent = workbenchParent(target, chat, delegations)
      const openInWorkbench = parent && chatVisible(parent)
      if (incoming && openInWorkbench && !splitFits) setSplit(undefined)
      if (openInWorkbench) setWorkbenchVisible(true, parent.id)
      const idOfProject = projectKey(target)
      setDesktop(state => editProject({ ...state, projectId: idOfProject, draftProjectId: undefined }, idOfProject, current =>
        openInWorkbench ? openChat(current, id, delegations) : openSession(current, id)))
    }
    setDestination("home")
  }

  // A newly saved thread can arrive on the workspace stream just after its open request.
  const openIncoming = useEffectEvent((request: ChatWindowRequest, owner: Project) => {
    void selectSession(request.select, owner, false, request)
  })
  useEffect(() => {
    if (!incomingChat || connecting) return
    const owner = registeredProjects.find(item => item.sessions.some(chat => chat.id === incomingChat.select && chatVisible(chat)))
    if (!owner) return
    setIncomingChat(undefined)
    openIncoming(incomingChat, owner)
  }, [incomingChat, registeredProjects, connecting])
  useEffect(() => {
    if (!incomingChat && !confirmChat) return
    const timer = setTimeout(() => { setIncomingChat(undefined); setConfirmChat(undefined) }, 30_000)
    return () => clearTimeout(timer)
  }, [incomingChat, confirmChat])

  // Only the owning window can confirm, after the selected thread is actually on screen.
  const primaryId = primaryChild?.id ?? visibleChatId
  const secondaryId = splitVisible ? secondaryChild?.id ?? splitChat?.id : undefined
  useEffect(() => {
    if (!confirmChat || !inHome || !hubClient) return
    const { select: chatId, requestId } = confirmChat
    if (chatId !== visibleSideChatId && chatId !== primaryId && chatId !== secondaryId) return
    if (chatId !== visibleSideChatId) focusChatPane(chatId === secondaryId ? "secondary" : "primary")
    const frame = requestAnimationFrame(() => {
      const matches = mainRef.current?.querySelectorAll<HTMLElement>(`[data-chat-workspace][data-chat-id="${CSS.escape(chatId)}"]`)
      const chat = Array.from(matches ?? []).find(element => !element.closest("[inert]") && element.getClientRects().length)
      if (!chat) return
      chat.querySelector<HTMLElement>('form[aria-label="Prompt composer"] [role="textbox"]')?.focus({ preventScroll: true })
      setConfirmChat(undefined)
      void hubClient.api("/desktop/opened", { chatId, requestId }).catch(error => setStorageError(String(error)))
    })
    return () => cancelAnimationFrame(frame)
  }, [confirmChat, inHome, hubClient, visibleSideChatId, primaryId, secondaryId])

  function openPullRequest(id: string, target: Project, url: string, root: FileRoot) {
    const ref = gitHubRefFromUrl(url)
    if (!ref) return
    selectSession(id, target, true)
    setDesktop(state => editProject(state, projectKey(target), current =>
      editSession(current, id, chat => openWorkbenchTab(chat, { id: uid(), kind: "github", ref, root, threadId: id }))))
    setWorkbenchVisible(true, id)
  }

  function settingsTerminalTabs(): SavedTerminalTab[] {
    return desktop.projects.flatMap(project => {
      const id = projectKey(project)
      const draft = desktop.newDrafts?.[id]
      const chats = project.sessions.filter(chat => chatVisible(chat))
      return (draft ? [...chats, draft] : chats).flatMap(chat =>
        (chatTerminals[chat.id]?.shells ?? []).filter(shell => shell.owner).map(shell => ({
          sessionId: shell.id,
          computerId: shell.root.computerId,
          directory: shell.root.directory,
          project: projectName(project),
          chat: chat.title || "New session",
          open: () => {
            revealTerminal(chat.id, shell.id)
            if (chat === draft) {
              setDesktop(state => ({ ...state, projectId: id, draftProjectId: id }))
              closeSettings()
            } else selectSession(chat.id, project)
          },
        })))
    })
  }

  function selectSideComputer(chatId: string, hostId?: string) {
    updatePreferences(current => {
      const sideChatComputers = { ...current.sideChatComputers }
      if (hostId) sideChatComputers[chatId] = hostId
      else delete sideChatComputers[chatId]
      return { sideChatComputers }
    })
  }

  function createSideChat(modelId?: string, prompt?: string) {
    if (!projectId || !session) return
    const id = uid()
    if (mainComputer) selectSideComputer(id, mainComputer.id)
    const parentThreadId = session.id
    const sideChat: Session = { id, parentThreadId, title: "Side chat", mode: session.mode, modelId, reasoningEffort: session.reasoningEffort, fast: session.fast,
      draft: prompt ?? "", autoSend: prompt ? true : undefined, turns: [], files: [], updatedAt: Date.now() }
    setDesktop(state => editProject(state, projectId, project => {
      if (!project.sessions.some(chat => chat.id === parentThreadId)) return project
      const withSideChat = { ...project, sessions: [sideChat, ...project.sessions] }
      return openChat(withSideChat, id)
    }))
    setWorkbenchVisible(true)
  }

  /** Like a new main chat, a side chat is kept only once something has been sent or typed in it. */
  function discardEmptySideChat(id: string) {
    const chat = relatedChats.find(item => item.id === id)
    if (!chat || !chatProject || summaryOf(chat).hasHistory || chat.draft.trim() || chat.draftAttachments?.length || chat.queued || chat.participantId || chat.importInfo
      || running.has(id) || runner?.delegations?.views().some(task => task.child.id === id)) return
    removeChat(projectKey(chatProject), id)
  }

  function findReferencedThread(nativeId: string) {
    const matches = (chat: Session) => chatVisible(chat) && chat.importInfo?.nativeId === nativeId &&
      (!session?.importInfo || (chat.importInfo.sourceHost === session.importInfo.sourceHost && chat.importInfo.sourceHome === session.importInfo.sourceHome))
    const target = project?.sessions.some(matches) ? project : registeredProjects.find(item => item.sessions.some(matches))
    const chat = target?.sessions.find(matches)
    return chat ? () => selectSession(chat.id, target) : undefined
  }

  function closeTab(id: string, owner: Project) {
    setDesktop(state => editProject(state, projectKey(owner), project => closeSession(project, id)))
    const target = owner.sessions.find(session => session.id === id)
    if (target && isTauri()) {
      workbenchTabs(target).forEach((tab) => {
        if (tab.kind === "browser") void closeBrowser(tab.id).catch(() => {})
      })
    }
  }

  function chatAction(id: string, kind: ThreadAction, trigger: HTMLElement, owner = project) {
    const target = owner?.sessions.find(chat => chat.id === id)
    if (!owner || !target) return
    if (kind === "complete") {
      markCompleted([id])
      return
    }
    if (kind === "split") return void openSplit(id, owner)
    if (kind === "window") return moveToWindow(id)
    // A moved chat is edited in its own window.
    if ((kind === "rename" || kind === "delete") && chatWindows.isMoved(id)) {
      chatWindows.focus(id)
      return
    }
    if (kind === "archive") {
      const archived = preferences.archivedChats
      updatePreferences({ archivedChats: archived.includes(id) ? archived.filter(chat => chat !== id) : [...archived, id] })
      return
    }
    if (kind === "delete" && runner?.delegations?.views().some(task => task.child.id === id)) {
      setFolderError("Close a delegated chat to leave its result linked from the parent.")
      return
    }
    if (kind === "close") {
      closeTab(id, owner)
      requestAnimationFrame(() => { if (!trigger.isConnected) mainRef.current?.focus() })
      return
    }
    chatReturnFocus.current = trigger
    setChatName(target.title)
    setRemoveWorktree(true); setChatDialogError("")
    setChatDialog({ kind, projectId: projectKey(owner), id, title: target.title })
  }

  async function confirmChatAction() {
    if (!chatDialog || deletingChat) return
    const { projectId: ownerId, id, kind } = chatDialog
    if (kind === "rename") {
      const title = chatName.trim()
      if (!title) return
      updateSession(ownerId, id, (session) => ({ ...session, title, titleRenamed: true }))
      setChatDialog(undefined)
      return
    }
    if (runner?.subscribe && running.has(id)) { setStorageError("Stop or reconcile this thread before deleting it."); setChatDialog(undefined); return }
    let shellsClosed = false
    if (removeWorktree && runner?.chatWorktree?.(id) && runner.removeChatWorktree) {
      // Remove the worktree before the chat so a refusal, such as uncommitted changes, keeps both.
      setChatDialogError("")
      setDeletingChat(true)
      try {
        await closeChatShells(ownerId, id)
        shellsClosed = true
        const terminals = Object.entries(chatTerminals).flatMap(([chat, tabs]) => chat === id ? [] :
          (tabs.shells ?? []).filter(shell => shell.root.computerId === "local").map(shell => shell.root.directory))
        await runner.removeChatWorktree(id, terminals)
      } catch (error) {
        setChatDialogError(error instanceof Error ? error.message : String(error))
        return
      } finally {
        setDeletingChat(false)
      }
    }
    if (shellsClosed) removeChat(ownerId, id)
    else void closeChatShells(ownerId, id).then(() => removeChat(ownerId, id)).catch(error => setStorageError(String(error)))
    setChatDialog(undefined)
  }

  async function closeChatShells(ownerId: string, id: string) {
    const project = desktop.projects.find(item => projectKey(item) === ownerId)
    await Promise.all((chatTerminals[id]?.shells ?? []).map(shell =>
      closeShell(shell, checkoutAccess(runner, shell.root, project?.directory ?? "", ownerId))))
  }

  function removeChat(ownerId: string, id: string) {
    inflight.current.get(id)?.abort()
    inflight.current.delete(id)
    const localShellIds = (chatTerminals[id]?.shells ?? []).filter(shell => shell.root.computerId === "local").map(shell => shell.id)
    forgetTerminals(id)
    if (preferences.sideChatComputers?.[id]) selectSideComputer(id)
    if (preferences.chatLifecycle[id] || preferences.chatGitWork[id]) updatePreferences(current => {
      const { [id]: _lifecycle, ...chatLifecycle } = current.chatLifecycle
      const { [id]: _pr, ...chatGitWork } = current.chatGitWork
      return { chatLifecycle, chatGitWork }
    })
    setDesktop(state => editProject(state, ownerId, current => deleteSession(current, id)))

    if (isTauri()) {
      const target = desktop.projects.find((project) => projectKey(project) === ownerId)?.sessions.find((session) => session.id === id)
      const browserTabs = target ? workbenchTabs(target).filter((tab) => tab.kind === "browser") : []
      const discardIds = [...new Set([id, ...localShellIds])]
      void Promise.allSettled([
        ...browserTabs.map((tab) => discardBrowser(tab.id)),
        ...discardIds.map((sessionId) => invoke("terminal_discard", { sessionId })),
      ]).then((results) => {
        if (results.some((result) => result.status === "rejected")) setCleanupError(true)
      })
    }
  }

  const [expiryRetry, setExpiryRetry] = useState(0)
  const expiryRetryTimer = useRef<number>(undefined)
  const deferredExpiry = useRef(new Map<string, number>())
  const desktopMounted = useRef(true)
  useEffect(() => {
    desktopMounted.current = true
    return () => {
      desktopMounted.current = false
      if (expiryRetryTimer.current !== undefined) clearTimeout(expiryRetryTimer.current)
    }
  }, [])

  const scheduleExpiryRetry = (id: string) => {
    if (!desktopMounted.current) return
    const now = Date.now()
    deferredExpiry.current.set(id, now + 5_000)
    let earliest = Infinity
    for (const [chatId, until] of deferredExpiry.current) {
      if (until <= now) deferredExpiry.current.delete(chatId)
      else if (until < earliest) earliest = until
    }
    if (expiryRetryTimer.current !== undefined) clearTimeout(expiryRetryTimer.current)
    if (earliest < Infinity) {
      expiryRetryTimer.current = window.setTimeout(() => {
        expiryRetryTimer.current = undefined
        if (desktopMounted.current) setExpiryRetry(count => count + 1)
      }, Math.max(0, earliest - now))
    }
  }

  const nextExpiry = useMemo(() => {
    if (connecting || ownChatWindow) return undefined
    const now = Date.now()
    const busy = (id: string) => chatWindows.moved.has(id) || inflight.current.has(id) || running.has(id) || expiringChats.current.has(id) ||
      (deferredExpiry.current.get(id) ?? 0) > now ||
      delegations.some(task => task.parentThreadId === id && delegationHoldsChat(task))
    let earliest: { ownerId: string; id: string; expiry: number } | undefined
    for (const owner of desktop.projects) {
      const ownerId = projectKey(owner)
      for (const chat of owner.sessions) {
        const expiry = preferences.expiresAt[chat.id]
        if (expiry && !busy(chat.id) && (!earliest || expiry < earliest.expiry)) earliest = { ownerId, id: chat.id, expiry }
      }
    }
    return earliest
  }, [desktop.projects, preferences.expiresAt, running, delegations, connecting, expiryRetry, chatWindows.moved])

  const expireScheduledChat = useEffectEvent(async (ownerId: string, id: string) => {
    if (inflight.current.has(id) || running.has(id) || expiringChats.current.has(id) ||
      delegations.some(task => task.parentThreadId === id && delegationHoldsChat(task))) {
      scheduleExpiryRetry(id)
      setExpiryRetry(count => count + 1)
      return
    }
    expiringChats.current.add(id)
    try {
      await closeChatShells(ownerId, id)
      const next = editProject(desktopRef.current, ownerId, current => deleteSession(current, id))
      if (persistence) {
        if (!await persistence.expireChat(next, id)) {
          scheduleExpiryRetry(id)
          setExpiryRetry(count => count + 1)
          return
        }
      } else saveDesktop(live.snapshot(next), false, browserRemember)
      deferredExpiry.current.delete(id)
      removeChat(ownerId, id)
      updatePreferences(current => {
        const expiresAt = { ...current.expiresAt }
        delete expiresAt[id]
        return { expiresAt }
      })
    } catch (error) {
      setStorageError(String(error))
      scheduleExpiryRetry(id)
      setExpiryRetry(count => count + 1)
    } finally {
      expiringChats.current.delete(id)
    }
  })

  useEffect(() => {
    if (!nextExpiry) return
    const { ownerId, id, expiry } = nextExpiry
    const timer = window.setTimeout(() => { void expireScheduledChat(ownerId, id) }, Math.max(0, expiry - Date.now()))
    return () => clearTimeout(timer)
  }, [nextExpiry?.ownerId, nextExpiry?.id, nextExpiry?.expiry, expiryRetry])

  function updateSession(projectId: string, id: string, update: (session: Session) => Session) {
    setDesktop((state) => editProject(state, projectId, (project) => editSession(project, id, update)))
  }


  async function editFrom(chat: Session, turnId: string, prompt: string, target: WorkspaceComputer | null | undefined, attachments?: ChatAttachment[], targetProjectId = projectId, targetDirectory = directory) {
    if (chat.history === "none" || chat.history === "partial") chat = await loadComplete(chat.id)
    const turn = visibleConversationTurns(chat.turns).find(turn => turn.id === turnId)
    if (!turn || chat.importInfo || chat.queued) throw new Error("This message can no longer be resent.")
    const nextAttachments = attachments === undefined ? turn.attachments : (attachments.length ? attachments : undefined)
    await run(chat, prompt, undefined, target, undefined, true, nextAttachments, turnId, undefined, chat.temporary, targetProjectId, targetDirectory)
  }

  async function run(session: Session, input: string, requestedMode?: Mode, target: WorkspaceComputer | null | undefined = computer, operation?: ComposerOperation, keepDraft = false, attachments?: ChatAttachment[], replacesTurnId?: string, resumeOf?: string, temporary = session.temporary, targetProjectId = projectId, targetDirectory = directory, background = false) {
    if (session.history === "none" || session.history === "partial") session = await loadComplete(session.id)
    const executionTrees = session.id === activeId ? trees : session.id === splitChat?.id ? splitTrees : session.id === paneChat?.id ? paneTrees : []
    if (!targetProjectId || !targetDirectory || !runner || executionTrees.some(tree => tree.updatingFiles) || inflight.current.has(session.id) || running.has(session.id)) {
      if (replacesTurnId) throw new Error("Wait for the chat and checkout to finish their current work.")
      return
    }
    const firstSourceTurn = session.importInfo?.continuation === "history-only" && !session.participantId &&
      (!session.modelId || session.modelId.split("/")[0] === (session.id === splitChat?.id ? splitSource.accountId : session.id === paneChat?.id ? paneSource.accountId : source.accountId))
    const resume = firstSourceTurn ? runner.resumeSource : undefined
    if (firstSourceTurn && !resume) return
    const prompt = input.trim()
    if (!prompt && !attachments?.length && !resumeOf) return

    const selected = runner.models?.find(model => model.id === session.modelId)
    const isAcp = isAcpKind(selected?.providerKind)
    const mode = isAcp ? "build" : requestedMode ?? session.mode
    const agentMode = isAcp && !requestedMode && selected.capabilities?.modes.some(mode => mode.id === session.agentMode) ? session.agentMode : undefined
    const id = session.id
    const ownerId = targetProjectId
    const runDirectory = targetDirectory
    const turn: Turn = { id: uid(), replacesTurnId, continuationOf: resumeOf, prompt, attachments, parts: [], providerKind: selected?.providerKind, startedAt: Date.now(), pendingAdmission: true }
    const firstMessage = draft?.id === id
    if (firstMessage && await chatWindows.claim(id)) return
    const launchInBackground = firstMessage && background && !session.parentThreadId
    const nextDraftId = launchInBackground ? uid() : undefined
    const worktree = (firstMessage ? session.worktree ?? project?.defaultWorktree : session.worktree) === true
    const controller = new AbortController()
    inflight.current.set(id, controller)
    setRunning(current => new Set(current).add(id))
    const titleFor = (entry: Session) => entry.title === (entry.parentThreadId ? "Side chat" : "New session") ? promptTitle(prompt, attachments?.[0]?.name, entry.title) : entry.title
    const launchedTitle = titleFor(session)
    const append = (session: Session): Session => ({
      ...session,
      temporary: firstMessage && temporary ? true : session.temporary,
      worktree: worktree || undefined,
      draft: keepDraft || (requestedMode && !operation) ? session.draft : "",
      draftAttachments: attachments?.length && !replacesTurnId ? undefined : session.draftAttachments,
      mode: operation ? session.mode : mode,
      updatedAt: turn.startedAt,
      title: titleFor(session),
      turns: [...session.turns, turn],
    })
    const startChat = (state: DesktopState) => {
      const newDrafts = { ...state.newDrafts }
      if (launchInBackground && nextDraftId) {
        newDrafts[ownerId] = nextDraftFrom(session, nextDraftId)
        return editProject({ ...state, draftProjectId: ownerId, newDrafts }, ownerId, project => ({
          ...project, sessions: [append(session), ...project.sessions],
        }))
      }
      delete newDrafts[ownerId]
      return editProject({ ...state, draftProjectId: undefined, newDrafts }, ownerId, project =>
        openSession({ ...project, sessions: [append(session), ...project.sessions] }, id))
    }
    if (firstMessage && temporary) updatePreferences(current => ({
      expiresAt: { ...current.expiresAt, [id]: Date.now() + Number(current.temporaryHours) * 3600000 },
    }))
    if (launchInBackground) setBackgroundLaunch({ projectId: ownerId, chatId: id, title: launchedTitle })
    if (firstMessage) setDesktop(startChat)
    else updateSession(ownerId, id, append)

    function updateTurn(change: (turn: Turn) => Turn) {
      updateSession(ownerId, id, (session) => ({
        ...session,
        turns: session.turns.map((entry) => entry.id === turn.id ? change(live.current(entry)) : entry),
      }))
    }

    let admitted = false
    let observedParticipant = session.participantId
    let previousTurn: Turn | undefined
    function onUpdate(update: RunnerUpdate) {
      if (inflight.current.get(id) !== controller || controller.signal.aborted) return
      if (update.type === "turn") {
        admitted = true
        // The hub also delivers this object through subscribe. Runners without
        // a matching watched update still publish through the same stream.
        const watched = runtimeSnapshot.current.some(run => run.threadId === id && run.turn === update.turn)
        if (!watched && !live.publish(previousTurn, update.turn)) updateTurn(() => update.turn)
        previousTurn = update.turn
        if (update.turn.participantId && update.turn.participantId !== observedParticipant) {
          observedParticipant = update.turn.participantId
          updateSession(ownerId, id, current => current.modelId === session.modelId
            ? { ...current, participantId: update.turn.participantId } : current)
        }
      } else if (update.type === "changes") {
        updateSession(ownerId, id, (session) => ({ ...session, files: update.files }))
        executionTrees.forEach(tree => tree.refresh())
      } else {
        previousTurn = undefined
        updateTurn((turn) => {
          const last = turn.parts.at(-1)
          const parts = update.type === "text" && last?.type === "text" && last.phase === update.phase
            ? [...turn.parts.slice(0, -1), { ...last, text: last.text + update.text }]
            : [...turn.parts, update]
          return { ...turn, parts }
        })
      }
    }

    let binding: import("@/shared/imports").SourceContinuation | undefined
    try {
      await persistence?.save(firstMessage ? startChat(desktop) : desktop)
      if (controller.signal.aborted) return
      if (resume) {
        const sourceFolder = session.importInfo?.sourceDirectory
        if (sourceFolder && target && (target.id !== session.importInfo?.sourceHost || target.directory !== sourceFolder)) {
          throw new Error("Choose the original chat’s computer and folder before resuming it.")
        }
        binding = await resume(id, session.modelId)
        const { participantId, modelId } = binding
        updateSession(ownerId, id, current => current.importInfo ? {
          ...current, importInfo: { ...current.importInfo, continuation: "resumed" },
          ...(current.modelId === session.modelId && { participantId, modelId }),
        } : current)
      }
      if (controller.signal.aborted) return
      const modelId = binding?.modelId ?? session.modelId
      const permission = mode === "build" && (!operation || operation.kind === "fresh") ? session.permission : undefined
      const participantId = binding?.participantId ?? session.participantId
      const executionComputer = target ?? await runner.computerFor?.(runDirectory, id, participantId ?? summaryOf(session).lastTurn?.participantId, modelId)
      if (controller.signal.aborted) return
      if (executionComputer?.available === false) throw new Error(`${executionComputer.name} is unavailable. Reconnect it to continue.`)
      const computerId = executionComputer?.id ?? (modelId ? accountDevice(modelId.split("/")[0])?.hostId ?? "local" : session.importInfo?.sourceHost === "local" ? "local" : undefined)
      const projectFolder = executionComputer?.projectFolder ?? (binding ? session.importInfo?.sourceDirectory : undefined)
      const references = requestedMode || operation ? [] : mentionedChatIds(prompt)
      await scratchpads.flushForPrompt(ownerId, prompt)
      await runner.run({ worktree: worktree && runner.chatWorktree?.(id)?.state !== "ready", mentionedChatIds: references.length ? references : undefined, directory: runDirectory, computerId, projectFolder, sessionId: id, participantId, turnId: turn.id, replacesTurnId, resumeOf, prompt, attachments, mode, modelId, agentMode, permission, reasoningEffort: session.reasoningEffort, fast: session.fast, ...(operation?.kind === "fresh" ? { freshSession: true } : { operation }) }, { signal: controller.signal, onUpdate })
    } catch (error) {
      if ((replacesTurnId || resumeOf) && !admitted) throw error
      if (!controller.signal.aborted) updateTurn((turn) => ({ ...turn, pendingAdmission: undefined, error: error instanceof Error ? error.message : String(error) }))
    } finally {
      if (inflight.current.get(id) === controller) {
        if ((replacesTurnId || resumeOf) && !admitted) updateSession(ownerId, id, current => ({ ...current, turns: current.turns.filter(entry => entry.id !== turn.id) }))
        else updateTurn((turn) => !turn.pendingAdmission && !controller.signal.aborted ? turn : {
          ...turn, pendingAdmission: undefined, stopped: controller.signal.aborted ? true : turn.stopped,
        })
        const restoreDraft = firstSourceTurn && (!binding || controller.signal.aborted)
        updateSession(ownerId, id, (session) => ({ ...session,
          draft: restoreDraft && !session.draft ? input : session.draft,
          draftAttachments: restoreDraft && !session.draftAttachments?.length ? attachments : session.draftAttachments,
          updatedAt: Date.now(),
        }))
        inflight.current.delete(id)
        if (!runner.subscribe) setRunning(new Set(inflight.current.keys()))
        executionTrees.forEach(tree => tree.refresh())
      }
    }
  }

  async function sendCompare(session: Session, input: string, modelIds: string[], attachments?: ChatAttachment[], targetProjectId = projectId) {
    if (!runner?.delegations?.startCompare || !targetProjectId || session.parentThreadId) return
    const prompt = input.trim()
    if (!prompt && !attachments?.length) return
    const id = session.id
    const turn: Turn = { id: uid(), prompt, attachments, parts: [], startedAt: Date.now() }
    const firstMessage = draft?.id === id
    if (firstMessage && await chatWindows.claim(id)) return
    const append = (current: Session): Session => ({
      ...current,
      draft: "",
      draftAttachments: undefined,
      updatedAt: turn.startedAt,
      title: current.title === "New session" ? promptTitle(prompt, attachments?.[0]?.name, current.title) : current.title,
      turns: [...current.turns, turn],
    })
    const startChat = (state: DesktopState) => {
      const newDrafts = { ...state.newDrafts }
      delete newDrafts[targetProjectId]
      return editProject({ ...state, draftProjectId: undefined, newDrafts }, targetProjectId, project =>
        openSession({ ...project, sessions: [append(session), ...project.sessions] }, id))
    }
    const nextDesktop = firstMessage ? startChat(desktop) : editProject(desktop, targetProjectId, project =>
      editSession(project, id, append))
    if (firstMessage) setDesktop(startChat)
    else updateSession(targetProjectId, id, append)
    try {
      await persistence?.save(nextDesktop)
      await scratchpads.flushForPrompt(targetProjectId, prompt)
      const targets = modelIds.map(modelId => {
        const computerId = accountDevice(modelId.split("/")[0])?.hostId ?? "local"
        const targetComputer = rows?.find(entry => entry.id === computerId)
        return {
          modelId,
          computerId,
          projectFolder: computer?.id === computerId ? computer.projectFolder : (targetComputer?.projectFolder ?? targetComputer?.directory) || undefined,
        }
      })
      await runner.delegations.startCompare({
        id: turn.id,
        threadId: id,
        prompt,
        attachments,
        mode: session.mode,
        agentMode: session.agentMode,
        permission: session.permission,
        reasoningEffort: session.reasoningEffort,
        fast: session.fast,
        visualReplies: preferences.visualReplies,
        targets,
      })
    } catch (error) {
      updateSession(targetProjectId, id, current => ({
        ...current,
        turns: current.turns.map(entry => entry.id === turn.id ? { ...entry, error: error instanceof Error ? error.message : String(error) } : entry),
      }))
      throw error
    }
  }

  async function keepCompare(taskId: string, targetProjectId = projectId) {
    if (!runner?.delegations?.keepCompare || !targetProjectId) return
    // The hub starts a kept plan's implementation in this chat itself, under a stable run ID.
    await runner.delegations.keepCompare(taskId)
    // Clear any manual computer override so the parent follows the kept worktree's checkout.
    setSelection(current => current?.projectId === targetProjectId ? undefined : current)
  }

  async function judgeCompare(session: Session, groupId: string, modelId: string, targetProjectId = projectId, targetDirectory = directory) {
    if (!runner?.delegations?.judgePrompt || !targetProjectId || !targetDirectory) return
    const { prompt } = await runner.delegations.judgePrompt(session.id, groupId)
    await run({ ...session, modelId, participantId: undefined }, prompt, undefined, undefined, undefined, true, undefined, undefined, undefined, session.temporary, targetProjectId, targetDirectory)
  }

  function stopChat(session: Session, ownerId = projectId) {
    if (session.queued && ownerId) updateSession(ownerId, session.id, current => ({ ...current, queued: current.queued && { ...current.queued, held: true } }))
    stop(session)
  }

  function stop(session: Session) {
    const turnId = session.turns.at(-1)?.id
    if (turnId) setSessionPause(turnId, true)
    if (runner?.stop && (session.participantId || session.importInfo?.continuation !== "history-only")) void runner.stop(session.id).catch(error => {
      if (turnId) setSessionPause(turnId, false)
      setStorageError(`Couldn’t pause the turn. ${error instanceof Error ? error.message : String(error)}`)
    })
    else inflight.current.get(session.id)?.abort()
  }

  const listComputers = runner?.computers ?? (async () => checkoutComputer ? [checkoutComputer] : [])
  const checkConnection = runner?.probeHost && (async (id: string) => {
    await runner.probeHost!(id)
    setFolderRefresh(value => value + 1)
  })
  function movesCode(chat?: Session) {
    return Boolean(chat && !chat.parentThreadId && !delegationByChild.has(chat.id) &&
      (runner?.chatWorktree?.(chat.id) || runThreads.has(chat.id) || (summaryOf(chat).lastTurn && chat.importInfo?.continuation !== "history-only")))
  }
  const selectionMovesCode = movesCode(selectedSession)
  function chooseComputer(target: WorkspaceComputer) {
    if (!target.available || target.id === mainComputer?.id || mainDelegation) return
    if (selectedSession && selectionMovesCode) {
      void moveChat(selectedSession, target, project?.agentDefaults?.[target.id])
    } else {
      setSelection({ projectId, chatId: selectedSession?.id, computer: target })
    }
  }
  const movingTo = selectedSession && switchingTo(selectedSession.id)
  const routeControls = <>
    {!mainDelegation && <ComputerSelector projectId={projectId ?? ""} computerId={mainComputer?.id} label={mainComputer?.name ?? followedHost ?? (follow ? "Computer" : "This computer")}
      unavailable={!!unavailableName || !!followedComputer?.error} list={listComputers}
      workspaceFor={runner?.workspaceFor} movesCode={selectionMovesCode} switchingTo={movingTo} onSelect={chooseComputer}
      modelId={session?.modelId ?? source.accountId} trees={trees} onSettings={openSettings} onCheck={checkConnection} />}
    {trees.some(tree => tree.data?.repository) && <GitMenu key={workspace.id} trees={trees} checkoutInUse={runner?.checkoutInUse}
      computerName={computerName} onOpenGitSignIn={id => openSettings("devices", id)}
      checkout={runner?.chatWorktree && !mainDelegation ? { editable: drafting, runSetup: runner.runSetup, worktree: chatWorktree, chosen: (drafting ? session?.worktree ?? project?.defaultWorktree : session?.worktree) === true,
        onChange: worktree => editCurrent({ worktree }) } : undefined} />}
  </>
  function showChanges(review?: TurnReview, chatId?: string) {
    const open = () => {
      setWorkbenchVisible(true)
      editCurrent(current => openWorkbenchTab(current, { kind: "panel", id: "changes", chatId, review }))
    }
    const target = chatId ?? session?.id
    const chat = target && getChat(target)
    if (!review || !target || !chat || (chat.history !== "none" && chat.history !== "partial")) return open()
    setLoadingReview(true)
    void loadComplete(target).then(open).catch(error => setStorageError(String(error))).finally(() => setLoadingReview(false))
  }

  /** Maximize keeps the selected pane and Close keeps the other. */
  function splitTab(chat: Session, pane: ChatPane, target?: WorkspaceComputer, childOwnerId?: string) {
    const model = runner?.models?.find(model => model.id === chat.modelId)
    const primary = pane === "primary"
    const parentId = childOwnerId ?? chat.id
    const child = pane === "primary" ? primaryChild : secondaryChild
    const delegation = childOwnerId ? delegationByChild.get(chat.id) : undefined
    const selected = childOwnerId ? child?.id === chat.id : !child
    return <SplitChatTab key={chat.id} title={chat.title}
      agent={model?.providerKind ?? runner?.lastChatRun?.(chat.id)?.provider ?? summaryOf(chat).lastTurn?.providerKind ?? chat.importInfo?.providerKind} identity={model?.agentId ?? model?.provider}
      computer={target} working={isChatWorking(chat)} selected={selected} active={selected && split?.activePane === pane}
      computerHint={delegation && computerName(delegation.computerId)}
      focus={() => selectSplitDelegation(parentId, pane, childOwnerId ? chat.id : undefined)}
      maximize={childOwnerId ? undefined : primary ? closeSplit : maximizeSplit}
      close={childOwnerId ? () => closeSplitDelegation(parentId, pane, chat.id) : primary ? maximizeSplit : closeSplit} />
  }

  function renderChatPane(chat: Session, secondary = false, childPane?: ChatPane) {
    secondary ||= childPane === "secondary"
    const inSplit = secondary || childPane !== undefined
    const paneOwner = secondary ? splitProject : chatProject
    const paneProjectId = secondary ? splitProjectId : projectId
    const paneDirectory = secondary ? splitDirectory : directory
    const route = childPane === "primary" ? primaryChildRoute : childPane === "secondary" ? secondaryChildRoute : secondary ? splitRoute : paneRoute
    const source = childPane === "primary" ? primaryChildSource : childPane === "secondary" ? secondaryChildSource : secondary ? splitSource : paneSource
    const trees = childPane ? route.checkouts.map(checkout => treeByRoot.get(fileRootKey(checkout.root))!) : secondary ? splitTrees : paneTrees
    const computer = route.computer
    const delegation = childPane ? delegationByChild.get(chat.id) : secondary ? undefined : paneDelegation
    const ownTree = runner?.chatWorktree?.(chat.id)
    const parentTree = chat.parentThreadId && runner?.chatWorktree?.(chat.parentThreadId)
    const worktree = ownTree ?? (parentTree && parentTree.computerId === computer?.id && parentTree.directory === computer.directory ? parentTree : undefined)
    const move = movesCode(chat)
    const movingTo = switchingTo(chat.id)
    const controls = !delegation && <>
      {(!worktree || move) && <ComputerSelector projectId={paneProjectId ?? ""} computerId={computer?.id} label={computer?.name ?? "Computer"}
        unavailable={Boolean(route.error)} list={listComputers} workspaceFor={runner?.workspaceFor} movesCode={move} switchingTo={movingTo}
        onSelect={target => move ? void moveChat(chat, target, paneOwner?.agentDefaults?.[target.id]) : selectSideComputer(chat.id, target.id)}
        modelId={chat.modelId ?? source.accountId} trees={trees} onSettings={openSettings}
        onCheck={checkConnection && (async id => { await checkConnection(id); route.retry() })} />}
      {trees.some(tree => tree.data?.repository) && <GitMenu key={computer?.id} trees={trees} checkoutInUse={runner?.checkoutInUse}
        computerName={computerName} onOpenGitSignIn={id => openSettings("devices", id)}
        checkout={worktree ? { editable: false, runSetup: runner?.runSetup, worktree, chosen: true, onChange: () => {} } : undefined} />}
    </>
    const requests = inSplit ? delegations.filter(task => task.child.id !== secondaryChild?.id && task.child.id !== primaryChild?.id &&
      (task.parentThreadId === chat.id || sideChatParent(paneOwner, paneOwner?.sessions.find(parent => parent.id === task.parentThreadId))?.id === chat.id))
      : hiddenDelegations.filter(task => task.parentThreadId === chat.id)
    return <div key={chat.id} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className="min-h-0 min-w-0 flex-1">
        <SideChatPane session={chat} directory={paneDirectory!} source={source} runner={runner} computer={computer}
          split={inSplit} projectRoots={inSplit && paneProjectId && paneDirectory ? { projectId: paneProjectId, directory: paneDirectory, folders: secondary ? splitFolders : projectFolders } : undefined} access={route.access} workingTrees={trees} delegation={delegation} routeControls={controls} openDelegation={id => selectSession(id, paneOwner)}
          targetPending={!computer?.available || !!movingTo} targetError={route.error} retryTarget={route.error ? route.retry : undefined}
          running={running.has(chat.id) || inflight.current.has(chat.id)} updatingFiles={trees.some(tree => tree.updatingFiles)}
          runtimeRequests={runtimeRequests?.(chat, requests)} changeCount={chat.files.length} reviewChanges={review => showChanges(review, chat.id)}
          edit={update => updateSession(paneProjectId!, chat.id, current => ({ ...current, ...(typeof update === "function" ? update(current) : update) }))}
          send={async (prompt, mode, operation, keepDraft, attachments, resumeOf) => {
            if (computer?.available) await run(chat, prompt, mode, computer, operation, keepDraft, attachments, undefined, resumeOf, chat.temporary, paneProjectId, paneDirectory)
          }}
          editFrom={computer?.available ? (turnId, prompt, attachments) => editFrom(chat, turnId, prompt, computer, attachments, paneProjectId, paneDirectory) : undefined}
          stop={() => stopChat(chat, paneProjectId)} />
      </div>
    </div>
  }

  /** Top-level chats move to their own window. An imported chat moves once Helios continues it, since resuming it changes the workspace. */
  function chatMovable(chat: Session) {
    return isTauri() && !!persistence && !connecting && !chat.parentThreadId && !delegationByChild.has(chat.id) &&
      !(chat.importInfo?.continuation === "history-only" && !chat.participantId)
  }
  const openWorkspaceWindow = useEffectEvent(() => {
    if (persistence && !connecting) moveToWindow()
  })
  useEffect(() => {
    const open = () => openWorkspaceWindow()
    window.addEventListener("helios-new-window", open)
    return () => window.removeEventListener("helios-new-window", open)
  }, [])

  function moveToWindow(id?: string) {
    void chatWindows.move(id).catch(error => setStorageError(`Couldn’t open a new window. ${error instanceof Error ? error.message : String(error)}`))
  }

  function isChatWorking(chat: Session) {
    const request = pendingApprovals.get(chat.id)
    return workingChats.has(chat.id) && chat.turns.at(-1)?.runState !== "uncertain" && (!request || request.sending)
  }

  function startTemporaryChat() {
    if (!projectId) return
    newSession()
    setDesktop(state => {
      const current = state.newDrafts?.[projectId] ?? newSessionDraft(draftId, {
        mode: project?.defaultMode ?? defaultMode, modelId: project?.agentDefaults?.[selectedHostId ?? "local"] ?? compatibleDefault,
      })
      return { ...state, newDrafts: { ...state.newDrafts, [projectId]: { ...current, temporary: true } } }
    })
  }

  // Spotlight runs the same handlers as the keyboard shortcuts, after it has closed and returned focus.
  const runSpotlight = useEffectEvent((id: string) => {
    if (id === "chat") newSession()
    else if (id === "temporary") startTemporaryChat()
    else if (id === "browser") openWorkbenchBrowser()
    else if (id === "scratchpad") openNewScratchpad()
    else if (id === "terminal") toggleTerminal()
    else if (id === "workbench") toggleWorkbench()
    else if (id === "open-split") openSearch(true)
    else if (id === "sidebar") updatePreferences(current => ({ sidebarVisible: !current.sidebarVisible }))
    else if (id === "project") browse()
    else if (workspaceShortcutIds.includes(id as WorkspaceShortcut)) runWorkspaceShortcut(id as WorkspaceShortcut, searchReturnFocus.current)
  })
  const [desktopEditors, setDesktopEditors] = useState<EditorId[]>([])
  useEffect(() => { if (searchOpen) void installedEditors().then(setDesktopEditors) }, [searchOpen])
  const chordLabel = (chord: string) => shortcutLabel(chord, mac)
  const inChat = Boolean(activeId && inHome)
  const preferredEditor = useLastEditor()
  const openableFolders = project ? projectFolders.flatMap(folder => {
    const access = checkoutAccess(runner, { computerId: folder.hostId, directory: folder.directory }, project.directory, projectId)
    // Name the folder itself so entries for a multi-folder project stay distinct.
    return access ? [{ folder, access, folderName: folder.directory.replace(/\/+$/, "").split("/").pop() || projectName(project) }] : []
  }) : []
  const editorChoices = editors.filter(editor => desktopEditors.includes(editor.id))
    .map(editor => ({ editor, targets: openableFolders.filter(target => target.folder.hostId === "local" || canOpenRemotely(editor)) }))
    .filter(({ targets }) => targets.length)
    .sort((a, b) => Number(b.editor.id === preferredEditor) - Number(a.editor.id === preferredEditor))
  const spotlightActions: SpotlightAction[] = [
    { id: "chat", label: "New chat", icon: <Icon icon={BubbleChatIcon} />, shortcut: chordLabel("mod+n"), pinned: true, run: () => runSpotlight("chat") },
    ...projectId ? [{ id: "temporary", label: "New temporary chat", icon: <Icon icon={Clock01Icon} />, shortcut: chordLabel("mod+shift+n"), keywords: ["temporary", "expiring"], pinned: true, run: () => runSpotlight("temporary") }] : [],
    ...inChat ? [
      ...localWeb ? [] : [{ id: "browser", label: "Open browser tab", icon: <Icon icon={GlobalIcon} />, shortcut: chordLabel("mod+t"), keywords: ["web", "preview", "url"], pinned: true, run: () => runSpotlight("browser") }],
      { id: "terminal", label: "Toggle terminal", icon: <Icon icon={ComputerTerminal01Icon} />, shortcut: mac ? chordLabel("mod+j") : "Ctrl+`", keywords: ["shell"], run: () => runSpotlight("terminal") },
      { id: "workbench", label: "Toggle right sidebar", icon: <Icon icon={LayoutRightIcon} />, shortcut: chordLabel("mod+alt+b"), keywords: ["workbench", "panel"], run: () => runSpotlight("workbench") },
    ] : [],
    ...(inChat || (scratchpadsOpen && effectiveScratchpadsProjectId)) ? [
      { id: "scratchpad", label: "New scratchpad", icon: <Icon icon={Note01Icon} />, keywords: ["note", "markdown", "diagram", "mermaid", "scratchpad"], run: () => runSpotlight("scratchpad") },
    ] : [],
    ...isTauri() && persistence && !connecting ? [{ id: "new-window", label: "New Window", icon: <Icon icon={SquareArrowUpRight02Icon} />, keywords: ["workspace"], run: () => moveToWindow() }] : [],
    ...inChat && selectedSession ? [{ id: "open-split", label: "Open chat in split view", icon: <Icon icon={LayoutRightIcon} />, run: () => runSpotlight("open-split") }] : [],
    ...inHome ? [{ id: "sidebar", label: "Toggle project sidebar", icon: <Icon icon={SidebarLeftIcon} />, shortcut: chordLabel("mod+b"), keywords: ["projects"], run: () => runSpotlight("sidebar") }] : [],
    ...(["navigateBack", "navigateForward"] as const).map(id => ({
      id, label: workspaceShortcuts[id].label, icon: <Icon icon={workspaceIcons[id]} />,
      shortcut: shortcutKey(id, preferences.shortcuts) ? chordLabel(shortcutKey(id, preferences.shortcuts)) : undefined,
      run: () => runSpotlight(id),
    })),
    ...appearanceModes.map(({ value, label, icon, keywords }) => ({
      id: `mode:${value}`, label, icon: <Icon icon={icon} />, hint: preferences.theme === value ? "Current" : undefined,
      keywords: ["appearance", "theme", "mode", ...keywords], run: () => updatePreferences({ theme: value }),
    })),
    { id: "theme", label: "Change theme…", icon: <Icon icon={PaintBoardIcon} />, shortcut: chordLabel(shortcutKey("theme", preferences.shortcuts)), keywords: ["appearance", "color", "palette"], run: () => setThemeSheet(true) },
    { id: "project", label: "Open project", icon: <Icon icon={Folder01Icon} />, shortcut: chordLabel("mod+shift+o"), keywords: ["folder", "add"], run: () => runSpotlight("project") },
    ...inChat ? (["files", "contents", "model", "computer", "permissions", "attention", "fullView", "splitView", "focusPrimaryPane", "focusSecondaryPane"] as const).map(id => ({
      id, label: workspaceShortcuts[id].label, icon: <Icon icon={workspaceIcons[id]} />,
      shortcut: shortcutKey(id, preferences.shortcuts) ? chordLabel(shortcutKey(id, preferences.shortcuts)) : undefined,
      run: () => runSpotlight(id),
    })) : [],
    // One command opens the editor list; a project with several folders then asks which folder. Device folders open through the editor's SSH remote.
    ...editorChoices.length ? [{
      id: "editor", label: "Open in editor", icon: <Icon icon={SourceCodeIcon} />, pinned: true,
      keywords: ["ide", "code", "finder", ...editorChoices.map(({ editor }) => editor.label)],
      children: editorChoices.map(({ editor, targets }): SpotlightAction => {
        const base = { id: `editor:${editor.id}`, label: editor.id === "finder" ? "Reveal in Finder" : editor.label, icon: <EditorLogo editor={editor} />, keywords: [editor.label] }
        const open = async (target: (typeof targets)[number]) => { await openInEditor(target.access, editor, target.folder.directory, ""); rememberLastEditor(editor.id) }
        return targets.length === 1 ? { ...base, hint: targets[0].folderName, launch: () => open(targets[0]) }
          : { ...base, children: targets.map(target => ({ id: `${base.id}:${target.folder.hostId}:${target.folder.directory}`, label: target.folderName, hint: computerName(target.folder.hostId), icon: base.icon, keywords: [target.folder.directory], launch: () => open(target) })) }
      }),
    }] : [],
  ]

  const splitSidebar = splitVisible && split && splitChat && selectedSession && chatProject ? (() => {
    const primary = { pane: "primary" as const, side: (split.side === "left" ? "right" : "left") as SplitSide, chat: selectedSession, active: split.activePane === "primary", close: maximizeSplit }
    const secondary = { pane: "secondary" as const, side: split.side, chat: splitChat, active: split.activePane === "secondary", close: closeSplit }
    return {
      panes: split.side === "left" ? [secondary, primary] : [primary, secondary],
      focus: (pane: ChatPane) => { focusChatPane(pane) },
      closeAll: () => { if (split.activePane === "secondary") maximizeSplit(); else closeSplit() },
    }
  })() : undefined
  const selectSessionRef = useRef(selectSession)
  selectSessionRef.current = selectSession
  const stableSelectSession = useCallback((id: string, target?: Project) => selectSessionRef.current(id, target), [])
  const sidebarProjectsRef = useRef(sidebarProjects)
  sidebarProjectsRef.current = sidebarProjects
  const chatCatalogKey = sidebarProjects.flatMap(item => {
    const owner = projectKey(item)
    return item.sessions.filter(chat => summaryOf(chat).hasHistory || chat.importInfo || chat.participantId)
      .map(chat => {
        const parent = sideChatParent(item, chat)
        return `${owner}:${projectName(item)}:${chat.id}:${chat.title}:${chat.updatedAt ?? 0}:${parent?.id ?? ""}:${parent?.title ?? ""}`
      })
  }).join("\n")
  const chatCatalogValue = useMemo(() => chatMentionCatalog(sidebarProjectsRef.current, projectId ?? "", stableSelectSession), [chatCatalogKey, projectId, stableSelectSession])
  const getScratchpadCatalog = useCallback(() => scratchpadCatalog, [scratchpadCatalog])
  const flushForProject = useCallback((prompt: string) => projectId ? scratchpads.flushForPrompt(projectId, prompt) : Promise.resolve(), [projectId, scratchpads.flushForPrompt])
  const findReferencedRef = useRef(findReferencedThread)
  findReferencedRef.current = findReferencedThread
  const importedThreadsKey = registeredProjects.flatMap(item => {
    const owner = projectKey(item)
    return item.sessions.filter(chat => chat.importInfo).map(chat => `${owner}:${chat.id}:${chatVisible(chat) ? 1 : 0}`)
  }).join(",")
  const stableFindReferencedThread = useCallback((nativeId: string) => findReferencedRef.current(nativeId), [importedThreadsKey, session?.importInfo?.sourceHost, session?.importInfo?.sourceHome])

  const hasWorkspace = Boolean(session && projectId && directory)
  const homeNavigation = <CollapsedHomeNavigation nativeOverlay={nativeOverlay}
    canGoBack={navHistory.canGoBack} canGoForward={navHistory.canGoForward} onBack={navHistory.goBack} onForward={navHistory.goForward} />
  const focusWorkbenchToggle = () => requestAnimationFrame(() => rightSidebarToggle.current?.focus({ preventScroll: true }))
  const handleToggleWorkbench = () => { toggleWorkbench(); focusWorkbenchToggle() }
  const closedWorkbenchToggle = session && <WorkbenchToggleSlot chatId={activeId} hasTabs={hasWorkbenchTabs} splitFits={splitFits}
    showWhenOpen={false} toggleSidePane={handleToggleWorkbench} sidePaneToggleRef={rightSidebarToggle} />
  const openWorkbenchToggle = session && <WorkbenchToggleSlot chatId={activeId} hasTabs={hasWorkbenchTabs} splitFits={splitFits}
    showWhenOpen={true} toggleSidePane={handleToggleWorkbench} sidePaneToggleRef={rightSidebarToggle} />
  // The same workbench shortcuts sit in the right gutter when a Normal-width transcript leaves room, and in a header card otherwise.
  const chatTime = (chat: Session) => chat.updatedAt ?? summaryOf(chat).lastTurn?.startedAt ?? 0
  const sortedSideChats = [...relatedChats.filter(chat => !preferences.archivedChats.includes(chat.id))]
    .sort((a, b) => chatTime(b) - chatTime(a))
  // Scratchpads count only when the chat's own messages mention them.
  const mentionedScratchpads = new Set(session?.turns.flatMap(turn => [turn.prompt, ...(turn.steers ?? []).map(steer => steer.prompt)].flatMap(mentionedScratchpadIds))).size
  const pullRequests = useShortcutPullRequests(inHome && session && project && !draft
    ? [...chatHoverGitQueries(project, session, runner?.lastChatRun, preferences.chatGitWork, runner?.workspaceFor).values()] : [])
  const runScript = async (root: FileRoot, script: ProjectScript) => {
    if (!activeId) return
    const local = root.computerId === "local"
    const ports = local && isTauri() ? () => localPorts(root.directory)
      : listDevicePorts && projectId ? () => listDevicePorts(projectId, root) : undefined
    const baseline = await ports?.().catch(() => undefined)
    if (projectId && draft) setDesktop(state => state.newDrafts?.[projectId] ? state :
      { ...state, newDrafts: { ...state.newDrafts, [projectId]: draft } })
    const tab = { id: uid(), root, computer: computerName(root.computerId), command: script.command }
    editTerminalTabs(current => ({ ...current, visible: true, shells: [...current.shells ?? [], tab], active: tab.id }))
    if (ports && baseline) watchNewPort(ports, baseline, port => {
      const url = `http://localhost:${port}`
      showToast({
        tone: "success", title: `${script.name} is running on port ${port}`, description: local ? url : `${url} on ${tab.computer}`,
        actions: [{ label: "Open", run: () => {
          if (localWeb) return openWebPreview({ ...root, url }, projectId, runner)
          editCurrent(current => openWorkbenchTab(current, { id: uid(), kind: "browser", url, ...local ? {} : { preview: { computerId: root.computerId, directory: root.directory, url } } }))
          setWorkbenchVisible(true)
        } }],
      })
    })
  }
  const scriptFolders = useMemo(() => checkouts.filter(({ root }) => root.directory), [checkouts])
  const quickActions: QuickAction[] = session && projectId && directory ? [
    { id: "changes", label: "Changes", icon: GitPullRequestIcon, trailing: <UncommittedDiffTotals trees={trees} />, run: () => showChanges() },
    ...[...pullRequests].map(([label, { ref, root, state }]): QuickAction => ({
      id: `pr:${label}`, label, icon: prIcons[state ?? "open"], iconClassName: prColor(state),
      title: state ? `${label} · ${state} pull request` : `${label} · Pull request`,
      run: () => {
        editCurrent(current => openWorkbenchTab(current, { id: uid(), kind: "github", ref, root, threadId: session.id }))
        setWorkbenchVisible(true)
      },
    })),
    { id: "files", label: "Files", icon: Folder01Icon, run: () => {
      setWorkbenchVisible(true)
      editCurrent(current => openWorkbenchTab(current, { kind: "panel", id: "files" }))
    } },
    { id: "terminal", label: "Terminal", icon: ComputerTerminal01Icon, pressed: terminal, trailing: <QuickCount value={terminalTabs?.shells?.length} label="open terminals" />, run: toggleTerminal },
    ...localWeb ? [] : [{ id: "browser", label: "Browser", icon: Globe02Icon, trailing: <QuickCount value={tabs.filter(tab => tab.kind === "browser").length} label="open browser tabs" />, run: () => { openWorkbenchBrowser() } }],
    { id: "scratchpad", label: "Scratchpad", icon: Note01Icon, trailing: <QuickCount value={mentionedScratchpads} label="scratchpads mentioned in this chat" />, run: () => { openNewScratchpad() } },
    ...draft || sideChatParent(project, session) ? [] : [sortedSideChats.length > 0 ? {
      id: "side-chat", label: "Side chat", icon: MessageMultiple01Icon,
      trailing: <QuickCount value={sortedSideChats.length} label="side chats" />,
      subview: ({ inMenu, rowClassName, header, close }: QuickSubviewContext) => <>
        {header("Side chats", { icon: Add01Icon, label: "New side chat", onSelect: () => { createSideChat(); close() } })}
        {sortedSideChats.map(chat => {
          const delegation = delegationByChild.get(chat.id)
          const run = delegation ? runner?.delegations?.run(delegation) : undefined
          const modelId = run?.modelId ?? delegation?.child.modelId ?? chat.modelId
          const model = runner?.models?.find(entry => entry.id === modelId)
          const lastRun = runner?.lastChatRun?.(chat.id)
          const agent = delegation
            ? (run?.providerKind ?? model?.providerKind ?? lastRun?.provider ?? summaryOf(chat).lastTurn?.providerKind)
            : undefined
          const identity = model?.agentId ?? model?.provider ?? lastRun?.agentId ?? summaryOf(chat).lastTurn?.participantName
          const timestamp = chat.updatedAt ?? summaryOf(chat).lastTurn?.startedAt
          const active = chat.id === visibleSideChatId
          const open = () => { selectSession(chat.id); close() }
          const content = <>
            {agent
              ? <span className="flex size-4 shrink-0 items-center justify-center"><AgentIcon agent={agent} identity={identity} fallback={(identity ?? "A").slice(0, 2).toUpperCase()} size={14} compact /></span>
              : <Icon icon={MessageMultiple01Icon} size={16} />}
            <span className="min-w-0 flex-1 truncate">{chat.title}</span>
            <SessionTime timestamp={timestamp} />
          </>
          return inMenu
            ? <DropdownMenu.Item key={chat.id} onSelect={open} textValue={chat.title} title={chat.title}
                className={`${rowClassName} ${active ? "text-foreground" : ""}`}>{content}</DropdownMenu.Item>
            : <button key={chat.id} type="button" aria-pressed={active} onClick={open} title={chat.title}
                className={rowClassName}>{content}</button>
        })}
      </>,
    } : { id: "side-chat", label: "Side chat", icon: MessageMultiple01Icon, run: () => createSideChat() }],
    {
      id: "run-script", label: "Run Script", icon: PlayIcon,
      subview: ({ inMenu, rowClassName, header }) => <RunMenu key={activeId}
        folders={scriptFolders} custom={project?.runScripts} run={runScript} rowClassName={rowClassName} inMenu={inMenu} header={header}
        unavailable={unavailableName ? `${unavailableName} is unavailable.` : !scriptFolders.length ? "Waiting for a project folder…" : undefined} />,
    },
  ] : []
  const sampleTurn = session && summaryOf(session).lastTurn
  const sampleModelId = session?.modelId ?? sampleTurn?.modelId ?? defaultModel
  const sampleModel = runner?.models?.find(model => model.id === sampleModelId)
  const sidebarSample = {
    project: project && projectName(project),
    agent: sampleModel ? sampleModel.providerKind ?? "codex" : sampleTurn?.providerKind,
    agentId: sampleModel ? sampleModel.agentId ?? sampleModel.provider : sampleTurn?.participantName,
    model: modelNameWithoutReasoning(recordedModelName(sampleModelId, sampleModel?.name)),
  }
  const quickTitle = project ? projectName(project) : ""
  // Normal width with no split or workbench leaves a gutter; the main pane's container width then picks the rail or the card.
  const canQuickGutter = quickActions.length > 0 && preferences.chatWidth === "normal" && !splitVisible
  const quickMenu = quickActions.length > 0 && <QuickActionsMenuSlot chatId={activeId} hasTabs={hasWorkbenchTabs} splitFits={splitFits}
    canGutter={canQuickGutter} title={quickTitle} actions={quickActions} />
  const homeActions = (toggle?: ReactNode) => <HomeHeaderActions
    sideChats={sortedSideChats} visibleSideChatId={visibleSideChatId}
    openSideChat={id => selectSession(id)} quickActions={quickMenu}>{toggle}</HomeHeaderActions>
  const splitTabs = splitVisible && split && splitChat && session && projectId && directory ? {
    primary: [splitTab(session, "primary", mainComputer),
      ...primaryDelegationTabs.map(child => splitTab(child, "primary", child.id === primaryChild?.id ? primaryChildRoute.computer : undefined, session.id))],
    secondary: [splitTab(splitChat, "secondary", splitComputer),
      ...secondaryDelegationTabs.map(child => splitTab(child, "secondary", child.id === secondaryChild?.id ? secondaryChildRoute.computer : undefined, splitChat.id))],
  } : undefined
  const homeHeader = <HomeFloatingHeader
    projects={registeredProjects}
    project={project}
    session={session}
    temporary={Boolean(session?.temporary || (session && preferences.expiresAt[session.id]))}
    navigation={homeNavigation}
    actions={homeActions(closedWorkbenchToggle)}
    nativeOverlay={nativeOverlay}
    onSelectProject={item => {
      const key = projectKey(item)
      setDesktop(state => ({ ...state, projectId: key, draftProjectId: item.active && !chatWindows.isMoved(item.active) ? undefined : key }))
    }}
    onProjectSettings={item => {
      openSettings("project")
      setSettingsProjectId(projectKey(item))
    }}
    onOpenProject={browse}
    onRename={project && session && project.sessions.some(chat => chat.id === session.id) && !chatWindows.isMoved(session.id)
      ? title => updateSession(projectKey(project), session.id, chat => ({ ...chat, title, titleRenamed: true }))
      : undefined}
    chatMenu={project && session && project.sessions.some(chat => chat.id === session.id) ? {
      archived: preferences.archivedChats.includes(session.id),
      pin: session.temporary || preferences.expiresAt[session.id] ? undefined : {
        pinned: preferences.pinnedChats.includes(session.id),
        // Pinning moves a manually completed chat out of Completed and into Pinned, as in the sidebar.
        toggle: () => updatePreferences(current => {
          if (current.pinnedChats.includes(session.id)) return { pinnedChats: current.pinnedChats.filter(id => id !== session.id) }
          const { [session.id]: _completed, ...chatLifecycle } = current.chatLifecycle
          return { pinnedChats: [...current.pinnedChats, session.id], chatLifecycle }
        }),
      },
      onAction: (action, trigger) => chatAction(session.id, action, trigger, project),
    } : undefined}
  />
  const backgroundLaunchNotice = drafting && backgroundLaunch && backgroundLaunch.projectId === projectId ? <div role="status"
    className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-border/30 bg-card/70 px-3 py-1.5 text-xs text-muted-foreground">
    <span className="min-w-0 truncate">Started “{backgroundLaunch.title}” in a new chat.</span>
    <div className="flex shrink-0 items-center gap-1">
      <Button type="button" size="xs" variant="ghost" onClick={() => {
        const { chatId } = backgroundLaunch
        setBackgroundLaunch(undefined)
        selectSession(chatId)
      }}>Open</Button>
      <Button type="button" size="xs" variant="ghost" onClick={() => setBackgroundLaunch(undefined)}>Dismiss</Button>
    </div>
  </div> : undefined
  const splitNotice = (splitFeedback || (splitChat && !splitVisible) || splitBlocksWorkbench) && <div role="status" className="flex shrink-0 items-center justify-between gap-3 border-b border-border/30 px-3 py-1.5 text-xs text-muted-foreground">
    <span>{splitFeedback || (splitVisible ? "Widen the workspace or close the split to show the right sidebar." : "Widen the workspace to restore the second chat.")}</span>
    {splitFeedback
      ? <Button size="xs" variant="ghost" onClick={() => setSplitFeedback("")}>Dismiss</Button>
      : <Button size="xs" variant="ghost" onClick={closeSplit}>Close split</Button>}
  </div>

  function resolveWarningChat(threadId: string): WarningChatTarget | undefined {
    for (const owner of desktop.projects) {
      const chat = owner.sessions.find(item => item.id === threadId && chatVisible(item))
      if (!chat) continue
      const ownerId = projectKey(owner)
      return {
        title: chat.title || "New session",
        project: projectName(owner),
        active: running.has(chat.id) || inflight.current.has(chat.id),
        open: () => { void selectSession(chat.id, owner) },
        stop: async () => {
          if (chat.queued) updateSession(ownerId, chat.id, current => ({ ...current, queued: current.queued && { ...current.queued, held: true } }))
          const turnId = chat.turns.at(-1)?.id
          if (turnId) setSessionPause(turnId, true)
          if (runner?.stop && (chat.participantId || chat.importInfo?.continuation !== "history-only")) {
            try { await runner.stop(chat.id) }
            catch (error) { if (turnId) setSessionPause(turnId, false); throw error }
          } else inflight.current.get(chat.id)?.abort()
        },
      }
    }
    return undefined
  }

  function resolveWarningTerminal(sessionId: string): WarningTerminalTarget | undefined {
    for (const owner of desktop.projects) {
      const id = projectKey(owner)
      const draft = desktop.newDrafts?.[id]
      const chats = owner.sessions.filter(chat => chatVisible(chat))
      for (const chat of draft ? [...chats, draft] : chats) {
        const shell = (chatTerminals[chat.id]?.shells ?? []).find(item => item.id === sessionId && item.owner)
        if (!shell) continue
        return {
          label: `${projectName(owner)} · ${chat.title || "New session"}`,
          open: () => {
            revealTerminal(chat.id, shell.id)
            if (chat === draft) {
              setDesktop(state => ({ ...state, projectId: id, draftProjectId: id }))
              closeSettings()
            } else void selectSession(chat.id, owner)
          },
          stop: async () => {
            await closeShell(shell, checkoutAccess(runner, shell.root, owner.directory, id))
            removeTerminal(chat.id, shell.id)
          },
        }
      }
    }
    return undefined
  }

  return (
    <LiveTurns.Provider value={live}><ChatHistoryContext.Provider value={historyControls}><WorkspaceAccessContext.Provider value={workspace}><DeviceWarningsProvider devices={devices} client={hubClient} computerName={computerName} resolveChat={resolveWarningChat} resolveTerminal={resolveWarningTerminal} openWorktrees={() => openSettings("worktrees")}><div ref={desktopRoot} className="flex h-full min-h-0 min-w-0 flex-row overflow-clip" onDrop={event => {
      if (event.dataTransfer.types.includes("Files")) event.preventDefault()
    }} onDragOver={event => {
      if (!event.defaultPrevented && event.dataTransfer.types.includes("Files")) {
        event.preventDefault()
        event.dataTransfer.dropEffect = "none"
      }
    }}>
      {worktreeActivity?.(ownsChat)}
      <HomeDestinationStrip
        destination={destination}
        select={openDestination}
        loading={connecting || opening || source.loading || (project?.sessions.some(isChatWorking) ?? false) || trees.some(tree => tree.busy)}
        nativeOverlay={nativeOverlay}
        inHome={inHome}
      />
      {/* Share one viewport so Home and the cached Apps catalog keep their layout on navigation.
          `h-full` gives the row a definite height. A stretched one makes WebKit lay out the whole workspace twice, at two heights, on every change. */}
      <div className="relative grid h-full min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] overflow-clip">
        <HomeResizableLayout inHome={inHome} onCommitWidth={commitSidebarWidth}
          sidebarContent={
            <ProjectSidebar lifecycle={lifecycle} planDecisions={planDecisions} delegations={delegations} queue={queuedRuns} chatTerminals={chatTerminals} lastChatRun={runner?.lastChatRun} readSource={readSource} workspaceFor={runner?.workspaceFor} chatWorktree={runner?.chatWorktree} projects={sidebarProjects} project={chatProject && { ...chatProject, active: session?.id }} drafting={drafting} opening={opening} browse={browse}
              remoteHost={(owner, chat) => runner?.remoteExecutionHost?.(owner.directory, chat.id, chat.id === activeId ? chat.participantId : undefined, chat.id === activeId || !summaryOf(chat).hasHistory ? chat.modelId : undefined, chat.id === activeId ? computer : undefined)}
              connected={Boolean(runner)} running={workingChats}
              onProjectAction={(project, action, trigger) => {
                if (action === "settings") {
                  openSettings("project")
                  setSettingsProjectId(projectKey(project))
                } else setProjectDialog({ action, projectId: projectKey(project), trigger })
              }}
              selectSession={selectSidebarChat} splittable={canSplit} startChatDrag={startChatDrag} splitView={splitSidebar} openPullRequest={openPullRequest} temporarySession={startTemporaryChat} addSession={newSession} newProjectSession={project => { setDestination("home"); setDesktop(state => ({ ...state, projectId: projectKey(project), draftProjectId: projectKey(project) })) }} onChatAction={chatAction} movable={chatMovable} markCompleted={markCompleted}
              nativeOverlay={nativeOverlay} toggleSidebar={() => updatePreferences(current => ({ sidebarVisible: !current.sidebarVisible }))}
              canGoBack={navHistory.canGoBack} canGoForward={navHistory.canGoForward} onBack={navHistory.goBack} onForward={navHistory.goForward} />
          }
          mainContent={
            <div className="flex h-full min-w-0 flex-col">
              <HomeMainSurface mainRef={inHome ? mainRef : undefined} chatId={activeId} hasTabs={hasWorkbenchTabs} splitFits={splitFits}
                canGutter={canQuickGutter} quickTitle={quickTitle} quickActions={quickActions}>
                {!hasWorkspace && !splitTabs && homeHeader}
                {!hasWorkspace && !splitTabs && splitNotice && <div className="mt-[44px] shrink-0">{splitNotice}</div>}
                {session && projectId && directory
                  ? <ChatMentionCatalog.Provider value={chatCatalogValue}><ModelMentionCatalog.Provider value={runner?.models ?? noModels}><ScratchpadMentionCatalog.Provider value={getScratchpadCatalog}><FlushScratchpads.Provider value={flushForProject}><FindReferencedThread.Provider value={stableFindReferencedThread}><Workspace key={session.id} runScript={runScript} customScripts={project?.runScripts} computer={mainComputer} switchingComputer={!!movingTo || (follow && !mainComputer)} openDelegation={selectSession} delegationComputerName={computerName} directory={directory} projectId={projectId} prWritingModelId={project?.prWritingModelId ?? undefined} projectFolders={projectFolders} projectComputers={rows} session={session} runner={runner} running={running.has(session.id) || inflight.current.has(session.id)}
                      projectSelector={<DropdownMenu.Root modal={false}>
                        <DropdownMenu.Trigger asChild><button type="button" className="inline cursor-pointer rounded-sm px-1 [font:inherit] text-inherit hover:bg-muted focus-visible:bg-muted" aria-label={`Change project, currently ${projectName(project!)}`}>{projectName(project!)}</button></DropdownMenu.Trigger>
                        <DropdownMenu.Portal><WorkspaceMenu align="center" sideOffset={5}>
                          {registeredProjects.map(item => <DropdownMenu.Item key={projectKey(item)} onSelect={() => {
                            setDesktop(state => ({ ...state, projectId: projectKey(item), draftProjectId: projectKey(item) }))
                          }}>{projectName(item)}</DropdownMenu.Item>)}
                        </WorkspaceMenu></DropdownMenu.Portal>
                      </DropdownMenu.Root>}
                      openBrowserSettings={() => openSettings("browser")}
                      openAgentSettings={() => openSettings("agent", mainComputer?.id)} openUsageSettings={() => openSettings("usage")}
                      sourceAccountId={source.accountId} sourceImage={source.readImage} sourceError={source.error} sourceLoading={source.loading} retrySource={source.retry}
                      runtimeRequests={draft ? undefined : runtimeRequests?.(session, hiddenDelegations.filter(task => task.parentThreadId !== visibleSideChatId))}
                      loading={connecting || opening || source.loading || loadingReview}
                      splitFits={splitFits} chatNotice={splitNotice} emptyNotice={backgroundLaunchNotice} header={{ nativeOverlay, chat: homeHeader, navigation: homeNavigation, actions: openWorkbenchToggle, fullViewActions: homeActions(openWorkbenchToggle) }}
                      terminal={terminal} terminalTabs={terminalTabs ?? {}} editTerminalTabs={editTerminalTabs} trees={trees}
                      reviewChat={reviewChat} reviewTrees={reviewChat ? paneTrees : undefined}
                      sideChats={relatedChats} sideChatAction={(id, action, trigger) => chatAction(id, action, trigger, chatProject)} isChatWorking={isChatWorking}
                      createSideChat={draft || sideChatParent(project, session) ? undefined : createSideChat}
                      movesCode={selectionMovesCode}
                      chooseComputer={mainDelegation || movingTo ? undefined : chooseComputer}
                      onCloseSideChat={discardEmptySideChat}
                      scratchpads={scratchpads}
                      onDeleteScratchpad={async id => {
                        await scratchpads.deletePad(projectId, id)
                        removeScratchpadTabs(projectId, tab => tab.kind === "scratchpad" && tab.scratchpadId === id)
                      }}
                      onDiscardScratchpadDraft={draftId => {
                        scratchpads.discardDraft(projectId, draftId)
                        removeScratchpadTabs(projectId, tab => tab.kind === "scratchpad" && tab.draftId === draftId)
                      }}
                      renderSideChat={chat => renderChatPane(chat)}
                      split={splitTabs && split && splitChat ? {
                        id: splitChat.id, side: split.side, width: workspaceWidth, ratio: split.ratio, activePane: split.activePane,
                        content: renderChatPane(splitChat, true), tabs: splitTabs, activate: activatePane,
                        delegatedContent: {
                          primary: primaryChild && renderChatPane(primaryChild, false, "primary"),
                          secondary: secondaryChild && renderChatPane(secondaryChild, true, "secondary"),
                        },
                        swap: <IconButton size="icon-xs" label="Swap panes" title="Swap panes" onClick={swapSplit}><Icon icon={ArrowLeftRightIcon} /></IconButton>,
                        actions: <div className="flex shrink-0 items-center gap-1"><TitlebarNotices />{quickMenu}{closedWorkbenchToggle}</div>,
                        resize: ratio => setSplit(current => current && current.ratio !== ratio ? { ...current, ratio } : current),
                      } : undefined}
                      accessSplitRoot={splitRootAccess}
                      routeControls={routeControls}
                      showWorkbench={() => setWorkbenchVisible(true)}
                      onLastWorkbenchTabClose={focusWorkbenchToggle}
                      onBrowserCloseError={() => setCleanupError(true)}
                      edit={editCurrent}
                      send={(prompt, mode, operation, keepDraft, attachments, resumeOf, temporary, background) => run(session, prompt, mode, computer, operation, keepDraft, attachments, undefined, resumeOf, temporary, projectId, directory, background)}
                      sendCompare={runner?.delegations?.startCompare ? (prompt, modelIds, attachments) => sendCompare(session, prompt, modelIds, attachments) : undefined}
                      keepCompare={runner?.delegations?.keepCompare ? taskId => keepCompare(taskId) : undefined}
                      judgeCompare={runner?.delegations?.judgePrompt ? (groupId, modelId) => judgeCompare(session, groupId, modelId) : undefined}
                      editFrom={(turnId, prompt, attachments) => editFrom(session, turnId, prompt, computer, attachments)} stop={() => stopChat(session)}
                      showChanges={showChanges}
                      closeTerminal={toggleTerminal} /></FindReferencedThread.Provider></FlushScratchpads.Provider></ScratchpadMentionCatalog.Provider></ModelMentionCatalog.Provider></ChatMentionCatalog.Provider>
                  : <SessionRouteFrame>
                      <SessionPanelFrame>
                        <div className="flex flex-1 flex-col items-center px-5 pt-16 pb-8">
                          <Empty>
                            <EmptyHeader>
                              <EmptyTitle className="text-[length:22px] tracking-[-.035em]">{project ? "Start a conversation" : "Open a project"}</EmptyTitle>
                              <EmptyDescription className="max-w-80">{project ? "Create a new session to plan or work on this project." : "Choose folders on this computer or a connected device."}</EmptyDescription>
                            </EmptyHeader>
                            <EmptyContent><Button onClick={project ? newSession : browse} disabled={opening}>
                              {project ? "New chat" : "Open project"}
                            </Button></EmptyContent>
                          </Empty>
                        </div>
                      </SessionPanelFrame>
                    </SessionRouteFrame>}
                {inHome && (!session || !projectId || !directory) && <SwipeIndicator />}
              </HomeMainSurface>
            </div>
          }
        />
        {scratchpadsOpen && <main ref={mainRef} tabIndex={-1} className="relative col-start-1 row-start-1 flex min-h-0 min-w-0 flex-col bg-background">
          <ScratchpadsPage
            projects={registeredProjects}
            projectId={effectiveScratchpadsProjectId}
            scratchpads={scratchpads}
            runner={runner}
            nativeOverlay={nativeOverlay}
            openTarget={openScratchpad}
            galleryHeader={<DestinationHeader
              nativeOverlay={nativeOverlay}
              canGoBack={navHistory.canGoBack}
              canGoForward={navHistory.canGoForward}
              onBack={navHistory.goBack}
              onForward={navHistory.goForward}
            />}
            openProjectPicker={<ProjectBreadcrumbPicker
              projects={registeredProjects}
              project={scratchpadsProject}
              onSelectProject={item => {
                setScratchpadsProjectId(projectKey(item))
                setOpenScratchpad(undefined)
              }}
              onOpenProject={browse}
            />}
            onOpenPad={(projectId, id) => {
              setScratchpadsProjectId(projectId)
              setOpenScratchpad({ kind: "pad", id })
            }}
            onOpenDraft={(projectId, draftId) => {
              setScratchpadsProjectId(projectId)
              setOpenScratchpad({ kind: "draft", draftId })
            }}
            onCloseOpen={() => {
              const prev = navHistory.previousEntry
              if (prev?.destination === "scratchpads" && !prev.scratchpadId && !prev.draftId) {
                navHistory.goBack()
              } else {
                setOpenScratchpad(undefined)
              }
            }}
            onSavedDraft={padId => setOpenScratchpad({ kind: "pad", id: padId })}
            onDeletePad={async (targetProjectId, padId) => {
              await scratchpads.deletePad(targetProjectId, padId)
              removeScratchpadTabs(targetProjectId, tab => tab.kind === "scratchpad" && tab.scratchpadId === padId)
            }}
            onDiscardDraft={(targetProjectId, draftId) => {
              scratchpads.discardDraft(targetProjectId, draftId)
              removeScratchpadTabs(targetProjectId, tab => tab.kind === "scratchpad" && tab.draftId === draftId)
            }}
            onAddToChat={addScratchpadToChat}
            onOpenProject={browse}
          />
          <SwipeIndicator />
        </main>}
        {(appsOpen || appsVisited) && <main ref={appsOpen ? mainRef : undefined} tabIndex={-1} inert={!appsOpen}
          className={`relative col-start-1 row-start-1 flex min-h-0 min-w-0 flex-col bg-background ${appsOpen ? "" : "invisible"}`}>
          {pluginsPage ? pluginsPage(
            <SidebarHeader nativeOverlay={nativeOverlay} canGoBack={navHistory.canGoBack} canGoForward={navHistory.canGoForward} onBack={navHistory.goBack} onForward={navHistory.goForward} />,
            <><DestinationHeader nativeOverlay={nativeOverlay} />{appsOpen && <SwipeIndicator />}</>,
            appsOpen,
            splitVisible && split?.activePane === "secondary" ? splitProject : project,
          ) : <>
            <DestinationHeader nativeOverlay={nativeOverlay}
              canGoBack={navHistory.canGoBack} canGoForward={navHistory.canGoForward}
              onBack={navHistory.goBack} onForward={navHistory.goForward} />
            <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">Connect to the hub to browse apps and skills.</div>
            {appsOpen && <SwipeIndicator />}
          </>}
        </main>}
        {settingsVisited && <main ref={settingsOpen ? mainRef : undefined} tabIndex={-1} inert={!settingsOpen}
          className={`relative col-start-1 row-start-1 flex min-h-0 min-w-0 flex-col bg-background ${settingsOpen ? "" : "invisible"}`}>
          <SettingsPage active={settingsOpen} activeSection={settingsSection} selectSection={setSettingsSection} runner={runner} sidebarSample={sidebarSample}
            sidebarHeader={<SidebarHeader nativeOverlay={nativeOverlay} canGoBack={navHistory.canGoBack} canGoForward={navHistory.canGoForward} onBack={navHistory.goBack} onForward={navHistory.goForward} />}
            header={<><DestinationHeader nativeOverlay={nativeOverlay} />{settingsOpen && <SwipeIndicator />}</>}
            panels={settingsOpen ? settingsPanels?.(desktop, setDesktop, saveProjectFolders, browse, selectedHostId, settingsProjectId, settingsSection === "updates" || settingsSection === "worktrees" ? settingsTerminalTabs() : [], settingsHost) : undefined} />
        </main>}
      </div>
      {dragOverlay}
      <ThemeSheet open={themeSheet} onClose={() => setThemeSheet(false)} />
      <SessionSearch project={chatProject} actions={spotlightActions} open={searchOpen} onOpenChange={setSearchOpen} select={id => { setDestination("home"); void selectSidebarChat(id) }}
        splitMode={splitSearch} canSplit={chat => Boolean(project && canSplit(chat, project) && chat.id !== visibleChatId && (!splitVisible || chat.id !== splitChat?.id))}
        selectSplit={id => void openSplit(id)} openSettings={section => {
        searchOpenedSettings.current = true
        openSettings(section)
        if (!settingsOpen) settingsReturnFocus.current = searchReturnFocus.current
      }} restoreFocus={() => {
        if (searchOpenedSettings.current) {
          searchOpenedSettings.current = false
          requestAnimationFrame(() => mainRef.current?.querySelector<HTMLElement>('[data-slot="settings-section"][data-state="active"] h2')?.focus())
          return
        }
        const trigger = searchReturnFocus.current
        if (trigger?.isConnected) trigger.focus()
        else mainRef.current?.focus()
      }} />
      {folderDialog && <CreateProjectDialog initialFolder={folderDialog.initialFolder} projects={desktop.projects} client={projectFolderClient} save={registerProject}
        close={() => setFolderDialog(undefined)} returnFocus={projectReturnFocus.current} />}
      {dialogProject && projectDialog?.action === "folders" && <ProjectFoldersDialog key={projectDialog.projectId}
        project={dialogProject} client={projectFolderClient} onGitSignIn={id => openSettings("devices", id)}
        update={folders => saveProjectFolders(projectKey(dialogProject), folders)} close={() => setProjectDialog(undefined)}
        returnFocus={projectDialog.trigger} />}
      {dialogProject && projectDialog?.action === "rename" && <ProjectRenameDialog project={dialogProject} returnFocus={projectDialog.trigger}
        update={name => setDesktop(state => editProject(state, projectKey(dialogProject), project => ({ ...project, name })))}
        close={() => setProjectDialog(undefined)} />}
      <Dialog open={Boolean(dialogProject && projectDialog?.action === "delete")} onOpenChange={open => { if (!open) setProjectDialog(undefined) }}>
        <DialogContent onCloseAutoFocus={event => {
          event.preventDefault()
          if (projectDialog?.trigger.isConnected) projectDialog.trigger.focus()
          else mainRef.current?.focus()
        }}>
          <DialogHeader>
            <DialogTitle>Delete {dialogProject ? projectName(dialogProject) : "project"}?</DialogTitle>
            <DialogDescription>This permanently deletes the project and its saved Helios chats. Project folders and their files stay on their computers.</DialogDescription>
            {dialogProject?.sessions.some(chat => running.has(chat.id)) && <p className="text-sm text-muted-foreground">Stop the project’s active sessions before deleting it.</p>}
            {projectHasDetachedChat && <p className="text-sm text-muted-foreground">Close the project’s detached chat windows before deleting it.</p>}
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setProjectDialog(undefined)}>Cancel</Button>
            <Button variant="destructive" disabled={projectHasDetachedChat || dialogProject?.sessions.some(chat => running.has(chat.id))} onClick={() => {
              if (!dialogProject) return
              setDesktop(state => {
                const newDrafts = { ...state.newDrafts }
                const id = projectKey(dialogProject)
                delete newDrafts[id]
                return { ...state, projects: state.projects.filter(item => projectKey(item) !== id), newDrafts,
                  projectId: state.projectId === id ? undefined : state.projectId,
                  draftProjectId: state.draftProjectId === id ? undefined : state.draftProjectId }
              })
              setProjectDialog(undefined)
            }}>Delete project</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(chatDialog)} onOpenChange={(open) => { if (!open) setChatDialog(undefined) }}>
        <DialogContent showCloseButton={false} aria-describedby={chatDialog?.kind === "rename" ? undefined : "delete-chat-description"} onCloseAutoFocus={(event) => {
          event.preventDefault()
          const trigger = chatReturnFocus.current
          if (trigger?.isConnected) trigger.focus()
          else mainRef.current?.focus()
        }}>
          <form className="flex flex-col gap-4" onSubmit={(event) => { event.preventDefault(); void confirmChatAction() }}>
            <DialogHeader>
              <DialogTitle>{chatDialog?.kind === "rename" ? "Rename session" : "Delete session?"}</DialogTitle>
              {chatDialog?.kind === "delete" && <DialogDescription id="delete-chat-description">“{chatDialog.title}” and its local messages and draft will be permanently deleted.</DialogDescription>}
            </DialogHeader>
            {chatDialog?.kind === "rename" && <div className="flex flex-col gap-2">
              <Label htmlFor="chat-name">Session name</Label>
              <Input id="chat-name" required pattern={".*\\S.*"} maxLength={120} value={chatName} onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => { setChatName(event.target.value) }} />
            </div>}
            {chatDialog?.kind === "delete" && runner?.chatWorktree?.(chatDialog.id) && <div className="flex items-center justify-between gap-3">
              <Label htmlFor="delete-chat-worktree" className="flex flex-col items-start gap-0.5">
                <span>Also remove its worktree</span>
                <span className="text-xs font-normal text-muted-foreground">Keeps the branch {runner?.chatWorktree?.(chatDialog.id)?.branch}. Uncommitted changes block removal.</span>
              </Label>
              <Switch id="delete-chat-worktree" checked={removeWorktree} onCheckedChange={setRemoveWorktree} />
            </div>}
            {chatDialogError && <p role="alert" className="text-sm text-destructive">{chatDialogError}</p>}
            <DialogFooter>
              <Button type="button" variant="ghost" disabled={deletingChat} onClick={() => setChatDialog(undefined)}>Cancel</Button>
              <Button type="submit" disabled={deletingChat} variant={chatDialog?.kind === "rename" ? "default" : "destructive"}>
                {chatDialog?.kind === "rename" ? "Save" : deletingChat ? "Deleting…" : "Delete session"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div></DeviceWarningsProvider></WorkspaceAccessContext.Provider></ChatHistoryContext.Provider></LiveTurns.Provider>
  )
}
