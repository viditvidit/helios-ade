import { lazy, Suspense, useState, useRef } from "react"
import type { ReactNode } from "react"
import { useDefaultLayout } from "react-resizable-panels"
import { ResizableGroup, ResizablePanel, ResizeHandle } from "@/components/ui/resizable"
import { Spinner } from "@/components/ui/spinner"
import { AssistantWorkspace } from "@/features/conversation"
import { Workbench, workingTreeChangeCount } from "@/features/workbench"
import type { WorkingTree } from "@/features/workbench"
import type { WorkspaceRunner } from "@/shared/runner"
import { SessionRouteFrame } from "@/components/session-frame"
import type { Session, SessionEdit } from "@/features/sessions"

import { OpenPlan, PlanPane } from "@/features/conversation/plan-view"

const TerminalPane = lazy(() => import("@/features/terminal/terminal-pane"))

type WorkspaceProps = {
  directory: string
  session: Session
  runner?: WorkspaceRunner
  running: boolean
  recent: ReactNode
  sidePane: boolean
  sideChat?: ReactNode
  relatedChats?: ReactNode
  terminal: boolean
  workingTree: WorkingTree
  edit: (update: SessionEdit) => void
  send: (prompt: string) => Promise<void>
  stop: () => void
  closeTerminal: () => void
  showChanges: () => void
}

export function Workspace({ directory, session, runner, running, recent, sidePane, sideChat, relatedChats, terminal, workingTree, edit, send, stop, closeTerminal, showChanges }: WorkspaceProps) {
  const [plan, setPlan] = useState<string>()
  const planTrigger = useRef<HTMLElement | null>(null)
  const openPlan = (markdown: string) => { planTrigger.current = document.activeElement as HTMLElement; setPlan(markdown) }
  const closePlan = () => { setPlan(undefined); requestAnimationFrame(() => { if (planTrigger.current?.isConnected) planTrigger.current.focus({ preventScroll: true }) }) }
  const showSide = sidePane || Boolean(plan)
  const contextLayout = useDefaultLayout({ id: "helios:context", panelIds: showSide ? ["chat", "context"] : ["chat"], onlySaveAfterUserInteractions: true })
  const terminalLayout = useDefaultLayout({ id: "helios:terminal", panelIds: terminal ? ["workspace", "terminal"] : ["workspace"], onlySaveAfterUserInteractions: true })

  return <OpenPlan.Provider value={openPlan}><SessionRouteFrame>
    <ResizableGroup orientation="vertical" defaultLayout={terminalLayout.defaultLayout} onLayoutChanged={terminalLayout.onLayoutChanged}>
      <ResizablePanel id="workspace" minSize={terminal ? "38%" : 0}>
        <ResizableGroup orientation="horizontal" defaultLayout={contextLayout.defaultLayout} onLayoutChanged={contextLayout.onLayoutChanged} className="workspace-page">
          <ResizablePanel id="chat" minSize={showSide ? "38%" : 0}>
            <div className="chat-pane">
              {relatedChats}
              <AssistantWorkspace directory={directory} branch={workingTree.data?.branch ?? undefined} session={session} runner={runner}
                running={running} updatingFiles={workingTree.updatingFiles} changeCount={workingTreeChangeCount(workingTree.data, session.files)}
                recent={recent} edit={edit} send={send} stop={stop} reviewChanges={showChanges} />
            </div>
          </ResizablePanel>
          {showSide && <>
            <ResizeHandle aria-label={plan ? "Resize plan" : sideChat ? "Resize side chat" : "Resize workbench"} />
            <ResizablePanel id="context" defaultSize="494px" minSize="168px" maxSize="60%" groupResizeBehavior="preserve-pixel-size">
              <aside className="side-pane" aria-label={plan ? "Plan sidebar" : sideChat ? "Side chat" : "Workbench"}>
                {plan ? <PlanPane markdown={plan} close={closePlan} /> : sideChat ?? <Workbench directory={directory} session={session} edit={edit} workingTree={workingTree} />}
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
