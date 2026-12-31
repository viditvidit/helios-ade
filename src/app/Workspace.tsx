import { usePreference, type Preferences } from "@/shared/PreferencesProvider"
import { lazy, Suspense, useCallback, useContext, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { ReactNode } from "react"
import { useDefaultLayout, useGroupRef, usePanelRef } from "react-resizable-panels"
import { ResizableGroup, ResizablePanel } from "@/components/ui/resizable"
import { SwipeIndicator } from "./SwipeIndicator"
import { WorkspaceDivider } from "./WorkspaceDivider"
import { CHAT_PANE_MIN, type ChatPane, type SplitSide } from "./useSplitView"
import { ownChatWindow } from "./useChatWindows"
import { Spinner } from "@/components/ui/spinner"
import { ChatPreviewLinks, PreviewLinks, type OpenPreview } from "@/shared/previewLinks"
import { GitHubLinks, type OpenGitHub } from "@/shared/githubLinks"
import { ChatHistoryContext } from "@/shared/chatHistoryContext"
import { AssistantWorkspace, type RuntimeComposerPanels } from "@/features/Conversations"
import { checkoutAccess, useWorkspaceAccess } from "@/features/Hub"
import { hideWindowBrowsers, useGitHubPrefetch, Workbench, type ProjectScratchpadsStore } from "@/features/Workbench"
import { workingTreeChangeCount, type WorkingTree } from "@/features/Workbench"
import type { SendPrompt, WorkspaceRunner } from "@/shared/runner"
import type { ChatAttachment } from "@/shared/chatAttachments"
import { SessionRouteFrame } from "@/components/SessionFrame"
import { uid } from "@/features/Sessions"
import type { Session, SessionEdit, SidebarMedia, TurnReview } from "@/features/Sessions"
import type { FileRoot } from "@/features/Sessions"
import type { ProjectScript } from "@/features/Run"
import type { CustomProjectScript, ProjectFolder } from "@/shared/hub"
import { activeWorkbenchTab, openWorkbenchTab, workbenchTabs } from "@/features/Sessions"
import { fileRootKey, ProjectRoots, sameFileRoot } from "@/features/Workbench"
import { OpenMedia, OpenPlan, OpenedPlans, ReplyWorkspace, useStableFn } from "@/features/Conversations"
import { ComposerSlot, MessageFiles } from "@/features/Conversations"

import type { TerminalTabs } from "@/features/Terminal"

const DEFAULT_WORKBENCH_WIDTH = 494
const DEFAULT_TERMINAL_HEIGHT = 190
const chatPaneClass = "relative flex h-full min-h-0 min-w-0 flex-col"
const TerminalPane = lazy(() => import("@/features/Terminal/TerminalPane"))

type WorkspaceProps = {
  computer?: import("@/shared/hosts").WorkspaceComputer
  switchingComputer: boolean
  openDelegation?: (id: string) => void
  delegationComputerName?: (id: string) => string
  directory: string
  projectFolders?: ProjectFolder[]
  projectId: string
  runScript: (root: FileRoot, script: ProjectScript) => void
  customScripts?: CustomProjectScript[]
  prWritingModelId?: string
  projectComputers?: import("@/shared/hosts").WorkspaceComputer[]
  projectSelector?: ReactNode
  routeControls?: ReactNode
  session: Session
  runner?: WorkspaceRunner
  running: boolean
  loading: boolean
  openBrowserSettings: () => void
  openAgentSettings?: () => void
  openUsageSettings?: () => void
  sourceAccountId?: string
  sourceImage?: (path: string) => Promise<string>
  sourceError?: string
  sourceLoading?: boolean
  retrySource?: () => void
  runtimeRequests?: RuntimeComposerPanels
  split?: {
    id: string
    side: SplitSide
    width: number
    ratio: number
    activePane: ChatPane
    content: ReactNode
    tabs: Record<ChatPane, ReactNode[]>
    delegatedContent: Record<ChatPane, ReactNode>
    swap: ReactNode
    actions: ReactNode
    activate: (pane: ChatPane) => void
    resize: (ratio: number) => void
  }
  accessSplitRoot?: (root: FileRoot) => ReturnType<typeof checkoutAccess>
  splitFits: boolean
  chatNotice?: ReactNode
  header: {
    chat: ReactNode
    navigation?: ReactNode
    actions: ReactNode
    fullViewActions: ReactNode
    nativeOverlay: boolean
  }
  sideChats: Session[]
  sideChatAction: (id: string, action: "rename" | "delete", trigger: HTMLElement) => void
  isChatWorking: (chat: Session) => boolean
  createSideChat?: (modelId?: string, prompt?: string) => void
  movesCode: boolean
  chooseComputer?: (computer: import("@/shared/hosts").WorkspaceComputer) => void
  onCloseSideChat?: (id: string) => void
  renderSideChat: (chat: Session) => ReactNode
  scratchpads?: ProjectScratchpadsStore
  onDeleteScratchpad?: (id: string) => Promise<void>
  onDiscardScratchpadDraft?: (draftId: string) => void
  showWorkbench: () => void
  onLastWorkbenchTabClose: () => void
  onBrowserCloseError: () => void
  terminal: boolean
  editTerminalTabs: (edit: (current: TerminalTabs) => TerminalTabs) => void
  terminalTabs: TerminalTabs
  trees: WorkingTree[]
  reviewChat?: Session
  reviewTrees?: WorkingTree[]
  edit: (update: SessionEdit) => void
  send: SendPrompt
  sendCompare?: import("@/shared/runner").SendCompare
  keepCompare?: (taskId: string) => Promise<void>
  judgeCompare?: (groupId: string, modelId: string) => Promise<void>
  editFrom: (turnId: string, prompt: string, attachments?: ChatAttachment[]) => Promise<void>
  emptyNotice?: ReactNode
  stop: () => void
  closeTerminal: () => void
  showChanges: (review?: TurnReview, chatId?: string) => void
}

function SplitPaneContent({ children, delegated }: { children: ReactNode; delegated?: ReactNode }) {
  const history = useContext(ChatHistoryContext)
  return <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
    <div className={`flex min-h-0 min-w-0 flex-1 flex-col ${delegated ? "invisible" : ""}`} inert={Boolean(delegated)} data-visible-split-chat={!delegated || undefined}>
      <ChatHistoryContext.Provider value={history && delegated ? { ...history, viewVisible: false } : history}>{children}</ChatHistoryContext.Provider>
    </div>
    {delegated && <div className="absolute inset-0 flex min-h-0 min-w-0 flex-col" data-visible-split-chat>{delegated}</div>}
  </div>
}

function FullViewComposer({ chatId, hidden, docked, slot }: { chatId: string; hidden: boolean; docked: boolean; slot: (element: HTMLElement | null) => void }) {
  return <div className={hidden ? "hidden" : `pointer-events-none flex max-h-[70%] min-h-0 shrink-0 flex-col items-end px-3 pt-1 pb-3 ${docked ? "" : "absolute inset-x-0 bottom-0 z-30"}`}>
    <div ref={slot} data-chat-id={chatId} data-composer-slot className="flex min-h-0 w-[min(380px,100%)] min-w-0 flex-col has-[>[data-browser-overlay]]:w-[min(520px,100%)]" />
  </div>
}

export function isWorkbenchOpen(
  preferences: Pick<Preferences, "chatContextVisible" | "contextVisible">,
  chatId: string | undefined,
  hasTabs: boolean,
  splitFits: boolean,
) {
  return Boolean(chatId && hasTabs && (preferences.chatContextVisible?.[chatId] ?? preferences.contextVisible) && splitFits)
}

export function Workspace({ runScript, customScripts, computer, switchingComputer, openDelegation, delegationComputerName, directory, projectFolders, projectId, prWritingModelId, projectComputers, projectSelector, routeControls, session, runner, running, loading, openBrowserSettings, openAgentSettings, openUsageSettings, sourceAccountId, sourceImage, sourceError, sourceLoading, retrySource, runtimeRequests, split, accessSplitRoot, splitFits, chatNotice, emptyNotice, header, sideChats, sideChatAction, isChatWorking, createSideChat, movesCode, chooseComputer, onCloseSideChat, renderSideChat, scratchpads, onDeleteScratchpad, onDiscardScratchpadDraft, showWorkbench, onLastWorkbenchTabClose, onBrowserCloseError, terminal, terminalTabs, editTerminalTabs, trees, reviewChat, reviewTrees, edit, send, sendCompare, keepCompare, judgeCompare, editFrom, stop, closeTerminal, showChanges }: WorkspaceProps) {
  const tabs = workbenchTabs(session, sideChats)
  const hasTabs = tabs.length > 0
  const sidePane = usePreference(state => isWorkbenchOpen(state.preferences, session.id, hasTabs, splitFits))
  const workspaceAccess = useWorkspaceAccess()
  const computerId = computer?.id ?? "local"
  const resolved = Boolean(computer) || !workspaceAccess.remote(directory)
  const activeDirectory = computer?.directory || (resolved ? projectFolders?.find(folder => folder.hostId === computerId)?.directory : undefined)
  const activeRoot = useMemo(() => activeDirectory ? { computerId, directory: activeDirectory } : undefined, [computerId, activeDirectory])
  const linkedChats = useMemo(() => [session, ...sideChats], [session, sideChats])
  useGitHubPrefetch(runner?.readGitHub, projectId, linkedChats, (chatId, runId) => runner?.previewRunRoot?.(chatId, runId), activeRoot)
  const { roots, accessFor } = useMemo(() => {
    const registered = [
      ...(projectFolders ?? []).map(folder => ({ computerId: folder.hostId, directory: folder.directory })),
      ...(projectComputers ?? []).flatMap(target => (target.folders ?? []).map(directory => ({ computerId: target.id, directory }))),
    ]
    const rootMap = new Map(registered.map(root => [fileRootKey(root), root]))
    return {
      roots: activeRoot && !rootMap.has(fileRootKey(activeRoot)) ? [activeRoot, ...rootMap.values()] : [...rootMap.values()],
      accessFor(root: FileRoot) {
        if (!rootMap.has(fileRootKey(root))) {
          if (sameFileRoot(root, activeRoot)) return workspaceAccess
          const splitAccess = accessSplitRoot?.(root)
          if (splitAccess) return splitAccess
          const child = runner?.delegations?.views().find(task => task.computerId === root.computerId && task.directory === root.directory && sideChats.some(chat => chat.id === task.child.id))
          return child && runner?.workspaceFor?.(child.child.id, undefined, child.child.modelId)
        }
        return checkoutAccess(runner, root, directory, projectId)
      },
    }
  }, [accessSplitRoot, activeRoot, directory, projectComputers, projectFolders, projectId, runner, sideChats, workspaceAccess])
  const run = useStableFn(runScript)!
  const replyWorkspace = useMemo(() => ({ projectId, roots, custom: customScripts, run }), [projectId, roots, customScripts, run])
  const openTabAndShow = useEffectEvent((tab: Parameters<typeof openWorkbenchTab>[1]) => {
    edit(current => openWorkbenchTab(current, tab))
    showWorkbench()
  })
  const openPreview: OpenPreview = useCallback((preview) => {
    openTabAndShow({ id: uid(), kind: "browser", url: preview.url, preview })
  }, [])
  const openChatPreview = useMemo(() => activeRoot ? (url: string) => openPreview({ ...activeRoot, url }) : undefined, [activeRoot, openPreview])
  const [simulatorBinding, setSimulatorBinding] = useState(() => runner?.simulatorBinding?.(session.id))
  const seenAgentOpen = useRef(0)
  useEffect(() => {
    seenAgentOpen.current = runner?.simulatorBinding?.(session.id)?.openedByAgentAt ?? 0
    setSimulatorBinding(runner?.simulatorBinding?.(session.id))
    if (!runner?.subscribe || !runner.simulatorBinding) return
    return runner.subscribe(() => {
      const next = runner.simulatorBinding?.(session.id)
      setSimulatorBinding(current => JSON.stringify(current) === JSON.stringify(next) ? current : next)
      if (next?.openedByAgentAt && next.openedByAgentAt > seenAgentOpen.current) {
        seenAgentOpen.current = next.openedByAgentAt
        openTabAndShow({ id: uid(), kind: "simulator", computerId: next.computerId, platform: next.platform, deviceId: next.deviceId, deviceName: next.deviceName })
      }
    })
  }, [runner, session.id])
  const [revealedFolder, setRevealedFolder] = useState<{ root: FileRoot; path: string }>()
  useEffect(() => { if (!sidePane) setRevealedFolder(undefined) }, [sidePane])
  useLayoutEffect(() => { if (!sidePane) hideWindowBrowsers() }, [sidePane])
  const nameFor = useCallback((root: FileRoot) => delegationComputerName?.(root.computerId) ?? root.computerId, [delegationComputerName])
  const workingTree = trees[0]
  const changeCount = trees.reduce((sum, tree, index) => sum + workingTreeChangeCount(tree.data, index === 0 ? session.files : []), 0)
  const openGitHub: OpenGitHub = useCallback((ref, root, threadId) => {
    openTabAndShow({ id: uid(), kind: "github", ref, root, threadId })
  }, [])
  const openPlan = useCallback((markdown: string) => {
    openTabAndShow({ id: uid(), kind: "plan", markdown })
  }, [])
  const openMedia = useCallback((gallery: SidebarMedia[], selected: number) => {
    openTabAndShow({ id: uid(), kind: "media", gallery, selected, ...gallery[selected] })
  }, [])
  const openFile = useCallback((path: string, fileDirectory?: string, root?: FileRoot) => {
    openTabAndShow({ id: uid(), kind: "file", path, directory: fileDirectory, root })
  }, [])
  const openRootFile = useCallback((root: FileRoot, path: string) => openFile(path, undefined, root), [openFile])
  const offline = useCallback((root: FileRoot) => {
    const target = projectComputers?.find(entry => entry.id === root.computerId)
    return target ? (target.filesAvailable ?? target.available) === false : false
  }, [projectComputers])
  const reveal = useCallback((root: FileRoot, path: string) => {
    setRevealedFolder({ root, path })
    openTabAndShow({ kind: "panel", id: "files" })
  }, [])
  const messageFilesDirectory = computer?.directory || directory
  const messageFilesValue = useMemo(() => ({
    directory: messageFilesDirectory, open: openFile,
    rootForRun: (runId?: string) => (runId && runner?.previewRunRoot?.(session.id, runId)) || activeRoot,
  }), [messageFilesDirectory, openFile, runner, session.id, activeRoot])
  const projectRootsValue = useMemo(() => ({ roots, workingTrees: trees, accessFor, nameFor, open: openRootFile, offline, reveal }), [roots, trees, accessFor, nameFor, openRootFile, offline, reveal])
  const openedPlans = useMemo(() => new Set((session.workbenchTabs ?? []).flatMap(tab => tab.kind === "plan" ? [tab.markdown] : [])), [session.workbenchTabs])
  const hasSplit = Boolean(split)
  const contextPanel = usePanelRef()
  const chatGroup = useGroupRef()
  const widthKey = `helios:workbench-width:${session.id}${ownChatWindow ? ":detached" : ""}`
  const [width, setWidth] = useState(() => {
    try { return Number(localStorage.getItem(widthKey)) || undefined } catch { return undefined }
  })
  const [openedWorkbench, setOpenedWorkbench] = useState(sidePane)
  if (sidePane && !openedWorkbench) setOpenedWorkbench(true)
  useLayoutEffect(() => {
    const panel = contextPanel.current
    if (hasSplit || !sidePane || !panel) return
    const pixels = width ?? DEFAULT_WORKBENCH_WIDTH
    // The group adopts the open pane's size limits in a nested render after this effect. A microtask runs once it has,
    // and still before paint, so the pane never shows at its minimum width first.
    let current = true
    queueMicrotask(() => {
      if (!current || chatGroup.current?.getLayout()?.context === undefined) return
      if (Math.abs(panel.getSize().inPixels - pixels) > 1) panel.resize(pixels)
    })
    return () => { current = false }
  }, [sidePane, contextPanel, chatGroup, width, hasSplit])
  // Full view lets the right sidebar cover the chat, which stays mounted beneath it.
  const [fullscreen, setFullscreen] = useState(false)
  const attachRef = useRef<(chatId: string, file: File) => Promise<string | undefined>>(null)
  async function attachScreenshot(file: File) {
    const attach = attachRef.current
    if (!attach) throw new Error("The original chat is unavailable.")
    const error = await attach(session.id, file)
    if (error) throw new Error(error)
  }
  const [composerSlot, setComposerSlot] = useState<HTMLElement | null>(null)
  const fullView = fullscreen && sidePane
  const splitWidth = split?.width ?? 0
  const splitRatio = split?.ratio
  const maxContextWidth = splitWidth - CHAT_PANE_MIN * 2 - 2
  const contextSize = sidePane && splitRatio ? Math.min(width ?? DEFAULT_WORKBENCH_WIDTH, maxContextWidth) / (splitWidth - 2) * 100 : 0
  const splitLayout = useMemo(() => {
    if (!splitRatio) return
    const chatWidth = 100 - contextSize
    const layout = { chat: chatWidth * (1 - splitRatio), split: chatWidth * splitRatio }
    return { ...(split?.side === "left" ? { split: layout.split, chat: layout.chat } : layout), context: contextSize }
  }, [contextSize, split?.side, splitRatio])
  useLayoutEffect(() => {
    if (!splitLayout) return
    let current = true
    queueMicrotask(() => {
      if (!current) return
      const group = chatGroup.current
      const layout = group?.getLayout()
      if (layout && Object.keys(layout).length === Object.keys(splitLayout).length) group?.setLayout(splitLayout)
    })
    return () => { current = false }
  }, [chatGroup, splitLayout])

  const activeKind = tabs.find(tab => tab.id === activeWorkbenchTab(session, tabs))?.kind
  const composerPreference = usePreference(state => state.preferences.fullViewComposer)
  const showFullViewComposer = fullView && composerPreference && activeKind !== "side-chat" && activeKind !== "panel" && activeKind !== "file"
  const chatPanel = useRef<HTMLDivElement>(null)
  const restorePromptFocus = useRef(false)
  const promptSelector = 'form[aria-label="Prompt composer"] [role="textbox"]'
  const toggleFullView = useCallback(() => {
    const panel = showFullViewComposer ? composerSlot : chatPanel.current
    restorePromptFocus.current = panel?.querySelector(promptSelector) === document.activeElement
    setFullscreen(open => !open)
  }, [showFullViewComposer, composerSlot])
  useLayoutEffect(() => {
    const panel = showFullViewComposer ? composerSlot : chatPanel.current
    if (!panel || !restorePromptFocus.current) return
    restorePromptFocus.current = false
    panel.querySelector<HTMLElement>(promptSelector)?.focus({ preventScroll: true })
  }, [showFullViewComposer, composerSlot])
  useEffect(() => { setFullscreen(false) }, [session.id, sidePane, split?.id])
  // The Full view shortcut reaches this state through the window, like the search shortcut does for the Files tab.
  useEffect(() => {
    window.addEventListener("helios-toggle-full-view", toggleFullView)
    return () => window.removeEventListener("helios-toggle-full-view", toggleFullView)
  }, [toggleFullView])
  const setup = runtimeRequests?.setups?.find(job => job.state === "running")
  const [hiddenSetup, setHiddenSetup] = useState<string>()
  const dock = terminal || Boolean(setup && hiddenSetup !== setup.attempt)
  const terminalPanel = usePanelRef()
  const terminalHeightKey = ownChatWindow ? `helios:terminal-height:${ownChatWindow}` : "helios:terminal-height"
  const [terminalHeight, setTerminalHeight] = useState(() => {
    try { return Number(localStorage.getItem(terminalHeightKey)) || undefined } catch { return undefined }
  })
  const [openedTerminal, setOpenedTerminal] = useState(dock ? session.id : undefined)
  useLayoutEffect(() => { setOpenedTerminal(current => dock ? session.id : current === session.id ? current : undefined) }, [dock, session.id])
  useLayoutEffect(() => {
    const panel = terminalPanel.current
    if (!dock || !panel) return
    const pixels = terminalHeight ?? DEFAULT_TERMINAL_HEIGHT
    if (Math.abs(panel.getSize().inPixels - pixels) > 1) panel.resize(pixels)
  }, [dock, terminalPanel, terminalHeight])
  const terminalLayout = useDefaultLayout({ id: ownChatWindow ? `helios:terminal:${ownChatWindow}` : "helios:terminal", panelIds: ["workspace", "terminal"], onlySaveAfterUserInteractions: true })
  const swipePane = fullView ? undefined : split?.activePane ?? "primary"

  const primaryLeads = split?.side !== "left"
  const dragRegion = header.nativeOverlay || undefined
  const splitHeader = (pane: ChatPane, leading: boolean) => split && !fullView && <header
    className="absolute inset-x-0 top-0 z-30 flex h-[44px] min-w-0 items-center gap-1.5 pe-3 select-none"
    data-tauri-drag-region={dragRegion}>
    {leading && header.navigation}
    <div className="flex min-w-0 items-center gap-1 overflow-x-auto overscroll-x-contain first:ms-3 [scrollbar-width:none]">{split.tabs[pane]}</div>
    {leading && split.swap}
    <div className="flex-1 self-stretch" data-tauri-drag-region={dragRegion} />
    {!leading && split.actions}
  </header>
  // The collapsed sidebar puts window navigation on the chat's leading edge.
  const chatMinSize = split ? `${CHAT_PANE_MIN}px` : sidePane ? (header.navigation ? "270px" : "25%") : 0
  const primary = <ResizablePanel key="chat" id="chat" className="relative" minSize={chatMinSize}>
    {split ? splitHeader("primary", primaryLeads) : !fullView && header.chat}
    <div ref={chatPanel} data-chat-pane="primary" tabIndex={-1}
      data-active={split?.activePane === "primary" || undefined}
      onPointerDownCapture={() => split?.activate("primary")} onFocusCapture={() => split?.activate("primary")}
      inert={fullView && hasSplit} className={`@container ${chatPaneClass} ${split ? "pt-[44px]" : ""}`}>
      {primaryLeads && chatNotice && <div className={split ? "shrink-0" : "mt-[44px] shrink-0"}>{chatNotice}</div>}
      <SplitPaneContent delegated={split?.delegatedContent.primary && <PreviewLinks.Provider value={openPreview}>{split.delegatedContent.primary}</PreviewLinks.Provider>}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ComposerSlot.Provider value={showFullViewComposer ? composerSlot : null}><PreviewLinks.Provider value={openPreview}><AssistantWorkspace attachRef={attachRef} splitPane={Boolean(split)} computer={computer} projectComputers={projectComputers} openDelegation={openDelegation} delegationComputerName={delegationComputerName} directory={directory} projectSelector={split ? undefined : projectSelector} routeControls={routeControls} session={session} runner={runner}
        openAgentSettings={openAgentSettings} openUsageSettings={openUsageSettings} sourceAccountId={sourceAccountId} sourceImage={sourceImage} sourceError={sourceError} sourceLoading={sourceLoading} retrySource={retrySource}
        loading={loading || workingTree.busy || (!workingTree.data && !workingTree.error)}
        running={running} updatingFiles={switchingComputer || trees.some(tree => tree.updatingFiles)} changeCount={changeCount}
        runtimeRequests={runtimeRequests} edit={edit} send={send} sendCompare={sendCompare} keepCompare={keepCompare} judgeCompare={judgeCompare} editFrom={editFrom} emptyNotice={emptyNotice} stop={stop} reviewChanges={showChanges} createSideChat={createSideChat} movesCode={movesCode} chooseComputer={chooseComputer} /></PreviewLinks.Provider></ComposerSlot.Provider>
      </div>
      </SplitPaneContent>
      {swipePane === "primary" && <SwipeIndicator />}
    </div>
  </ResizablePanel>
  const secondary = split && <ResizablePanel key="split" id="split" className="relative" minSize={`${CHAT_PANE_MIN}px`}>
    {splitHeader("secondary", !primaryLeads)}
    <section data-chat-pane="secondary" tabIndex={-1} aria-label="Secondary chat pane"
      data-active={split.activePane === "secondary" || undefined}
      onPointerDownCapture={event => {
        if (event.target instanceof Element && event.currentTarget.contains(event.target) &&
            !event.currentTarget.contains(document.activeElement) &&
            !event.target.closest("button, a, input, textarea, select, [contenteditable]")) {
          event.currentTarget.focus({ preventScroll: true })
        }
        split.activate("secondary")
      }}
      onFocusCapture={() => split.activate("secondary")}
      inert={fullView} className={`${chatPaneClass} pt-[44px]`}>
      {!primaryLeads && chatNotice}
      <PreviewLinks.Provider value={openPreview}>
        <SplitPaneContent delegated={split.delegatedContent.secondary}>{split.content}</SplitPaneContent>
      </PreviewLinks.Provider>
      {swipePane === "secondary" && <SwipeIndicator />}
    </section>
  </ResizablePanel>
  const splitDivider = split && <WorkspaceDivider key="split-divider" id="split-divider" aria-label="Resize chat panes"
    disableDoubleClick onDoubleClick={() => {
      const group = chatGroup.current
      const layout = group?.getLayout()
      if (!layout?.chat || !layout.split) return
      const half = (layout.chat + layout.split) / 2
      group?.setLayout({ ...layout, chat: half, split: half })
      split.resize(0.5)
    }} />

  return <ReplyWorkspace.Provider value={replyWorkspace}><ProjectRoots.Provider value={projectRootsValue}><MessageFiles.Provider value={messageFilesValue}><GitHubLinks.Provider value={openGitHub}><OpenMedia.Provider value={openMedia}><OpenPlan.Provider value={openPlan}><OpenedPlans.Provider value={openedPlans}><SessionRouteFrame>
    <ResizableGroup orientation="vertical" defaultLayout={terminalLayout.defaultLayout} onLayoutChanged={(layout, meta) => {
      terminalLayout.onLayoutChanged(layout, meta)
      if (!meta.isUserInteraction || !dock) return
      const pixels = terminalPanel.current?.getSize().inPixels
      if (!pixels || pixels <= 0) return
      setTerminalHeight(pixels)
      try { localStorage.setItem(terminalHeightKey, String(pixels)) } catch { /* Keep the in-memory height. */ }
    }}>
      <ResizablePanel id="workspace" minSize={dock ? "38%" : 0}>
        <ResizableGroup data-split-area id={split?.side === "left" ? "chat-layout-left" : "chat-layout-right"} className="relative"
          groupRef={chatGroup} defaultLayout={splitLayout} orientation="horizontal" onLayoutChanged={(layout, { isUserInteraction }) => {
          if (!isUserInteraction) return
          if (split && layout.chat && layout.split) {
            const ratio = layout.split / (layout.chat + layout.split)
            split.resize(Math.abs(ratio - 0.5) < 0.025 ? 0.5 : ratio)
            if (Math.abs(ratio - 0.5) < 0.025 && ratio !== 0.5) {
              const half = (layout.chat + layout.split) / 2
              chatGroup.current?.setLayout({ ...layout, chat: half, split: half })
            }
          }
          const panel = contextPanel.current
          if (!panel || layout.context === undefined) return
          if (!split && Math.abs(layout.context - 50) < 2.5) panel.resize("50%")
          const pixels = panel.getSize().inPixels
          if (pixels <= 0) return
          setWidth(pixels)
          try { localStorage.setItem(widthKey, String(pixels)) } catch { /* Keep the in-memory width. */ }
        }}>
          {split?.side === "left" ? [secondary, splitDivider, primary] : [primary, splitDivider, secondary]}
          {sidePane && (
            <WorkspaceDivider aria-label="Resize right sidebar" hidden={fullView} onDoubleClick={() => {
              contextPanel.current?.resize(DEFAULT_WORKBENCH_WIDTH)
              setWidth(undefined)
              try { localStorage.removeItem(widthKey) } catch { /* Keep the default in this view. */ }
            }} />
          )}
          {/* Clip the laid-out workbench like the project sidebar so file previews keep their viewport. */}
          <ResizablePanel id="context" className={fullView ? "absolute! inset-0 z-20" : !sidePane ? "overflow-hidden!" : undefined} panelRef={contextPanel}
            defaultSize={sidePane ? width ?? DEFAULT_WORKBENCH_WIDTH : 0} minSize={sidePane ? "168px" : 0}
            maxSize={sidePane ? split ? maxContextWidth : "75%" : 0} groupResizeBehavior="preserve-pixel-size">
              <aside inert={!sidePane} data-workbench-full-view={fullView || undefined}
                className={`relative flex h-full min-h-0 min-w-0 flex-col bg-background [contain:layout_style] ${sidePane ? "" : "invisible"}`}
                style={sidePane ? undefined : { minWidth: width ?? DEFAULT_WORKBENCH_WIDTH }}
                aria-label="Right sidebar">
                {fullView && <SwipeIndicator />}
                {(sidePane || openedWorkbench) && tabs.length > 0 &&
                  <PreviewLinks.Provider value={openPreview}><ChatPreviewLinks.Provider value={openChatPreview}><Workbench visible={sidePane} openBrowserSettings={openBrowserSettings} attachScreenshot={runner?.uploadAttachment ? attachScreenshot : undefined} simulatorBinding={simulatorBinding} projectId={projectId} prWritingModelId={prWritingModelId} runner={runner} directory={directory} roots={roots} activeRoot={activeRoot} revealedFolder={revealedFolder} accessFor={accessFor} session={session} reviewChat={reviewChat} edit={edit} trees={trees} reviewTrees={reviewTrees} sideChats={sideChats} sideChatAction={sideChatAction} isChatWorking={isChatWorking} renderSideChat={renderSideChat} createSideChat={createSideChat} onCloseSideChat={onCloseSideChat} scratchpads={scratchpads} onDeleteScratchpad={onDeleteScratchpad} onDiscardScratchpadDraft={onDiscardScratchpadDraft} terminalOpen={terminal} toggleTerminal={closeTerminal} onLastTabClose={onLastWorkbenchTabClose} onBrowserCloseError={onBrowserCloseError} fullscreen={fullView} toggleFullscreen={toggleFullView} nativeOverlay={header.nativeOverlay} headerStart={fullView ? header.navigation : undefined} headerActions={fullView ? header.fullViewActions : header.actions} /></ChatPreviewLinks.Provider></PreviewLinks.Provider>}
                {fullView && <FullViewComposer chatId={session.id} hidden={!showFullViewComposer} docked={activeKind === "browser" && !navigator.platform.startsWith("Mac")} slot={setComposerSlot} />}
              </aside>
          </ResizablePanel>
        </ResizableGroup>
      </ResizablePanel>
      {dock && <WorkspaceDivider aria-label="Resize terminal" />}
      {/* Keep the mounted terminal clipped at its laid-out height so hiding and reopening stay instant. */}
      <ResizablePanel id="terminal" className={!dock ? "overflow-hidden!" : undefined} panelRef={terminalPanel}
        defaultSize={dock ? terminalHeight ?? DEFAULT_TERMINAL_HEIGHT : 0} minSize={dock ? "105px" : 0}
        maxSize={dock ? "60%" : 0} groupResizeBehavior="preserve-pixel-size">
        <div inert={!dock} className={`flex h-full min-h-0 min-w-0 flex-col ${dock ? "" : "invisible"}`}
          style={dock ? undefined : { minHeight: terminalHeight ?? DEFAULT_TERMINAL_HEIGHT }}>
          {(dock || openedTerminal === session.id) &&
            <Suspense fallback={<section className="flex h-full min-h-0 min-w-0 flex-col bg-(--terminal-surface)" aria-label="Terminal pane"><div className="h-(--header-height) shrink-0" /><div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground" role="status"><Spinner />Opening terminal…</div></section>}>
              <TerminalPane setup={setup} key={session.id} edit={editTerminalTabs} closeAccess={root => checkoutAccess(runner, root, directory, projectId)} activeRoot={activeRoot} activeAvailable={computer?.available !== false} hide={() => { setHiddenSetup(setup?.attempt); if (terminal) closeTerminal() }} tabs={terminalTabs} />
            </Suspense>}
        </div>
      </ResizablePanel>
    </ResizableGroup>
  </SessionRouteFrame></OpenedPlans.Provider></OpenPlan.Provider></OpenMedia.Provider></GitHubLinks.Provider></MessageFiles.Provider></ProjectRoots.Provider></ReplyWorkspace.Provider>
}
