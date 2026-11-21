import { lazy, Suspense } from "react"
import type { ReactNode } from "react"
import { useDefaultLayout } from "react-resizable-panels"
import { ResizableGroup, ResizablePanel, ResizeHandle } from "@/components/ui/resizable"
import { Spinner } from "@/components/ui/spinner"
import { AssistantWorkspace } from "@/features/conversation"
import { Workbench, workingTreeChangeCount } from "@/features/workbench"
import type { WorkingTree } from "@/features/workbench"
import type { WorkspaceRunner } from "@/shared/runner"
import { SessionRouteFrame } from "@/components/session-frame"
import { uid } from "@/features/sessions"
import type { Session, SessionEdit } from "@/features/sessions"
import { openWorkbenchTab } from "@/features/sessions/workspace-state"
import { OpenPlan } from "@/features/conversation/plan-view"

const TerminalPane = lazy(() => import("@/features/terminal/terminal-pane"))

type WorkspaceProps = {
  directory: string
  session: Session
  runner?: WorkspaceRunner
  running: boolean
  recent: ReactNode
  sidePane: boolean
  sideChats: Session[]
  renderSideChat: (chat: Session) => ReactNode
  showWorkbench: () => void
  terminal: boolean
  workingTree: WorkingTree
  edit: (update: SessionEdit) => void
  send: (prompt: string) => Promise<void>
  stop: () => void
  closeTerminal: () => void
  showChanges: () => void
}

export function Workspace({ directory, session, runner, running, recent, sidePane, sideChats, renderSideChat, showWorkbench, terminal, workingTree, edit, send, stop, closeTerminal, showChanges }: WorkspaceProps) {
  function openPlan(markdown: string) {
    const id = uid()
    edit(current => openWorkbenchTab(current, { id, kind: "plan", markdown }))
    showWorkbench()
  }
  const contextLayout = useDefaultLayout({ id: "helios:context", panelIds: sidePane ? ["chat", "context"] : ["chat"], onlySaveAfterUserInteractions: true })
  const terminalLayout = useDefaultLayout({ id: "helios:terminal", panelIds: terminal ? ["workspace", "terminal"] : ["workspace"], onlySaveAfterUserInteractions: true })

  return <OpenPlan.Provider value={openPlan}><SessionRouteFrame>
    <ResizableGroup orientation="vertical" defaultLayout={terminalLayout.defaultLayout} onLayoutChanged={terminalLayout.onLayoutChanged}>
      <ResizablePanel id="workspace" minSize={terminal ? "38%" : 0}>
        <ResizableGroup orientation="horizontal" defaultLayout={contextLayout.defaultLayout} onLayoutChanged={contextLayout.onLayoutChanged} className="workspace-page">
          <ResizablePanel id="chat" minSize={sidePane ? "38%" : 0}>
            <div className="chat-pane">
              <AssistantWorkspace directory={directory} branch={workingTree.data?.branch ?? undefined} session={session} runner={runner}
                running={running} updatingFiles={workingTree.updatingFiles} changeCount={workingTreeChangeCount(workingTree.data, session.files)}
                recent={recent} edit={edit} send={send} stop={stop} reviewChanges={showChanges} />
            </div>
          </ResizablePanel>
          {sidePane && <>
            <ResizeHandle aria-label="Resize workbench" />
            <ResizablePanel id="context" defaultSize="494px" minSize="168px" maxSize="60%" groupResizeBehavior="preserve-pixel-size">
              <aside className="side-pane" aria-label="Workbench">
                <Workbench directory={directory} session={session} edit={edit} workingTree={workingTree} sideChats={sideChats} renderSideChat={renderSideChat} />
              </aside>
            </ResizablePanel>
          </>}
        </ResizableGroup>
      </ResizablePanel>
      {terminal && <>
        <ResizeHandle aria-label="Resize terminal" />
        <ResizablePanel id="terminal" defaultSize="190px" minSize="105px" maxSize="60%" groupResizeBehavior="preserve-pixel-size">
          <Suspense fallback={<section className="terminal-pane terminal-loading" aria-label="Terminal pane"><Spinner /><p role="status">Opening terminal…</p></section>}>
            <TerminalPane sessionId={session.id} directory={directory} hide={closeTerminal} />
          </Suspense>
        </ResizablePanel>
      </>}
    </ResizableGroup>
  </SessionRouteFrame></OpenPlan.Provider>
}
