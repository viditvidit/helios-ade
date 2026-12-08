import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { ReactNode } from "react"
import { useDefaultLayout, usePanelRef } from "react-resizable-panels"
import { ResizableGroup, ResizablePanel } from "@/components/ui/resizable"
import { WorkspaceDivider } from "./WorkspaceDivider"
import { ownChatWindow } from "./useChatWindows"
import { Spinner } from "@/components/ui/spinner"
import { ChatPreviewLinks, PreviewLinks, type OpenPreview } from "@/shared/previewLinks"
import { GitHubLinks, type OpenGitHub } from "@/shared/githubLinks"
import { AssistantWorkspace, type RuntimeComposerPanels } from "@/features/Conversations"
import { checkoutAccess, useWorkspaceAccess } from "@/features/Hub"
import { useGitHubPrefetch, Workbench, type ProjectScratchpadsStore } from "@/features/Workbench"
import { workingTreeChangeCount, type WorkingTree } from "@/features/Workbench"
import type { SendPrompt, WorkspaceRunner } from "@/shared/runner"
import { SessionRouteFrame } from "@/components/SessionFrame"
import { uid } from "@/features/Sessions"
import type { Session, SessionEdit, TurnReview } from "@/features/Sessions"
import type { FileRoot } from "@/features/Sessions"
import type { ProjectFolder } from "@/shared/hub"
import { activeWorkbenchTab, openWorkbenchTab, workbenchTabs } from "@/features/Sessions"
import { fileRootKey, ProjectRoots, sameFileRoot } from "@/features/Workbench"
import { OpenPlan, OpenedPlans } from "@/features/Conversations"
import { ComposerSlot, MessageFiles } from "@/features/Conversations"

import type { TerminalTabs } from "@/features/Terminal"

const DEFAULT_WORKBENCH_WIDTH = 494
const TerminalPane = lazy(() => import("@/features/Terminal/TerminalPane"))

type WorkspaceProps = {
  computer?: import("@/shared/hosts").WorkspaceComputer
  commandComputer?: import("@/shared/hosts").WorkspaceComputer
  openDelegation?: (id: string) => void
  delegationComputerName?: (id: string) => string
  directory: string
  projectFolders?: ProjectFolder[]
  projectId: string
  prWritingModelId?: string
  projectComputers?: import("@/shared/hosts").WorkspaceComputer[]
  projectSelector?: ReactNode
  routeControls?: ReactNode
  session: Session
  runner?: WorkspaceRunner
  running: boolean
  loading: boolean
  openAgentSettings?: () => void
  openUsageSettings?: () => void
  sourceAccountId?: string
  sourceImage?: (path: string) => Promise<string>
  sourceError?: string
  sourceLoading?: boolean
  retrySource?: () => void
  runtimeRequests?: RuntimeComposerPanels
  sidePane: boolean
  sideChats: Session[]
  sideChatAction: (id: string, action: "rename" | "delete", trigger: HTMLElement) => void
  isChatWorking: (chat: Session) => boolean
  createSideChat?: (modelId?: string, prompt?: string) => void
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
  editFrom: (turnId: string, prompt: string) => Promise<void>
  stop: () => void
  closeTerminal: () => void
  showChanges: (review?: TurnReview) => void
}

function FullViewComposer({ chatId, hidden, docked, slot }: { chatId: string; hidden: boolean; docked: boolean; slot: (element: HTMLElement | null) => void }) {
  return <div className={hidden ? "hidden" : `pointer-events-none flex max-h-[70%] min-h-0 shrink-0 flex-col items-end px-3 pt-1 pb-3 ${docked ? "" : "absolute inset-x-0 bottom-0 z-30"}`}>
    <div ref={slot} data-chat-id={chatId} data-composer-slot className="flex min-h-0 w-[min(380px,100%)] min-w-0 flex-col has-[>[data-browser-overlay]]:w-[min(520px,100%)]" />
  </div>
}

export function Workspace({ computer, commandComputer, openDelegation, delegationComputerName, directory, projectFolders, projectId, prWritingModelId, projectComputers, projectSelector, routeControls, session, runner, running, loading, openAgentSettings, openUsageSettings, sourceAccountId, sourceImage, sourceError, sourceLoading, retrySource, runtimeRequests, sidePane, sideChats, sideChatAction, isChatWorking, createSideChat, onCloseSideChat, renderSideChat, scratchpads, onDeleteScratchpad, onDiscardScratchpadDraft, showWorkbench, onLastWorkbenchTabClose, onBrowserCloseError, terminal, terminalTabs, editTerminalTabs, trees, reviewChat, reviewTrees, edit, send, editFrom, stop, closeTerminal, showChanges }: WorkspaceProps) {
  const workspaceAccess = useWorkspaceAccess()
  const viewed = commandComputer ?? computer
  const computerId = viewed?.id ?? "local"
  const resolved = Boolean(viewed) || !workspaceAccess.remote(directory)
  const activeDirectory = viewed?.directory || (resolved ? projectFolders?.find(folder => folder.hostId === computerId)?.directory : undefined)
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
          const child = runner?.delegations?.views().find(task => task.computerId === root.computerId && task.directory === root.directory && sideChats.some(chat => chat.id === task.child.id))
          return child && runner?.workspaceFor?.(child.child.id, undefined, child.child.modelId)
        }
        return checkoutAccess(runner, root, directory, projectId)
      },
    }
  }, [activeRoot, directory, projectComputers, projectFolders, projectId, runner, sideChats, workspaceAccess])
  const openPreview: OpenPreview = (preview) => {
    edit(current => openWorkbenchTab(current, { id: uid(), kind: "browser", url: preview.url, preview }))
    showWorkbench()
  }
  const [revealedFolder, setRevealedFolder] = useState<{ root: FileRoot; path: string }>()
  useEffect(() => { if (!sidePane) setRevealedFolder(undefined) }, [sidePane])
  const nameFor = (root: FileRoot) => delegationComputerName?.(root.computerId) ?? root.computerId
  const workingTree = trees[0]
  const changeCount = trees.reduce((sum, tree, index) => sum + workingTreeChangeCount(tree.data, index === 0 ? session.files : []), 0)
  const openGitHub: OpenGitHub = (ref, root, threadId) => {
    edit(current => openWorkbenchTab(current, { id: uid(), kind: "github", ref, root, threadId }))
    showWorkbench()
  }
  function openPlan(markdown: string) {
    const id = uid()
    edit(current => openWorkbenchTab(current, { id, kind: "plan", markdown }))
    showWorkbench()
  }
  function openFile(path: string, fileDirectory?: string, root?: FileRoot) {
    const id = uid()
    edit(current => openWorkbenchTab(current, { id, kind: "file", path, directory: fileDirectory, root }))
    showWorkbench()
  }
  const openedPlans = useMemo(() => new Set(workbenchTabs(session).flatMap(tab => tab.kind === "plan" ? [tab.markdown] : [])), [session])
  const contextPanel = usePanelRef()
  const widthKey = `helios:workbench-width:${session.id}${ownChatWindow ? ":detached" : ""}`
  const [width, setWidth] = useState(() => {
    try { return Number(localStorage.getItem(widthKey)) || undefined } catch { return undefined }
  })
  useLayoutEffect(() => {
    const panel = contextPanel.current
    if (!sidePane || !width || !panel) return
    const frame = requestAnimationFrame(() => {
      if (Math.abs(panel.getSize().inPixels - width) > 1) panel.resize(width)
    })
    return () => cancelAnimationFrame(frame)
  }, [sidePane, contextPanel, width])
  // Full view lets the right sidebar cover the chat, which stays mounted beneath it.
  const [fullscreen, setFullscreen] = useState(false)
  const [composerSlot, setComposerSlot] = useState<HTMLElement | null>(null)
  const fullView = fullscreen && sidePane
  const tabs = workbenchTabs(session, sideChats)
  const activeKind = tabs.find(tab => tab.id === activeWorkbenchTab(session, tabs))?.kind
  const showFullViewComposer = fullView && activeKind !== "side-chat" && activeKind !== "panel" && activeKind !== "file"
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
  useEffect(() => { setFullscreen(false) }, [session.id, sidePane])
  // The Full view shortcut reaches this state through the window, like the search shortcut does for the Files tab.
  useEffect(() => {
    window.addEventListener("helios-toggle-full-view", toggleFullView)
    return () => window.removeEventListener("helios-toggle-full-view", toggleFullView)
  }, [toggleFullView])
  const terminalLayout = useDefaultLayout({ id: ownChatWindow ? `helios:terminal:${ownChatWindow}` : "helios:terminal", panelIds: terminal ? ["workspace", "terminal"] : ["workspace"], onlySaveAfterUserInteractions: true })

  return <ProjectRoots.Provider value={{ roots, workingTrees: trees, accessFor, nameFor, open: (root, path) => openFile(path, undefined, root), offline: root => projectComputers?.find(target => target.id === root.computerId)?.available === false, reveal(root, path) {
    setRevealedFolder({ root, path })
    edit(current => openWorkbenchTab(current, { kind: "panel", id: "files" }))
    showWorkbench()
  } }}><MessageFiles.Provider value={{ directory: computer?.directory || commandComputer?.directory || directory, open: openFile }}><GitHubLinks.Provider value={openGitHub}><OpenPlan.Provider value={openPlan}><OpenedPlans.Provider value={openedPlans}><SessionRouteFrame>
    <ResizableGroup orientation="vertical" defaultLayout={terminalLayout.defaultLayout} onLayoutChanged={terminalLayout.onLayoutChanged}>
      <ResizablePanel id="workspace" minSize={terminal ? "38%" : 0}>
        <ResizableGroup className="relative" orientation="horizontal" onLayoutChanged={(layout, { isUserInteraction }) => {
          const panel = contextPanel.current
          if (!isUserInteraction || !panel) return
          if (Math.abs(layout.context - 50) < 2.5) panel.resize("50%")
          const pixels = panel.getSize().inPixels
          if (pixels <= 0) return
          setWidth(pixels)
          try { localStorage.setItem(widthKey, String(pixels)) } catch { /* Keep the in-memory width. */ }
        }}>
          <ResizablePanel id="chat" minSize={sidePane ? "25%" : 0}>
            <div ref={chatPanel} className="@container flex h-full min-h-0 min-w-0 flex-col">
              <ComposerSlot.Provider value={showFullViewComposer ? composerSlot : null}><PreviewLinks.Provider value={openPreview}><AssistantWorkspace computer={computer} commandComputer={commandComputer} openDelegation={openDelegation} delegationComputerName={delegationComputerName} directory={directory} projectSelector={projectSelector} routeControls={routeControls} session={session} runner={runner}
                openAgentSettings={openAgentSettings} openUsageSettings={openUsageSettings} sourceAccountId={sourceAccountId} sourceImage={sourceImage} sourceError={sourceError} sourceLoading={sourceLoading} retrySource={retrySource}
                loading={loading || workingTree.busy || (!workingTree.data && !workingTree.error)}
                running={running} updatingFiles={trees.some(tree => tree.updatingFiles)} changeCount={changeCount}
                runtimeRequests={runtimeRequests} edit={edit} send={send} editFrom={editFrom} stop={stop} reviewChanges={showChanges} createSideChat={createSideChat} /></PreviewLinks.Provider></ComposerSlot.Provider>
            </div>
          </ResizablePanel>
          {sidePane && <>
            <WorkspaceDivider aria-label="Resize right sidebar" hidden={fullView} onDoubleClick={() => {
              contextPanel.current?.resize(DEFAULT_WORKBENCH_WIDTH)
              setWidth(undefined)
              try { localStorage.removeItem(widthKey) } catch { /* Keep the default in this view. */ }
            }} />
            <ResizablePanel id="context" className={fullView ? "absolute! inset-0 z-20" : undefined} panelRef={contextPanel} defaultSize={DEFAULT_WORKBENCH_WIDTH} minSize="168px" maxSize="75%" groupResizeBehavior="preserve-pixel-size">
              <aside className="relative flex h-full min-h-0 min-w-0 flex-col bg-background" aria-label="Right sidebar">
                <PreviewLinks.Provider value={openPreview}><ChatPreviewLinks.Provider value={activeRoot && (url => openPreview({ ...activeRoot, url }))}><Workbench projectId={projectId} prWritingModelId={prWritingModelId} runner={runner} directory={directory} roots={roots} activeRoot={activeRoot} revealedFolder={revealedFolder} accessFor={accessFor} session={session} reviewChat={reviewChat} edit={edit} trees={trees} reviewTrees={reviewTrees} sideChats={sideChats} sideChatAction={sideChatAction} isChatWorking={isChatWorking} renderSideChat={renderSideChat} createSideChat={createSideChat} onCloseSideChat={onCloseSideChat} scratchpads={scratchpads} onDeleteScratchpad={onDeleteScratchpad} onDiscardScratchpadDraft={onDiscardScratchpadDraft} terminalOpen={terminal} toggleTerminal={closeTerminal} onLastTabClose={onLastWorkbenchTabClose} onBrowserCloseError={onBrowserCloseError} fullscreen={fullView} toggleFullscreen={toggleFullView} /></ChatPreviewLinks.Provider></PreviewLinks.Provider>
                {fullView && <FullViewComposer chatId={session.id} hidden={!showFullViewComposer} docked={activeKind === "browser" && !navigator.platform.startsWith("Mac")} slot={setComposerSlot} />}
              </aside>
            </ResizablePanel>
          </>}
        </ResizableGroup>
      </ResizablePanel>
      {terminal && <>
        <WorkspaceDivider aria-label="Resize terminal" />
        <ResizablePanel id="terminal" defaultSize="190px" minSize="105px" maxSize="60%" groupResizeBehavior="preserve-pixel-size">
          <Suspense fallback={<section className="flex h-full min-h-0 min-w-0 flex-col bg-(--terminal-surface)" aria-label="Terminal pane"><div className="h-(--header-height) shrink-0" /><div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground" role="status"><Spinner />Opening terminal…</div></section>}>
            <TerminalPane key={session.id} edit={editTerminalTabs} closeAccess={root => checkoutAccess(runner, root, directory, projectId)} activeRoot={activeRoot} activeAvailable={viewed?.available !== false} hide={closeTerminal} tabs={terminalTabs} />
          </Suspense>
        </ResizablePanel>
      </>}
    </ResizableGroup>
  </SessionRouteFrame></OpenedPlans.Provider></OpenPlan.Provider></GitHubLinks.Provider></MessageFiles.Provider></ProjectRoots.Provider>
}
