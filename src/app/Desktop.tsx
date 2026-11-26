import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { visibleConversationTurns } from "@/shared/conversationHistory"
import { GitMenu } from "@/features/Workbench"
import { closeShell, useTerminalTabs, type SavedTerminalTab } from "@/features/Terminal"
import { compareProjectFolders, projectVisible, type ProjectFolder } from "@/shared/hub"
import { checkoutAccess, localFolderAccess, WorkspaceAccessContext, useWorkspaceAccess } from "@/features/Hub"
import { invoke, isTauri } from "@tauri-apps/api/core"
import { Alert02Icon, GithubIcon, MessageMultiple01Icon, Settings01Icon } from "@hugeicons/core-free-icons"
import { useDefaultLayout } from "react-resizable-panels"
import { DropdownMenu } from "radix-ui"
import { Icon } from "@/components/ui/icon"
import { IconButton } from "@/components/IconButton"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { useSourceChat } from "@/features/Hub"
import { PendingApprovals } from "@/features/Hub"
import { SideChatPane } from "@/features/Hub"
import { CreateProjectDialog, ProjectFoldersDialog, type ProjectFolderClient } from "@/features/Hub"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ResizableGroup, ResizablePanel } from "@/components/ui/resizable"
import { WorkspaceDivider } from "./WorkspaceDivider"
import { usePreferences } from "@/shared/PreferencesProvider"
import { SettingsPage, type SettingsPanels } from "@/features/Settings"
import { ProjectRenameDialog } from "@/features/Settings"
import type { SettingsSection } from "@/features/Settings"
import { lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import type { Dispatch, SetStateAction } from "react"
import { closeBrowser, discardBrowser, fileRootKey, useComputerWorkingTrees, type WorkingTree } from "@/features/Workbench"
import { Titlebar } from "./DesktopChrome"
import { ProjectSidebar } from "./Sidebar/ProjectSidebar"
import { ComputerSelector } from "./ComputerSelector"
import { useSideChatRoute } from "./useSideChatRoute"
import type { WorkspaceAccess, WorkspaceComputer } from "@/shared/hosts"
import type { ChatOperation, Mode, RunnerUpdate, WorkspaceRunner } from "@/shared/runner"
import type { ChatAttachment } from "@/shared/chatAttachments"
import { SessionPanelFrame, SessionRouteFrame } from "@/components/SessionFrame"
import { Workspace } from "./Workspace"
import { FindReferencedThread, type RuntimeComposerPanels } from "@/features/Conversations"
import {
  addSession, closeSession, copyTurns, deleteSession, editProject, editSession, loadDesktop,
  openSession, projectKey, saveDesktop, SessionSearch, sideChatParent, uid, workbenchTabs,
} from "@/features/Sessions"
import { projectName, type Project, type Session, type ThreadAction, type Turn } from "@/features/Sessions"
import { accountDevice, modelRunsOn } from "@/shared/devices"
import { activeRun, delegationHoldsChat } from "@/shared/runtime"
import { activeWorkbenchTab, newSessionDraft, openWorkbenchTab, selectWorkbenchTab } from "@/features/Sessions"
import type { DesktopState, SessionEdit } from "@/features/Sessions"

import { workbenchParent } from "@/features/Sessions"
import { delegationWait, type DelegationView } from "@/shared/delegation"
import type { GitHubLocation } from "@/features/GitHub"
import { WebLinkNavigation, type WebLinkCheckout } from "@/components/WebLink"
import { gitHubReferenceFromUrl, type GitHubReference, gitHubItemUrl, quotedGitHubContext, sameGitHubItem, type GitHubDetail, type GitHubDiffLine, type GitHubItem, type GitHubKind, type GitHubLink, type GitHubScope, type GitHubTarget } from "@/shared/github"

const GitHubWorkspace = lazy(() => import("@/features/GitHub/GitHubWorkspace"))

function openChat(project: Project, id: string, delegations: readonly DelegationView[] = []): Project {
  const parent = workbenchParent(project, project.sessions.find(chat => chat.id === id), delegations)
  if (!parent) return openSession(project, id)
  return editSession(openSession(closeSession(project, id), parent.id), parent.id, session =>
    openWorkbenchTab(session, { kind: "side-chat", id: `side-chat:${id}`, chatId: id }))
}

function chatVisible(chat: Session, showAgentNativeThreads: boolean) {
  return showAgentNativeThreads || !chat.importInfo || chat.turns.some(turn => !turn.id.startsWith("import-"))
}

type SaveProjectFolders = (projectId: string, folders: ProjectFolder[]) => Promise<void>

export function Desktop({ runner, initialState, persistence, projectFolderClient, settingsPanels, runtimeRequests, readSource, connecting = false }: {
  runner?: WorkspaceRunner
  initialState?: DesktopState
  persistence?: { save: (state: DesktopState) => Promise<void>; expireChat: (state: DesktopState, id: string) => Promise<boolean> }
  projectFolderClient?: ProjectFolderClient
  settingsPanels?: (state: DesktopState, restore: Dispatch<SetStateAction<DesktopState>>, saveFolders: SaveProjectFolders, browse: () => void, hostId: string | undefined, initialProjectId: string | undefined, terminals: SavedTerminalTab[]) => SettingsPanels
  runtimeRequests?: (thread: Pick<Session, "id" | "title">, hiddenDelegations: readonly DelegationView[]) => RuntimeComposerPanels
  readSource?: import("@/shared/imports").ReadSourceChat
  connecting?: boolean
}) {
  const [desktop, setDesktop] = useState(() => initialState ?? loadDesktop())
  const { preferences, update: updatePreferences } = usePreferences()
  const { sidebarVisible: sidebar, contextVisible, defaultMode, defaultModel, showAgentNativeThreads, browserRemember } = preferences
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [githubLocation, setGitHubLocation] = useState<GitHubLocation>()
  const [settingsProjectId, setSettingsProjectId] = useState<string>()
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("general")
  const [selection, setSelection] = useState<{ projectId?: string; computer?: WorkspaceComputer }>()
  const [computerRows, setComputerRows] = useState<{ projectId: string; rows: WorkspaceComputer[] }>()
  const [searchOpen, setSearchOpen] = useState(false)
  const settingsReturnFocus = useRef<HTMLElement>(null)
  const searchReturnFocus = useRef<HTMLElement>(null)
  const searchOpenedSettings = useRef(false)
  const chatReturnFocus = useRef<HTMLElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const rightSidebarToggle = useRef<HTMLButtonElement>(null)
  const [chatDialog, setChatDialog] = useState<{ kind: "rename" | "delete"; projectId: string; id: string; title: string }>()
  const [chatName, setChatName] = useState("")
  const [projectDialog, setProjectDialog] = useState<{ action: "rename" | "folders" | "delete"; projectId: string; trigger: HTMLElement }>()
  const [folderRefresh, setFolderRefresh] = useState(0)
  const projectSave = useRef<{ next: Project; previous?: Project; resolve: () => void; reject: (error: unknown) => void }>(undefined)
  const projectReturnFocus = useRef<HTMLElement>(null)
  const [opening, setOpening] = useState(false)
  const [folderError, setFolderError] = useState("")
  const [storageError, setStorageError] = useState("")
  const [cleanupError, setCleanupError] = useState(false)
  const expiringChats = useRef(new Set<string>())
  const inflight = useRef(new Map<string, AbortController>())
  const [running, setRunning] = useState<ReadonlySet<string>>(new Set())
  const pendingApprovals = useContext(PendingApprovals)

  useEffect(() => runner?.subscribe?.(runs => {
    setRunning(new Set(runs.filter(r => !r.assignmentId && activeRun(r.state)).map(r => r.threadId)))
    const tasks = runner.delegations?.views() ?? []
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
        return { ...project, sessions: sessions.map(session => {
          const updates = runs.filter(r => r.threadId === session.id)
          if (!updates.length) return session
          const ids = new Set(updates.map(r => r.id))
          const turns = [...session.turns.filter(t => !ids.has(t.id)), ...updates.map(r => r.turn)]
          const latest = updates.at(-1)
          const planId = latest?.turn.implementationPlanId
          const lastTurn: Turn | undefined = session.turns.at(-1)
          const enterAgent = planId && latest.modelId === session.modelId && (!session.agentMode || session.agentMode === "plan") &&
            !lastTurn?.pendingAdmission && session.turns.find(turn => turn.id === latest.id)?.implementationPlanId !== planId
          if (!enterAgent && JSON.stringify(turns) === JSON.stringify(session.turns)) return session
          changed = true
          return enterAgent ? { ...session, turns, mode: "build" as const, agentMode: "agent" } : { ...session, turns }
        }) }
      })
      return changed ? { ...state, projects } : state
    })
  }), [runner])

  const [followingComputer, setFollowingComputer] = useState<{ key: string; target?: WorkspaceComputer; error?: string }>()
  const [reviewChatId, setReviewChatId] = useState<string>()
  const registeredProjects = desktop.projects.filter(projectVisible)
  const dialogProject = registeredProjects.find(p => projectKey(p) === projectDialog?.projectId)
  const project = registeredProjects.find(item => projectKey(item) === desktop.projectId)
  const chatProject = useMemo(() => project && (showAgentNativeThreads ? project : {
    ...project, sessions: project.sessions.filter(chat => chatVisible(chat, false)),
  }), [project, showAgentNativeThreads])
  const directory = project?.directory
  const projectId = project && projectKey(project)
  const recordedHost = project?.hostId ?? "local"
  const additionalFolders = project?.folders
  const projectFolders = useMemo(() => directory
    ? [{ hostId: recordedHost, directory }, ...additionalFolders ?? []].sort(compareProjectFolders) : [], [directory, recordedHost, additionalFolders])
  const rows = computerRows?.projectId === projectId ? computerRows?.rows : undefined
  const activeSelection = selection?.projectId === projectId ? selection : undefined
  const chosen = activeSelection?.computer
  const delegations = runner?.delegations?.views() ?? []
  const activeChat = chatProject?.sessions.find(chat => chat.id === project?.active)
  const visibleSelection = workbenchParent(chatProject, activeChat, delegations) ?? activeChat
  const drafting = Boolean(chatProject && (desktop.draftProjectId === projectId || !chatProject.sessions.length ||
    (project?.active && !visibleSelection)))
  const savedDraft = projectId ? desktop.newDrafts?.[projectId] : undefined
  const pinnedWorktree = (drafting ? savedDraft : visibleSelection)?.githubWorktree
  const draftGitHubCheckout = drafting && !activeSelection ? savedDraft?.githubLinks?.[0] : undefined
  const worktreeDirectory = pinnedWorktree && !drafting && visibleSelection ? runner?.lastChatRun?.(visibleSelection.id)?.directory : undefined
  const follow = Boolean(!pinnedWorktree && visibleSelection && !drafting && runner?.computerFor && (activeSelection ? !chosen :
    visibleSelection.participantId || visibleSelection.turns.at(-1)?.participantId || visibleSelection.importInfo))
  const preferredModel = (drafting ? savedDraft?.modelId : visibleSelection?.modelId) ?? defaultModel
  const preferredHost = preferredModel ? accountDevice(preferredModel.split("/")[0])?.hostId ?? "local" : undefined
  const foldersForSelection = useMemo(() => [
    ...projectFolders,
    ...(rows ?? []).flatMap(row => (row.folders ?? []).map(directory => ({ hostId: row.id, directory }))),
  ].sort(compareProjectFolders), [projectFolders, rows])
  const defaultFolder = foldersForSelection.find(folder => folder.hostId === preferredHost) ??
    foldersForSelection.find(folder => folder.hostId === "local" || rows?.some(row => row.id === folder.hostId && row.available)) ??
    foldersForSelection[0]
  const selectedHostId = follow ? undefined : pinnedWorktree?.hostId ?? chosen?.id ?? draftGitHubCheckout?.hostId ?? defaultFolder?.hostId
  useEffect(() => {
    if (settingsOpen || !projectId || !runner?.computers) return
    let cancelled = false
    const remoteHost = selectedHostId && selectedHostId !== "local" ? selectedHostId : undefined
    void runner.computers(projectId, remoteHost).then(rows => {
      if (!cancelled) setComputerRows({ projectId, rows })
    }).catch(error => { if (!cancelled) setFolderError(String(error)) })
    return () => { cancelled = true }
  }, [runner, settingsOpen, projectId, projectFolders, folderRefresh, selectedHostId])
  const checkoutComputer = useMemo<WorkspaceComputer | undefined>(() => {
    if (!selectedHostId || !directory) return
    const row = rows?.find(computer => computer.id === selectedHostId) ?? (chosen?.id === selectedHostId ? chosen : undefined)
    const local = selectedHostId === "local"
    const registered = projectFolders.filter(folder => folder.hostId === selectedHostId).map(folder => folder.directory)
    const folders = local ? registered : [...new Set([...registered, ...row?.folders ?? []])]
    const recent = visibleSelection && !drafting && runner?.lastCheckout?.(visibleSelection.id, selectedHostId, folders)
    const primary = recordedHost === selectedHostId ? directory : undefined
    const folder = pinnedWorktree?.directory ?? (recent || [chosen?.projectFolder, draftGitHubCheckout?.directory, primary, row?.directory].find(path => path && folders.includes(path)) || folders[0])
    return { id: selectedHostId, kind: local ? "local" : "device", name: row?.name ?? (local ? "This computer" : runner?.computerName?.(selectedHostId) ?? selectedHostId),
      directory: worktreeDirectory ?? folder ?? "", projectFolder: folder, projectDirectory: directory, projectId, folders,
      available: (row?.available ?? local) && !!folder && folders.includes(folder) }
  }, [rows, chosen, selectedHostId, directory, projectId, projectFolders, runner, visibleSelection, drafting, recordedHost, pinnedWorktree, draftGitHubCheckout, worktreeDirectory])
  const draftId = useMemo(uid, [projectId, project?.active])
  const compatibleDefault = runner?.models?.some(model => model.id === defaultModel &&
    modelRunsOn(model.id, selectedHostId ?? "local")) ? defaultModel : undefined
  const draft = drafting && projectId ? savedDraft ?? newSessionDraft(draftId, {
    mode: project?.defaultMode ?? defaultMode, modelId: project?.agentDefaults?.[selectedHostId ?? "local"] ?? compatibleDefault,
  }) : undefined
  const selectedSession = drafting ? undefined : visibleSelection
  const delegationByChild = new Map(delegations.map(task => [task.child.id, task]))
  const workingChats = new Set(running)
  for (const task of delegations) {
    const request = pendingApprovals.get(task.child.id)
    if (delegationWait(task) === "waiting" && (!request || request.sending)) workingChats.add(task.parentThreadId)
  }
  const sidebarProjects = registeredProjects.map(item => ({
    ...item,
    sessions: item.sessions.flatMap(chat => {
      if (!chatVisible(chat, showAgentNativeThreads)) return []
      const parentThreadId = delegationByChild.get(chat.id)?.parentThreadId
      if (parentThreadId) return item.sessions.some(parent => parent.id === parentThreadId && chatVisible(parent, showAgentNativeThreads)) ? [{ ...chat, parentThreadId }] : []
      return /^delegate-[0-9a-f]{40}$/.test(chat.id) ? [] : [chat]
    }),
  }))
  const source = useSourceChat(selectedSession, readSource, !settingsOpen)
  const session = source.session ?? draft
  const relatedChats = useMemo(() => session?.id ? chatProject?.sessions.filter(item => workbenchParent(chatProject, item, delegations)?.id === session.id) ?? [] : [], [chatProject, session?.id, delegations])
  const activeId = session?.id
  const chatVisibility = preferences.chatContextVisible
  const tabs = session ? workbenchTabs(session, relatedChats) : []
  const hasWorkbenchTabs = tabs.length > 0
  const sidePane = Boolean(activeId && hasWorkbenchTabs && (chatVisibility?.[activeId] ?? contextVisible))
  const setWorkbenchVisible = useCallback((visible: boolean, id = activeId) => {
    if (id && chatVisibility?.[id] !== visible) updatePreferences({ chatContextVisible: { ...chatVisibility, [id]: visible } })
  }, [activeId, chatVisibility, updatePreferences])
  const mac = navigator.platform.startsWith("Mac")
  const nativeOverlay = isTauri() && mac
  const { chats: chatTerminals, edit: editTerminalTabs, forget: forgetTerminals, reveal: revealTerminal } = useTerminalTabs(activeId, setStorageError)
  const terminalTabs = activeId ? chatTerminals[activeId] : undefined
  const terminal = Boolean(terminalTabs?.visible)
  const inheritedWorkspace = useWorkspaceAccess()
  const localFolder = checkoutComputer?.kind === "local" ? checkoutComputer.projectFolder : undefined
  const offlineWorkspace = useMemo(() => localFolder && directory && localFolder !== directory
    ? localFolderAccess(inheritedWorkspace, directory, localFolder) : undefined, [inheritedWorkspace, directory, localFolder])
  const mainDelegation = session && delegationByChild.get(session.id)
  const activeTab = session && activeWorkbenchTab(session, tabs)
  const activeView = tabs.find(tab => tab.id === activeTab)
  const visibleSideChatId = sidePane && activeView?.kind === "side-chat" ? activeView.chatId : undefined
  const hiddenDelegations = delegations.filter(task => task.child.id !== visibleSideChatId && relatedChats.some(chat => chat.id === task.child.id))
  const paneChat = sidePane ? relatedChats.find(chat => chat.id === visibleSideChatId ||
    (activeTab === "changes" && chat.id === reviewChatId)) : undefined
  const paneDelegation = paneChat && delegationByChild.get(paneChat.id)
  const paneHost = paneChat && preferences.sideChatComputers?.[paneChat.id]
  const paneRoute = useSideChatRoute({ chat: paneChat, runner, projectId, directory, projectFolders,
    selectedHost: paneHost, delegatedDirectory: paneDelegation?.directory })
  const paneComputer = paneRoute.computer
  const [delegatedComputer, setDelegatedComputer] = useState<{ id: string; directory: string; computer?: WorkspaceComputer; error?: string }>()
  useEffect(() => {
    if (!mainDelegation || !directory || !runner?.computerFor) return
    let live = true
    void runner.computerFor(directory, mainDelegation.child.id, undefined, mainDelegation.child.modelId).then(target => {
      if (live) setDelegatedComputer({ id: mainDelegation.id, directory: mainDelegation.directory, computer: target })
    }).catch(error => { if (live) setDelegatedComputer({ id: mainDelegation.id, directory: mainDelegation.directory, error: String(error) }) })
    return () => { live = false }
  }, [mainDelegation?.id, mainDelegation?.directory, directory, runner, settingsOpen])
  const childRoute = mainDelegation && delegatedComputer?.id === mainDelegation.id && delegatedComputer.directory === mainDelegation.directory ? delegatedComputer : undefined
  const childComputer = childRoute?.computer
  const computer: WorkspaceComputer | undefined = mainDelegation ? childComputer : checkoutComputer
  const parentParticipant = session?.participantId ?? session?.turns.at(-1)?.participantId
  const followedHost = directory && session ? runner?.remoteExecutionHost?.(directory, session.id, parentParticipant, session.modelId) : undefined
  const followKey = JSON.stringify([projectId, session?.id, parentParticipant, session?.modelId, session?.turns.at(-1)?.id, followedHost])
  useEffect(() => {
    if (computer) { setFollowingComputer(undefined); return }
    if (!directory || !selectedSession?.id || !runner?.computerFor) return
    let cancelled = false
    void runner.computerFor(directory, selectedSession.id, parentParticipant, session?.modelId).then(target => {
      if (!cancelled) setFollowingComputer({ key: followKey, target })
    }).catch(error => { if (!cancelled) setFollowingComputer({ key: followKey, error: String(error) }) })
    return () => { cancelled = true }
  }, [computer, directory, source.session?.id, session?.modelId, parentParticipant, followKey, runner])
  const followedComputer = followingComputer?.key === followKey ? followingComputer : undefined
  const mainComputer = computer ?? followedComputer?.target
  const unavailableName = mainComputer?.available === false ? mainComputer.name : undefined
  const unavailableWorkspace = useMemo<WorkspaceAccess | undefined>(() => {
    if (!unavailableName) return
    const unavailable = async () => { throw new Error(`${unavailableName} is unavailable. Reconnect it or select another registered folder.`) }
    return { id: `unavailable:${projectId}:${unavailableName}`, remote: () => true, label: () => unavailableName, invoke: unavailable, preview: unavailable }
  }, [projectId, unavailableName])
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
    for (const checkout of paneRoute.checkouts) {
      const key = fileRootKey(checkout.root)
      if (!combined.has(key)) combined.set(key, checkout)
    }
    return [...combined.values()]
  }, [checkouts, paneRoute.checkouts])
  const { trees: workingTrees } = useComputerWorkingTrees(allCheckouts)
  const trees = workingTrees.slice(0, checkouts.length)
  const treeByRoot = new Map(workingTrees.map(tree => [fileRootKey(tree.root), tree]))
  const paneTrees = paneRoute.checkouts.map(checkout => treeByRoot.get(fileRootKey(checkout.root))!)
  const reviewChat = activeTab === "changes" && paneChat?.id === reviewChatId ? paneChat : undefined
  const reviewingGitHub = Boolean(githubLocation && runner?.github)
  const showProjectSidebar = sidebar && !reviewingGitHub
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: "helios:projects", panelIds: showProjectSidebar ? ["projects", "main"] : ["main"], onlySaveAfterUserInteractions: true,
  })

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

  const openSettings = useCallback((section: SettingsSection = "general") => {
    if (!settingsOpen && document.activeElement instanceof HTMLElement) settingsReturnFocus.current = document.activeElement
    setSettingsProjectId(undefined)
    setSettingsSection(section); setSettingsOpen(true)
  }, [settingsOpen])

  const closeSettings = useCallback(() => {
    if (connecting) return
    setSettingsOpen(false)
    requestAnimationFrame(() => {
      const trigger = settingsReturnFocus.current
      if (trigger?.isConnected) trigger.focus()
      else mainRef.current?.focus()
    })
  }, [connecting])

  const openSearch = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) searchReturnFocus.current = document.activeElement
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
    if (!sidePane && !hasWorkbenchTabs) {
      const tab = { id: uid(), kind: "browser" } as const
      editCurrent(current => openWorkbenchTab(current, tab))
    }
    setWorkbenchVisible(!sidePane)
  }, [editCurrent, hasWorkbenchTabs, setWorkbenchVisible, sidePane])

  const openWorkbenchBrowser = useCallback(() => {
    if (!activeId || connecting || settingsOpen || searchOpen || chatDialog || opening) return false
    if (document.querySelector('[data-slot="dialog-content"][data-state="open"], [role="listbox"][data-state="open"]')) return false
    const tab = { id: uid(), kind: "browser" } as const
    editCurrent(current => openWorkbenchTab(current, tab))
    setWorkbenchVisible(true)
    requestAnimationFrame(() => mainRef.current?.querySelector<HTMLButtonElement>('[data-slot="workbench"] [role="tab"][data-state="active"]')?.focus({ preventScroll: true }))
    return true
  }, [activeId, chatDialog, connecting, editCurrent, opening, searchOpen, settingsOpen, setWorkbenchVisible])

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
          if (!receipt || !hubError) saveDesktop(desktop, hubConnected, browserRemember)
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
    if (receipt || !running.size) return save()
    const timer = window.setTimeout(save, 250)
    window.addEventListener("pagehide", save, { once: true })
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener("pagehide", save)
    }
  }, [desktop, running.size, persistence, browserRemember])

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
    setOpening(true)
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
    setOpening(false)
    setSettingsOpen(false)
  }

  const newSession = useCallback(() => {
    if (!projectId) return void browse()
    setGitHubLocation(undefined)
    setDesktop(state => {
      const saved = state.newDrafts?.[projectId]
      return { ...state, draftProjectId: projectId, newDrafts: saved?.temporary
        ? { ...state.newDrafts, [projectId]: { ...saved, temporary: false } } : state.newDrafts }
    })
    setSettingsOpen(false)
    requestAnimationFrame(() => mainRef.current?.querySelector<HTMLElement>('[data-slot="session-start"] [role="textbox"]')?.focus())
  }, [browse, projectId])

  useEffect(() => {
    function onShortcut(event: KeyboardEvent) {
      if (connecting) return
      if (chatDialog || event.defaultPrevented || (!event.metaKey && !event.ctrlKey) || event.repeat || event.isComposing) return
      const key = event.key.toLowerCase()
      if (!event.altKey && !event.shiftKey && key === "k" && searchOpen) {
        event.preventDefault()
        setSearchOpen(false)
        return
      }
      if (document.querySelector('[data-slot="dialog-content"][data-state="open"], [data-slot="thread-menu"], [data-slot="workspace-menu"], [data-slot="git-menu"], [role="listbox"][data-state="open"]')) return
      const command = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
      if (!settingsOpen && command && !event.shiftKey && (event.code === "KeyB" || key === "b")) {
        if (event.altKey && !activeId) return
        event.preventDefault()
        if (event.altKey) toggleWorkbench()
        else updatePreferences({ sidebarVisible: !sidebar })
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
      } else if (key === "tab" && event.ctrlKey && !event.metaKey && sidePane && projectId && activeId) {
        event.preventDefault()
        updateSession(projectId, activeId, current => {
          const tabs = workbenchTabs(current, relatedChats)
          const order = tabs.map(tab => tab.id)
          if (order.length < 2) return current
          const index = order.indexOf(activeWorkbenchTab(current, tabs))
          const offset = event.shiftKey ? -1 : 1
          return selectWorkbenchTab(current, order[(index + offset + order.length) % order.length])
        })
        requestAnimationFrame(() => mainRef.current?.querySelector<HTMLButtonElement>('[data-slot="workbench"] [role="tab"][data-state="active"]')?.focus({ preventScroll: true }))
      } else if (!event.shiftKey && activeId && (
        (mac && command && key === "j") || (event.ctrlKey && !event.metaKey && key === "`")
      )) {
        event.preventDefault()
        toggleTerminal()
      } else if (!event.shiftKey && key === "n") {
        event.preventDefault()
        newSession()
      }
    }
    function onNewWorkbenchTab(event: Event) {
      if (openWorkbenchBrowser()) event.preventDefault()
    }
    window.addEventListener("keydown", onShortcut)
    window.addEventListener("helios-new-workbench-tab", onNewWorkbenchTab)
    return () => {
      window.removeEventListener("keydown", onShortcut)
      window.removeEventListener("helios-new-workbench-tab", onNewWorkbenchTab)
    }
  }, [activeId, browse, chatDialog, closeSettings, connecting, projectId, mac, newSession, openSearch, openSettings, openWorkbenchBrowser, relatedChats, searchOpen, settingsOpen, sidePane, sidebar, toggleTerminal, toggleWorkbench, updatePreferences])

  function selectSession(id: string, target = project) {
    if (target) {
      const chat = target.sessions.find(chat => chat.id === id)
      if (!chat || !chatVisible(chat, showAgentNativeThreads)) return
      const parent = workbenchParent(target, chat, delegations)
      const openInWorkbench = parent && chatVisible(parent, showAgentNativeThreads)
      if (openInWorkbench) setWorkbenchVisible(true, parent.id)
      const idOfProject = projectKey(target)
      setDesktop(state => editProject({ ...state, projectId: idOfProject, draftProjectId: undefined }, idOfProject, current =>
        openInWorkbench ? openChat(current, id, delegations) : openSession(current, id)))
    }
    setSettingsOpen(false)
    setGitHubLocation(undefined)
  }

  function settingsTerminalTabs(): SavedTerminalTab[] {
    return desktop.projects.flatMap(project => {
      const id = projectKey(project)
      const draft = desktop.newDrafts?.[id]
      const chats = project.sessions.filter(chat => chatVisible(chat, showAgentNativeThreads))
      return (draft ? [...chats, draft] : chats).flatMap(chat =>
        (chatTerminals[chat.id]?.shells ?? []).filter(shell => shell.owner && shell.root.computerId !== "local").map(shell => ({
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

  function createSideChat(modelId?: string) {
    if (!projectId || !session) return
    const id = uid()
    if (mainComputer) selectSideComputer(id, mainComputer.id)
    const parentThreadId = session.id
    const sideChat: Session = { id, parentThreadId, title: "Side chat", mode: session.mode, modelId, reasoningEffort: session.reasoningEffort, fast: session.fast,
      draft: "", turns: [], files: [], updatedAt: Date.now() }
    setDesktop(state => editProject(state, projectId, project => {
      if (!project.sessions.some(chat => chat.id === parentThreadId)) return project
      const withSideChat = { ...project, sessions: [sideChat, ...project.sessions] }
      return openChat(withSideChat, id)
    }))
    setWorkbenchVisible(true)
  }

  function findReferencedThread(nativeId: string) {
    const matches = (chat: Session) => chatVisible(chat, showAgentNativeThreads) && chat.importInfo?.nativeId === nativeId &&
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
    setChatDialog({ kind, projectId: projectKey(owner), id, title: target.title })
  }

  function confirmChatAction() {
    if (!chatDialog) return
    const { projectId: ownerId, id, kind } = chatDialog
    if (kind === "rename") {
      const title = chatName.trim()
      if (!title) return
      updateSession(ownerId, id, (session) => ({ ...session, title }))
      setChatDialog(undefined)
      return
    }
    if (runner?.subscribe && running.has(id)) { setStorageError("Stop or reconcile this thread before deleting it."); setChatDialog(undefined); return }
    void closeChatShells(ownerId, id).then(() => removeChat(ownerId, id)).catch(error => setStorageError(String(error)))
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
    forgetTerminals(id)
    if (preferences.sideChatComputers?.[id]) selectSideComputer(id)
    setDesktop(state => editProject(state, ownerId, current => deleteSession(current, id)))

    if (isTauri()) {
      const target = desktop.projects.find((project) => projectKey(project) === ownerId)?.sessions.find((session) => session.id === id)
      const browserTabs = target ? workbenchTabs(target).filter((tab) => tab.kind === "browser") : []
      void Promise.allSettled([...browserTabs.map((tab) => discardBrowser(tab.id)), invoke("terminal_discard", { sessionId: id })]).then((results) => {
        if (results.some((result) => result.status === "rejected")) setCleanupError(true)
      })
    }
  }

  useEffect(() => {
    const busy = (id: string) => inflight.current.has(id) || running.has(id) || expiringChats.current.has(id) ||
      runner?.delegations?.views().some(task => task.parentThreadId === id && delegationHoldsChat(task))
    const candidates = desktop.projects.flatMap(owner => owner.sessions
      .filter(chat => preferences.expiresAt[chat.id] && !busy(chat.id))
      .map(chat => ({ owner, id: chat.id, expiry: preferences.expiresAt[chat.id] })))
    if (!candidates.length || connecting) return
    const { owner, id, expiry } = candidates.reduce((first, next) => next.expiry < first.expiry ? next : first)
    const timer = window.setTimeout(async () => {
      if (busy(id)) return
      expiringChats.current.add(id)
      try {
        const ownerId = projectKey(owner)
        await closeChatShells(ownerId, id)
        const next = editProject(desktop, ownerId, current => deleteSession(current, id))
        if (persistence) {
          if (!await persistence.expireChat(next, id)) return
        } else saveDesktop(next, false, browserRemember)
        removeChat(ownerId, id)
        updatePreferences(current => {
          const expiresAt = { ...current.expiresAt }
          delete expiresAt[id]
          return { expiresAt }
        })
      } catch (error) {
        setStorageError(String(error))
      } finally {
        expiringChats.current.delete(id)
      }
    }, Math.max(0, expiry - Date.now()))
    return () => clearTimeout(timer)
  }, [desktop, chatTerminals, preferences.expiresAt, running, connecting, persistence, runner, browserRemember])

  function updateSession(projectId: string, id: string, update: (session: Session) => Session) {
    setDesktop((state) => editProject(state, projectId, (project) => editSession(project, id, update)))
  }


  async function editFrom(chat: Session, turnId: string, prompt: string, target: WorkspaceComputer | null | undefined) {
    const turn = visibleConversationTurns(chat.turns).find(turn => turn.id === turnId)
    if (!turn || chat.importInfo || chat.queued) throw new Error("This message can no longer be resent.")
    await run(chat, prompt, undefined, target, undefined, true, turn.attachments, turnId)
  }

  async function run(session: Session, input: string, requestedMode?: Mode, target: WorkspaceComputer | null | undefined = computer, operation?: ChatOperation, keepDraft = false, attachments?: ChatAttachment[], replacesTurnId?: string, resumeOf?: string) {
    const executionTrees = session.id === activeId ? trees : session.id === paneChat?.id ? paneTrees : []
    if (!projectId || !directory || !runner || executionTrees.some(tree => tree.updatingFiles) || inflight.current.has(session.id) || running.has(session.id)) {
      if (replacesTurnId) throw new Error("Wait for the chat and checkout to finish their current work.")
      return
    }
    const firstSourceTurn = session.importInfo?.continuation === "history-only" && !session.participantId &&
      (!session.modelId || session.modelId.split("/")[0] === source.accountId)
    const resume = firstSourceTurn ? runner.resumeSource : undefined
    if (firstSourceTurn && !resume) return
    const prompt = input.trim()
    if (!prompt && !attachments?.length && !resumeOf) return

    const selected = runner.models?.find(model => model.id === session.modelId)
    const isAcp = selected?.providerKind === "cursor" || selected?.providerKind === "antigravity"
    const mode = isAcp ? "build" : requestedMode ?? session.mode
    const agentMode = isAcp && !requestedMode && selected.capabilities?.modes.some(mode => mode.id === session.agentMode) ? session.agentMode : undefined
    const permission = !isAcp && mode === "build" && !operation ? session.permission : undefined
    const id = session.id
    const ownerId = projectId
    const turn: Turn = { id: uid(), replacesTurnId, continuationOf: resumeOf, prompt, attachments, parts: [], providerKind: selected?.providerKind, startedAt: Date.now(), pendingAdmission: true }
    const firstMessage = draft?.id === id
    const controller = new AbortController()
    inflight.current.set(id, controller)
    setRunning(current => new Set(current).add(id))
    const append = (session: Session): Session => ({
      ...session,
      draft: keepDraft || (requestedMode && !operation) ? session.draft : "",
      draftAttachments: attachments?.length && !replacesTurnId ? undefined : session.draftAttachments,
      mode: operation ? session.mode : mode,
      updatedAt: turn.startedAt,
      title: session.title === (session.parentThreadId ? "Side chat" : "New session") ? (prompt || attachments?.[0]?.name || session.title).replace(/\s+/g, " ").slice(0, 80) : session.title,
      turns: [...session.turns, turn],
    })
    const startChat = (state: DesktopState) => {
      const newDrafts = { ...state.newDrafts }
      delete newDrafts[ownerId]
      return editProject({ ...state, draftProjectId: undefined, newDrafts }, ownerId, project =>
        openSession({ ...project, sessions: [append(session), ...project.sessions] }, id))
    }
    if (firstMessage && session.temporary) updatePreferences({
      expiresAt: { ...preferences.expiresAt, [id]: Date.now() + Number(preferences.temporaryHours) * 3600000 },
    })
    if (firstMessage) setDesktop(startChat)
    else updateSession(ownerId, id, append)

    function updateTurn(change: (turn: Turn) => Turn) {
      updateSession(ownerId, id, (session) => ({
        ...session,
        turns: session.turns.map((entry) => entry.id === turn.id ? change(entry) : entry),
      }))
    }

    let admitted = false
    let observedParticipant = session.participantId
    function onUpdate(update: RunnerUpdate) {
      if (inflight.current.get(id) !== controller || controller.signal.aborted) return
      if (update.type === "turn") {
        admitted = true
        updateTurn(() => update.turn)
        if (update.turn.participantId && update.turn.participantId !== observedParticipant) {
          observedParticipant = update.turn.participantId
          updateSession(ownerId, id, current => current.modelId === session.modelId
            ? { ...current, participantId: update.turn.participantId } : current)
        }
      } else if (update.type === "changes") {
        updateSession(ownerId, id, (session) => ({ ...session, files: update.files }))
        executionTrees.forEach(tree => tree.refresh())
      } else {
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
      const participantId = binding?.participantId ?? session.participantId
      const executionComputer = target ?? await runner.computerFor?.(directory, id, participantId ?? session.turns.at(-1)?.participantId, modelId)
      if (controller.signal.aborted) return
      if (executionComputer?.available === false) throw new Error(`${executionComputer.name} is unavailable. Reconnect it to continue.`)
      const computerId = executionComputer?.id ?? (modelId ? accountDevice(modelId.split("/")[0])?.hostId ?? "local" : session.importInfo?.sourceHost === "local" ? "local" : undefined)
      const projectFolder = executionComputer?.projectFolder ?? (binding ? session.importInfo?.sourceDirectory : undefined)
      await runner.run({ directory, computerId, projectFolder, sessionId: id, participantId, turnId: turn.id, replacesTurnId, resumeOf, prompt, attachments, mode, modelId, agentMode, permission, reasoningEffort: session.reasoningEffort, fast: session.fast, operation }, { signal: controller.signal, onUpdate })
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

  function stop(session: Session) {
    if (runner?.stop && (session.participantId || session.importInfo?.continuation !== "history-only")) void runner.stop(session.id).catch(error => setStorageError(String(error)))
    else inflight.current.get(session.id)?.abort()
  }

  const listComputers = runner?.computers ?? (async () => checkoutComputer ? [checkoutComputer] : [])
  const computerName = (id: string) => id === "local" ? "This computer" : runner?.computerName?.(id) ?? id
  const githubChoices = registeredProjects.flatMap(owner => {
    if (!owner.id) return []
    const folders: Omit<GitHubTarget, "projectId">[] = owner === project ? [...foldersForSelection] :
      [{ hostId: owner.hostId ?? "local", directory: owner.directory }, ...owner.folders ?? []]
    if (owner === project && pinnedWorktree && worktreeDirectory && selectedSession) {
      folders.unshift({ hostId: pinnedWorktree.hostId, directory: worktreeDirectory, threadId: selectedSession.id })
    }
    if (githubLocation?.target?.projectId === owner.id) folders.unshift(githubLocation.target)
    return folders.filter((folder, index) => folders.findIndex(other => other.hostId === folder.hostId && other.directory === folder.directory) === index)
      .map(folder => ({ ...folder, projectId: owner.id!, project: projectName(owner), label: `${computerName(folder.hostId)} · ${folder.directory}` }))
  })
  const showGitNavigation = Boolean(runner?.github && githubChoices.length)

  function openGitHub(kind: GitHubKind, item?: GitHubItem, target?: GitHubTarget, create?: true) {
    if (!runner?.github || (!target && !githubChoices.length)) return false
    setSettingsOpen(false)
    setGitHubLocation({ kind, item, target, create })
    return true
  }

  function openGitHubLink(href: string | GitHubReference, checkout?: WebLinkCheckout) {
    const reference = typeof href === "string" ? gitHubReferenceFromUrl(href) : href
    if (!reference || !runner?.github) return false
    if (typeof href === "string" && reference.repo && (reference.kind === "issue" || reference.kind === "pull")) {
      const item: GitHubItem = { ...reference, kind: reference.kind, repo: reference.repo }
      return openLinkedItem(item, checkout)
    }
    const ownerId = checkout?.projectId ?? project?.id
    const target = checkout && ownerId ? { projectId: ownerId, hostId: checkout.hostId, directory: checkout.directory, threadId: checkout.threadId } : undefined
    if (!target && (!reference.repo || !githubChoices.length)) return false
    setSettingsOpen(false)
    setGitHubLocation({ kind: reference.kind === "issue" ? "issue" : "pull", reference, target, linkedRepo: checkout?.linkedRepo })
    return true
  }

  function openLinkedItem(item: GitHubItem, checkout?: WebLinkCheckout) {
    if (!checkout) return openGitHub(item.kind, item)
    const owner = checkout.projectId ? registeredProjects.find(project => project.id === checkout.projectId) : project
    if (!owner?.id) return false
    const chat = owner.sessions.find(chat => chat.id === checkout.threadId)
    const stored = [owner, ...owner.folders ?? []].map(folder => ({ hostId: folder.hostId ?? "local", directory: folder.directory }))
    const registered = owner === project ? githubChoices.filter(choice => choice.projectId === owner.id) : stored
    const worktree = chat?.githubWorktree
    const root = worktree?.hostId === checkout.hostId && runner?.lastChatRun?.(chat!.id)?.directory === checkout.directory ? checkout :
      registered.find(value => value.hostId === checkout.hostId && value.directory === checkout.directory) ??
        registered.find(value => value.hostId === checkout.hostId) ?? registered[0]
    if (!root) return false
    if (owner !== project && chat) selectSession(chat.id, owner)
    return openGitHub(item.kind, item, { projectId: owner.id, hostId: root.hostId, directory: root.directory, threadId: chat?.id })
  }

  function linkGitHubItem(projectId: string, chat: Session, link: GitHubLink) {
    if (!chat) throw new Error("Choose a managed chat to link this GitHub item.")
    if (chat.githubLinks?.some(item => sameGitHubItem(item, link))) return
    if ((chat.githubLinks?.length ?? 0) >= 32) throw new Error("Unlink an item before adding another GitHub item to this chat.")
    const item = { kind: link.kind, repo: link.repo, number: link.number, title: link.title, hostId: link.hostId, directory: link.directory }
    updateSession(projectId, chat.id, chat => ({ ...chat, githubLinks: [...chat.githubLinks ?? [], item] }))
  }

  function startGitHubDraft(route: GitHubTarget, link: GitHubLink, detail: GitHubDetail, scope: GitHubScope, options: { worktree: boolean; line?: GitHubDiffLine; ask?: boolean }) {
    const owner = registeredProjects.find(candidate => candidate.id === route.projectId)
    if (!runner || !owner) throw new Error("Choose an available project for this GitHub item.")
    const { projectId } = route
    const projectDirectory = owner.directory
    const savedDraft = desktop.newDrafts?.[projectId]
    if (savedDraft?.draft.trim() || savedDraft?.draftAttachments?.length || savedDraft?.githubLinks?.length) {
      throw new Error("This project has an unsent draft. Send it or clear it before starting a new GitHub chat.")
    }
    const { hostId } = link
    const sourceChat = owner.sessions.find(chat => chat.id === route.threadId)
    const sourceWorktree = sourceChat?.githubWorktree
    const fromWorktree = sourceWorktree && link.directory === runner.lastChatRun?.(sourceChat.id)?.directory && hostId === sourceWorktree.hostId
    if (fromWorktree && !options.worktree && !options.line && !options.ask) throw new Error("Choose a registered project checkout to start this chat without a new worktree.")
    const folder = fromWorktree ? sourceWorktree.directory : link.directory
    const current = rows?.find(row => row.id === hostId)
    const local = hostId === "local"
    if (!local && owner === project && rows && !current?.available) throw new Error("Reconnect this computer before starting a chat.")
    const target: WorkspaceComputer = { id: hostId, name: computerName(hostId), directory: folder,
      projectFolder: folder, projectDirectory, projectId, available: true, kind: local ? "local" : "device" }
    const label = link.kind === "issue" ? "issue" : "pull request"
    const url = gitHubItemUrl(link)
    const evidence = options.line ? { title: detail.title, url, commit: detail.pull?.head, path: options.line.path, side: options.line.side, line: options.line.line, code: options.line.text }
      : { title: detail.title, url, description: detail.body.slice(0, 5_000), ...(detail.pull && { commit: detail.pull.head }) }
    const prompt = options.line ? "Explain this line in the pull request and flag any issues you see."
      : options.ask ? `Summarize GitHub pull request ${link.repo} #${link.number} and flag anything worth reviewing.`
      : `Work on GitHub ${label} ${link.repo} #${link.number}.`
    const modelId = owner.agentDefaults?.[hostId] ?? (defaultModel && modelRunsOn(defaultModel, hostId) ? defaultModel : undefined)
    const draft: Session = { ...newSessionDraft(uid(), { mode: owner.defaultMode ?? defaultMode, modelId }),
      title: `#${link.number} ${link.title}`.slice(0, 120), draft: `${prompt}\n\n${quotedGitHubContext(evidence)}`,
      githubLinks: [{ ...link, directory: folder }], ...(options.worktree && { githubWorktree: { ...scope, hostId, directory: folder,
        pull: detail.pull ? { number: detail.number, head: detail.pull.head } : undefined } }) }
    setSelection({ projectId, computer: target })
    setDesktop(state => ({ ...state, projectId, draftProjectId: projectId, newDrafts: { ...state.newDrafts, [projectId]: draft } }))
    setGitHubLocation(undefined)
  }

  function createGitHubPR(root: WorkingTree["root"], threadId?: string) {
    if (!project?.id) return
    openGitHub("pull", undefined, { projectId: project.id, hostId: root.computerId, directory: root.directory, threadId }, true)
  }

  async function pushGitHubBranch(target: GitHubTarget, remote: string, repo: string, branch: string, head: string, destination: string) {
    const owner = registeredProjects.find(project => project.id === target.projectId)
    if (!owner || !runner?.workspaceFor || !githubChoices.some(choice => choice.projectId === target.projectId && choice.hostId === target.hostId && choice.directory === target.directory)) throw new Error("The selected checkout is unavailable.")
    const computer: WorkspaceComputer = { id: target.hostId, kind: target.hostId === "local" ? "local" : "device", name: computerName(target.hostId),
      directory: target.directory, projectFolder: target.directory, projectDirectory: owner.directory, projectId: target.projectId, available: true }
    await runner.workspaceFor(target.threadId ?? "", undefined, undefined, computer).invoke("project_git_action", {
      directory: target.directory, action: { kind: "push", github: { remote, repo, branch, head, destination } },
    })
  }

  const routeControls = <>
    {pinnedWorktree ? <span className="px-2 text-xs text-muted-foreground" title={worktreeDirectory ?? pinnedWorktree.directory}>
      {mainComputer?.name ?? computerName(pinnedWorktree.hostId)} · {unavailableName ? "Unavailable" : worktreeDirectory ? "Worktree" : "Worktree on first send"}
    </span> : <ComputerSelector projectId={projectId ?? ""} label={mainComputer?.name ?? followedHost ?? "This computer"}
      unavailable={!!unavailableName || !!followedComputer?.error} selected={computer} list={listComputers}
      workspaceFor={runner?.workspaceFor} canFollow={Boolean(selectedSession)} onSelect={computer => setSelection({ projectId, computer })} />}
    {trees.some(tree => tree.data?.repository) && <GitMenu key={workspace.id} trees={trees} checkoutInUse={runner?.checkoutInUse}
      createPullRequest={runner?.github ? root => createGitHubPR(root, selectedSession?.id) : undefined} />}
  </>
  const paneControls = paneChat && !paneDelegation && <>
    <ComputerSelector projectId={projectId ?? ""} label={paneComputer?.name ?? "Follow active agent"}
      unavailable={Boolean(paneRoute.error)} selected={paneHost ? { id: paneHost, name: paneComputer?.name ?? computerName(paneHost) } : undefined}
      list={listComputers} workspaceFor={runner?.workspaceFor} canFollow={true} onSelect={target => selectSideComputer(paneChat.id, target?.id)} />
    {paneTrees.some(tree => tree.data?.repository) && <GitMenu key={paneComputer?.id} trees={paneTrees} checkoutInUse={runner?.checkoutInUse}
      createPullRequest={runner?.github ? root => createGitHubPR(root, paneChat.id) : undefined} />}
  </>

  function isChatWorking(chat: Session) {
    const request = pendingApprovals.get(chat.id)
    return workingChats.has(chat.id) && chat.turns.at(-1)?.runState !== "uncertain" && (!request || request.sending)
  }

  const workspaceAlerts = <>
    {(folderError || storageError) && <Alert variant="destructive" className="mx-3 my-2 w-auto">
      <Icon icon={Alert02Icon} /><AlertTitle>{folderError ? "Couldn’t open the project" : "Couldn’t save the workspace"}</AlertTitle>
      <AlertDescription>{folderError || storageError}</AlertDescription>
    </Alert>}
    {cleanupError && <Alert variant="warning" className="mx-3 my-2 w-auto">
      <Icon icon={Alert02Icon} /><AlertTitle>Couldn’t close a workspace pane</AlertTitle>
      <AlertDescription>Restart Helios to close any remaining preview or terminal.</AlertDescription>
      <Button variant="ghost" size="xs" className="w-fit" onClick={() => setCleanupError(false)}>Dismiss</Button>
    </Alert>}
  </>

  return (
    <WorkspaceAccessContext.Provider value={workspace}><WebLinkNavigation.Provider value={openGitHubLink}><div className="flex h-full min-h-0 min-w-0 flex-col overflow-clip" onDrop={event => {
      if (event.dataTransfer.types.includes("Files")) event.preventDefault()
    }} onDragOver={event => {
      if (!event.defaultPrevented && event.dataTransfer.types.includes("Files")) {
        event.preventDefault()
        event.dataTransfer.dropEffect = "none"
      }
    }}>
      {!settingsOpen && <Titlebar newSession={newSession} project={project} session={session} sidebar={sidebar} sidePane={sidePane} reviewingGitHub={reviewingGitHub}
        sideChats={relatedChats.filter(chat => !preferences.archivedChats.includes(chat.id))} visibleSideChatId={visibleSideChatId} openSideChat={id => selectSession(id)}
        trees={trees}
        processing={project?.sessions.some(isChatWorking) ?? false}
        loading={connecting || opening || source.loading}
        nativeOverlay={nativeOverlay}
        toggleSidebar={() => updatePreferences({ sidebarVisible: !sidebar })} toggleSidePane={toggleWorkbench} sidePaneToggleRef={rightSidebarToggle} />}
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-clip">
        {showGitNavigation && <nav aria-label="Workspace navigation" inert={settingsOpen}
          className={`flex w-[46px] shrink-0 flex-col items-center gap-1.5 border-e bg-sidebar py-2 ${settingsOpen ? "invisible absolute inset-y-0 start-0" : ""}`}>
          <IconButton label="Chats" title="Chats" aria-current={!reviewingGitHub ? "page" : undefined}
            className="rounded-lg text-muted-foreground aria-[current=page]:bg-accent aria-[current=page]:text-foreground" onClick={() => setGitHubLocation(undefined)}><Icon icon={MessageMultiple01Icon} size={18} /></IconButton>
          <IconButton label="GitHub" title="GitHub" aria-current={reviewingGitHub ? "page" : undefined}
            className="rounded-lg text-muted-foreground aria-[current=page]:bg-accent aria-[current=page]:text-foreground" onClick={() => { if (!reviewingGitHub) openGitHub("pull") }}><Icon icon={GithubIcon} size={18} /></IconButton>
          <IconButton label={reviewingGitHub ? "Git settings" : "Settings"} title={reviewingGitHub ? "Git settings" : "Settings"}
            className="mt-auto rounded-lg text-muted-foreground" onClick={() => openSettings(reviewingGitHub ? "git" : "general")}><Icon icon={Settings01Icon} size={17} /></IconButton>
        </nav>}
        {/* Keep the group measurable so Settings navigation preserves the sidebar’s pixel width. */}
        <ResizableGroup orientation="horizontal" defaultLayout={defaultLayout} onLayoutChanged={onLayoutChanged}
          className={settingsOpen ? `absolute inset-0 invisible ${showGitNavigation ? "start-[46px]" : ""}` : undefined}
          style={settingsOpen && showGitNavigation ? { width: "calc(100% - 46px)" } : undefined} inert={settingsOpen}>
          {showProjectSidebar && <>
            <ResizablePanel id="projects" defaultSize="250px" minSize="148px" maxSize="36%" groupResizeBehavior="preserve-pixel-size">
              <ProjectSidebar chatTerminals={chatTerminals} lastChatRun={runner?.lastChatRun} projects={sidebarProjects} project={chatProject && { ...chatProject, active: session?.id }} drafting={drafting} opening={opening} browse={browse}
                remoteHost={(owner, chat) => runner?.remoteExecutionHost?.(owner.directory, chat.id, chat.id === activeId ? chat.participantId : undefined, chat.id === activeId || !chat.turns.length ? chat.modelId : undefined, chat.id === activeId ? computer : undefined)}
                connected={Boolean(runner)} running={workingChats}
                onProjectAction={(project, action, trigger) => {
                  if (action === "settings") {
                    openSettings("project")
                    setSettingsProjectId(projectKey(project))
                  } else setProjectDialog({ action, projectId: projectKey(project), trigger })
                }}
                selectSession={selectSession} temporarySession={() => {
                  if (!projectId) return
                  newSession()
                  setDesktop(state => {
                    const current = state.newDrafts?.[projectId] ?? newSessionDraft(draftId, {
                      mode: project?.defaultMode ?? defaultMode, modelId: project?.agentDefaults?.[selectedHostId ?? "local"] ?? compatibleDefault,
                    })
                    return { ...state, newDrafts: { ...state.newDrafts, [projectId]: { ...current, temporary: true } } }
                  })
                }} addSession={newSession} newProjectSession={project => { setGitHubLocation(undefined); setDesktop(state => ({ ...state, projectId: projectKey(project), draftProjectId: projectKey(project) })) }} onChatAction={chatAction} openSettings={showGitNavigation ? undefined : () => openSettings()} />
            </ResizablePanel>
            <WorkspaceDivider aria-label="Resize project sidebar" />
          </>}
          <ResizablePanel id="main">
            <div className="flex h-full min-w-0 flex-col">
              <main ref={settingsOpen ? undefined : mainRef} tabIndex={-1} className="relative flex min-h-0 min-w-0 flex-1 flex-col">
                {!settingsOpen && workspaceAlerts}
                {githubLocation && runner?.github ? <Suspense fallback={<p role="status" className="p-4 text-sm text-muted-foreground">Loading GitHub…</p>}>
                  <GitHubWorkspace key={JSON.stringify(githubLocation)} location={githubLocation} gateway={runner.github} choices={githubChoices} push={pushGitHubBranch}
                    openSettings={() => openSettings("git")} actionsFor={target => {
                      const owner = registeredProjects.find(project => project.id === target.projectId)
                      const selected = target.threadId ? owner?.sessions.find(chat => chat.id === target.threadId) : owner === project ? selectedSession : undefined
                      const chat = selected?.importInfo?.continuation === "history-only" ? undefined : selected
                      return { linked: chat?.githubLinks, linkedChatTitle: chat?.title, actions: {
                        work: (link, detail, scope, options) => startGitHubDraft(target, link, detail, scope, options),
                        link: chat ? link => linkGitHubItem(target.projectId, chat, link) : undefined,
                        openLinkedChat: chat && owner ? () => selectSession(chat.id, owner) : undefined,
                        watch: chat && runner.githubWatch ? { chatId: chat.id, chatTitle: chat.title, gateway: runner.githubWatch, computerName } : undefined,
                      } }
                    }} />
                </Suspense> : settingsOpen ? null : session && projectId && directory
                  ? <FindReferencedThread.Provider value={findReferencedThread}><Workspace key={session.id} computer={computer} commandComputer={mainComputer} openDelegation={selectSession} delegationComputerName={computerName} directory={directory} projectId={projectId} projectFolders={projectFolders} projectComputers={rows} session={session} runner={runner} running={running.has(session.id) || inflight.current.has(session.id)}
                      projectSelector={<DropdownMenu.Root modal={false}>
                        <DropdownMenu.Trigger asChild><button type="button" className="inline cursor-pointer rounded-sm px-1 [font:inherit] text-inherit hover:bg-muted focus-visible:bg-muted" aria-label={`Change project, currently ${projectName(project!)}`}>{projectName(project!)}</button></DropdownMenu.Trigger>
                        <DropdownMenu.Portal><WorkspaceMenu align="center" sideOffset={5}>
                          {registeredProjects.map(item => <DropdownMenu.Item key={projectKey(item)} onSelect={() => {
                            setDesktop(state => ({ ...state, projectId: projectKey(item), draftProjectId: projectKey(item) }))
                          }}>{projectName(item)}</DropdownMenu.Item>)}
                        </WorkspaceMenu></DropdownMenu.Portal>
                      </DropdownMenu.Root>}
                      openAgentSettings={() => { setSettingsSection("agent"); setSettingsOpen(true) }}
                      continueSource={session.importInfo?.providerKind && session.importInfo.providerKind !== "codex" ? () => {
                        const id = uid()
                        const turns = copyTurns(session.turns)
                        setDesktop(state => editProject(state, projectId, current => editSession(addSession(current, id, { mode: current.defaultMode ?? defaultMode, modelId: current.agentDefaults?.[selectedHostId ?? "local"] ?? compatibleDefault }), id,
                          draft => ({ ...draft, title: session.title, turns }))))
                      } : undefined}
                      sourceAccountId={source.accountId} sourceImage={source.readImage} sourceError={source.error} sourceLoading={source.loading} retrySource={source.retry}
                      runtimeRequests={draft ? undefined : runtimeRequests?.(session, hiddenDelegations.filter(task => task.parentThreadId !== visibleSideChatId))}
                      loading={connecting || opening || source.loading}
                      sidePane={sidePane} terminal={terminal} terminalTabs={terminalTabs ?? {}} editTerminalTabs={editTerminalTabs} trees={trees}
                      reviewFiles={reviewChat?.files} reviewTrees={reviewChat ? paneTrees : undefined}
                      sideChats={relatedChats} sideChatAction={(id, action, trigger) => chatAction(id, action, trigger, chatProject)} isChatWorking={isChatWorking}
                      createSideChat={draft || sideChatParent(project, session) ? undefined : createSideChat}
                      renderSideChat={chat => <SideChatPane key={chat.id} session={chat} directory={directory} read={readSource} runner={runner} computer={paneComputer}
                        access={paneRoute.access} workingTrees={paneTrees} delegation={paneDelegation} routeControls={paneControls} openDelegation={selectSession}
                        targetPending={!paneComputer?.available} targetError={paneRoute.error} retryTarget={paneRoute.error ? paneRoute.retry : undefined}
                        running={running.has(chat.id) || inflight.current.has(chat.id)} updatingFiles={paneTrees.some(tree => tree.updatingFiles)}
                        runtimeRequests={runtimeRequests?.(chat, hiddenDelegations.filter(task => task.parentThreadId === chat.id))}
                        changeCount={chat.files.length} reviewChanges={() => { setReviewChatId(chat.id); updateSession(projectId, session.id, current => openWorkbenchTab(current, { kind: "panel", id: "changes" })) }}
                         edit={update => updateSession(projectId, chat.id, current => ({ ...current, ...(typeof update === "function" ? update(current) : update) }))}
                        send={async (prompt, mode, operation, keepDraft, attachments, resumeOf) => {
                          if (paneComputer?.available) await run(chat, prompt, mode, paneComputer, operation, keepDraft, attachments, undefined, resumeOf)
                        }}
                        editFrom={paneComputer?.available ? (turnId, prompt) => editFrom(chat, turnId, prompt, paneComputer) : undefined} stop={() => stop(chat)} />}
                      routeControls={routeControls}
                      showWorkbench={() => setWorkbenchVisible(true)}
                      onLastWorkbenchTabClose={() => rightSidebarToggle.current?.focus({ preventScroll: true })}
                      onBrowserCloseError={() => setCleanupError(true)}
                      edit={editCurrent}
                      send={(prompt, mode, operation, keepDraft, attachments, resumeOf) => run(session, prompt, mode, computer, operation, keepDraft, attachments, undefined, resumeOf)} editFrom={(turnId, prompt) => editFrom(session, turnId, prompt, computer)} stop={() => {
                        if (session.queued) updateSession(projectId, session.id, current => ({ ...current, queued: current.queued && { ...current.queued, held: true } }))
                        stop(session)
                      }}
                      showChanges={() => {
                        setReviewChatId(undefined)
                        setWorkbenchVisible(true)
                        editCurrent(current => openWorkbenchTab(current, { kind: "panel", id: "changes" }))
                      }}
                      closeTerminal={toggleTerminal} /></FindReferencedThread.Provider>
                  : <SessionRouteFrame>
                      <SessionPanelFrame>
                        <div className="flex flex-1 flex-col items-center px-5 py-8">
                          <Empty>
                            <EmptyHeader>
                              <EmptyTitle className="text-[length:22px] tracking-[-.035em]">{project ? "Start a conversation" : "Open a project"}</EmptyTitle>
                              <EmptyDescription className="max-w-80">{project ? "Create a new session to plan or work on this project." : "Choose folders on this computer or a connected device."}</EmptyDescription>
                            </EmptyHeader>
                            <EmptyContent><Button onClick={project ? newSession : browse} disabled={opening}>
                              {project ? "New session" : "Open project"}
                            </Button></EmptyContent>
                          </Empty>
                        </div>
                      </SessionPanelFrame>
                    </SessionRouteFrame>}
              </main>
            </div>
          </ResizablePanel>
        </ResizableGroup>
        {settingsOpen && <main ref={mainRef} tabIndex={-1} className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          {workspaceAlerts}
          <SettingsPage activeSection={settingsSection} selectSection={setSettingsSection} runner={runner} close={closeSettings} nativeOverlay={nativeOverlay} connecting={connecting} panels={settingsPanels?.(desktop, setDesktop, saveProjectFolders, browse, selectedHostId, settingsProjectId, settingsSection === "updates" ? settingsTerminalTabs() : [])} />
        </main>}
      </div>
      <SessionSearch project={chatProject} open={searchOpen} onOpenChange={setSearchOpen} select={id => { setSettingsOpen(false); selectSession(id) }}
        openGitHub={runner?.github ? kind => { openGitHub(kind) } : undefined} openSettings={section => {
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
      {opening && <CreateProjectDialog projects={desktop.projects} client={projectFolderClient} save={registerProject}
        close={() => setOpening(false)} returnFocus={projectReturnFocus.current} />}
      {dialogProject && projectDialog?.action === "folders" && <ProjectFoldersDialog project={dialogProject} client={projectFolderClient}
        update={folders => saveProjectFolders(projectKey(dialogProject), folders)} close={() => setProjectDialog(undefined)}
        returnFocus={projectDialog.trigger} onCheckoutAdded={() => setFolderRefresh(value => value + 1)} />}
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
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setProjectDialog(undefined)}>Cancel</Button>
            <Button variant="destructive" disabled={dialogProject?.sessions.some(chat => running.has(chat.id))} onClick={() => {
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
          <form className="flex flex-col gap-4" onSubmit={(event) => { event.preventDefault(); confirmChatAction() }}>
            <DialogHeader>
              <DialogTitle>{chatDialog?.kind === "rename" ? "Rename session" : "Delete session?"}</DialogTitle>
              {chatDialog?.kind === "delete" && <DialogDescription id="delete-chat-description">“{chatDialog.title}” and its local messages and draft will be permanently deleted.</DialogDescription>}
            </DialogHeader>
            {chatDialog?.kind === "rename" && <div className="flex flex-col gap-2">
              <Label htmlFor="chat-name">Session name</Label>
              <Input id="chat-name" required pattern={".*\\S.*"} maxLength={120} value={chatName} onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => { setChatName(event.target.value) }} />
            </div>}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setChatDialog(undefined)}>Cancel</Button>
              <Button type="submit" variant={chatDialog?.kind === "rename" ? "default" : "destructive"}>
                {chatDialog?.kind === "rename" ? "Save" : "Delete session"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div></WebLinkNavigation.Provider></WorkspaceAccessContext.Provider>
  )
}
