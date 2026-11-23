import { lazy, Suspense, useMemo } from "react"
import type { ReactNode } from "react"
import { useDefaultLayout } from "react-resizable-panels"
import { ResizableGroup, ResizablePanel, ResizeHandle } from "@/components/ui/resizable"
import { Spinner } from "@/components/ui/spinner"
import { AssistantWorkspace } from "@/features/Conversations"
import { localWorkspaceAccess, WorkspaceAccessContext, useWorkspaceAccess } from "@/features/Hub/workspaceAccess"
import { Workbench, workingTreeChangeCount } from "@/features/Workbench"
import type { WorkingTree } from "@/features/Workbench"
import type { SendPrompt, WorkspaceRunner } from "@/shared/runner"
import { SessionRouteFrame } from "@/components/SessionFrame"
import { uid } from "@/features/Sessions"
import type { Session, SessionEdit } from "@/features/Sessions"
import type { FileRoot } from "@/features/Sessions/workspaceState"
import type { ProjectFolder } from "@/shared/hub"
import { openWorkbenchTab, workbenchTabs } from "@/features/Sessions/workspaceState"
import { OpenPlan, OpenedPlans } from "@/features/Conversations/planContext"
import { MessageFiles } from "@/features/Conversations/MessageText"

import type { TerminalRoutes } from "@/features/Terminal/TerminalPane"

const TerminalPane = lazy(() => import("@/features/Terminal/TerminalPane"))

type WorkspaceProps = {
  computer?: import("@/shared/hosts").WorkspaceComputer
  commandComputer?: import("@/shared/hosts").WorkspaceComputer
  openDelegation?: (id: string) => void
  delegationComputerName?: (id: string) => string
  directory: string
  projectFolders?: ProjectFolder[]
  projectSelector?: ReactNode
  session: Session
  runner?: WorkspaceRunner
  running: boolean
  loading: boolean
  openAgentSettings?: () => void
  continueSource?: () => void
  sourceAccountId?: string
  sourceImage?: (path: string) => Promise<string>
  sourceError?: string
  sourceLoading?: boolean
  retrySource?: () => void
  runtimeRequests?: ReactNode
  sidePane: boolean
  sideChats: Session[]
  createSideChat?: (modelId?: string) => void
  renderSideChat: (chat: Session) => ReactNode
  showWorkbench: () => void
  terminal: boolean
  terminalRoutes: TerminalRoutes
  workingTree: WorkingTree
  workbenchReview?: { files: Session["files"]; workspace: ReturnType<typeof useWorkspaceAccess>; workingTree: WorkingTree }
  edit: (update: SessionEdit) => void
  send: SendPrompt
  editFrom: (turnId: string) => void
  stop: () => void
  closeTerminal: () => void
  showChanges: () => void
}

export function Workspace({ computer, commandComputer, openDelegation, delegationComputerName, directory, projectFolders, projectSelector, session, runner, running, loading, openAgentSettings, continueSource, sourceAccountId, sourceImage, sourceError, sourceLoading, retrySource, runtimeRequests, sidePane, sideChats, createSideChat, renderSideChat, showWorkbench, terminal, terminalRoutes, workingTree, workbenchReview, edit, send, editFrom, stop, closeTerminal, showChanges }: WorkspaceProps) {
  const workspaceAccess = useWorkspaceAccess()
  const viewed = commandComputer ?? computer
  const computerId = viewed?.id ?? "local"
  const resolved = Boolean(viewed) || !workspaceAccess.remote(directory)
  const activeDirectory = viewed?.directory || (resolved ? projectFolders?.find(folder => folder.hostId === computerId)?.directory : undefined)
  const activeRoot = activeDirectory ? { computerId, directory: activeDirectory } : undefined
  const registered = [
    ...(projectFolders ?? []),
    ...(viewed?.folders ?? []).map(directory => ({ hostId: computerId, directory })),
  ]
  const roots = !resolved ? [] : [...new Set([activeDirectory, ...registered.filter(folder => folder.hostId === computerId).map(folder => folder.directory)])]
    .flatMap(directory => directory ? [{ computerId, directory }] : [])
  const accessFor = (root: FileRoot) => {
    const current = root.computerId === computerId && root.directory === activeDirectory
    const isRegistered = registered.some(folder => folder.hostId === root.computerId && folder.directory === root.directory)
    if (!isRegistered) return current ? workspaceAccess : undefined
    if (root.computerId === "local") return localWorkspaceAccess
    return runner?.workspaceFor?.("", undefined, undefined, { id: root.computerId, name: delegationComputerName?.(root.computerId) ?? root.computerId,
      directory: root.directory, projectDirectory: directory, projectId: viewed?.projectId ?? computer?.projectId, projectFolder: root.directory, kind: "device", available: true })
  }
  const changeCount = workingTreeChangeCount(workingTree.data, session.files)
  function openPlan(markdown: string) {
    const id = uid()
    edit(current => openWorkbenchTab(current, { id, kind: "plan", markdown }, changeCount > 0))
    showWorkbench()
  }
  function openFile(path: string, fileDirectory?: string) {
    const id = uid()
    edit(current => openWorkbenchTab(current, { id, kind: "file", path, directory: fileDirectory }, changeCount > 0))
    showWorkbench()
  }
  const openedPlans = useMemo(() => new Set(workbenchTabs(session).flatMap(tab => tab.kind === "plan" ? [tab.markdown] : [])), [session])
  const contextLayout = useDefaultLayout({ id: "helios:context", panelIds: sidePane ? ["chat", "context"] : ["chat"], onlySaveAfterUserInteractions: true })
  const terminalLayout = useDefaultLayout({ id: "helios:terminal", panelIds: terminal ? ["workspace", "terminal"] : ["workspace"], onlySaveAfterUserInteractions: true })

  return <MessageFiles.Provider value={{ directory: computer?.directory || commandComputer?.directory || directory, open: openFile }}><OpenPlan.Provider value={openPlan}><OpenedPlans.Provider value={openedPlans}><SessionRouteFrame>
    <ResizableGroup orientation="vertical" defaultLayout={terminalLayout.defaultLayout} onLayoutChanged={terminalLayout.onLayoutChanged}>
      <ResizablePanel id="workspace" minSize={terminal ? "38%" : 0}>
        <ResizableGroup orientation="horizontal" defaultLayout={contextLayout.defaultLayout} onLayoutChanged={contextLayout.onLayoutChanged} className="workspace-page">
          <ResizablePanel id="chat" minSize={sidePane ? "38%" : 0}>
            <div className="chat-pane">
              <AssistantWorkspace computer={computer} commandComputer={commandComputer} openDelegation={openDelegation} delegationComputerName={delegationComputerName} directory={directory} projectSelector={projectSelector} branch={workingTree.data?.branch ?? undefined} session={session} runner={runner}
                openAgentSettings={openAgentSettings} continueSource={continueSource} sourceAccountId={sourceAccountId} sourceImage={sourceImage} sourceError={sourceError} sourceLoading={sourceLoading} retrySource={retrySource}
                loading={loading || workingTree.busy || (!workingTree.data && !workingTree.error)}
                running={running} updatingFiles={workingTree.updatingFiles} changeCount={changeCount}
                runtimeRequests={runtimeRequests} edit={edit} send={send} editFrom={editFrom} stop={stop} reviewChanges={showChanges} createSideChat={createSideChat} />
            </div>
          </ResizablePanel>
          {sidePane && <>
            <ResizeHandle aria-label="Resize workbench" />
            <ResizablePanel id="context" defaultSize="494px" minSize="168px" maxSize="60%" groupResizeBehavior="preserve-pixel-size">
              <aside className="side-pane" aria-label="Workbench">
                <WorkspaceAccessContext.Provider value={workbenchReview?.workspace ?? workspaceAccess}>
                  <Workbench directory={directory} roots={roots} activeRoot={activeRoot} accessFor={accessFor} session={workbenchReview ? { ...session, files: workbenchReview.files } : session} edit={edit} workingTree={workbenchReview?.workingTree ?? workingTree} sideChats={sideChats} renderSideChat={renderSideChat} />
                </WorkspaceAccessContext.Provider>
              </aside>
            </ResizablePanel>
          </>}
        </ResizableGroup>
      </ResizablePanel>
      {terminal && <>
        <ResizeHandle aria-label="Resize terminal" />
        <ResizablePanel id="terminal" defaultSize="190px" minSize="105px" maxSize="60%" groupResizeBehavior="preserve-pixel-size">
          <Suspense fallback={<section className="terminal-pane terminal-loading" aria-label="Terminal pane"><Spinner /><p role="status">Opening terminal…</p></section>}>
            <TerminalPane sessionId={session.id} directory={directory} hide={closeTerminal} routes={terminalRoutes} />
          </Suspense>
        </ResizablePanel>
      </>}
    </ResizableGroup>
  </SessionRouteFrame></OpenedPlans.Provider></OpenPlan.Provider></MessageFiles.Provider>
}
