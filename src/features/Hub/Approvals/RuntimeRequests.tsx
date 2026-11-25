import { useRef, useState } from "react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { QueuedFollowUps } from "@/features/Conversations"
import type { Session } from "@/features/Sessions"
import type { DelegationView } from "@/shared/delegation"
import type { ApprovalAnswer, RuntimeView } from "@/shared/runtime"
import type { HubClient } from "../client"
import { ApprovalCard } from "./ApprovalCard"
import type { useApprovalDrafts } from "./useApprovalDrafts"

export function RuntimeRequests({ client, view, approvalDrafts, thread, hiddenDelegations }: {
  client: HubClient
  view: RuntimeView
  approvalDrafts: ReturnType<typeof useApprovalDrafts>
  thread: Pick<Session, "id" | "title">
  hiddenDelegations: readonly DelegationView[]
}) {
  const [busy, setBusy] = useState(false)
  const [reconcileError, setReconcileError] = useState<{ id: string; text: string }>()
  const focusOnApproval = useRef<string>(undefined)
  const threadId = thread.id
  const uncertain = view.runs.filter(run => run.threadId === threadId && run.state === "uncertain")
  const queued = view.queued?.filter(item => item.threadId === threadId) ?? []
  const delegatedChats = new Map(hiddenDelegations.map(task => [task.child.id, task]))
  const pending = view.approvals.filter(approval => !client.approvalResponse(approval.id))
  const [approval, nextApproval] = [
    ...pending.filter(request => request.threadId === threadId),
    ...pending.filter(request => delegatedChats.has(request.threadId)),
  ]
  const delegation = approval && delegatedChats.get(approval.threadId)
  const originRun = approval && view.runs.find(run => run.id === approval.runId && run.threadId === approval.threadId)
  const computerId = originRun ? originRun.runtimeHostId ?? originRun.hostId ?? "local" : delegation?.computerId
  const computerName = computerId === "local" ? "This computer" : computerId ? client.computerName(computerId) ?? computerId : "Unknown computer"
  const origin = approval && (!approval.questions || delegation) ? {
    computer: computerName,
    thread: (delegation?.child.title ?? thread.title).trim() || approval.threadId,
    delegated: Boolean(delegation),
  } : undefined
  const hasFloatingRequest = Boolean(approval)
  const singleFloatingRequest = hasFloatingRequest && !uncertain.length && !client.connectionError

  async function answer(body: ApprovalAnswer) {
    if (client.approvalResponse(body.id)) return
    focusOnApproval.current = document.activeElement?.matches(":focus-visible") ? nextApproval?.id : undefined
    approvalDrafts.update(body.id, { error: undefined })
    try { await client.answerApproval(body) }
    catch (error) {
      if (client.runtime.approvals.some(request => request.id === body.id)) {
        approvalDrafts.update(body.id, { error: error instanceof Error ? error.message : String(error) })
      }
    }
  }

  return <>
    {(approval || uncertain.length > 0 || client.connectionError) && <aside aria-label="Agent requests"
      data-floating-agent-requests={hasFloatingRequest || undefined} className={cn("mb-3 flex min-h-0 min-w-0 flex-col gap-2",
        !singleFloatingRequest && "overflow-auto overscroll-contain [&>*]:shrink-0",
        !singleFloatingRequest && (hasFloatingRequest ? "-mx-3 -mt-5 -mb-2 max-h-[min(60dvh,30rem)] px-3 py-5" : "max-h-[min(42dvh,420px)]"))}>
      {client.connectionError && <p role="alert" className="wrap-anywhere text-sm text-destructive">{client.connectionError}</p>}
      {uncertain.map(run => <div key={run.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
        <span className="min-w-0 flex-1 wrap-anywhere">{run.participantName ?? "Codex"}: {run.turn.error}</span>
        <Button size="sm" variant="outline" disabled={busy} onClick={async () => {
          setBusy(true)
          setReconcileError(undefined)
          try { await client.api("/reconcile", { id: run.id }) }
          catch (error) { setReconcileError({ id: run.id, text: error instanceof Error ? error.message : String(error) }) }
          finally { setBusy(false) }
        }}>Reconcile</Button>
        {reconcileError?.id === run.id && <p role="alert" className="basis-full wrap-anywhere text-xs text-destructive">{reconcileError.text}</p>}
      </div>)}
      {approval && <div key={approval.id} aria-describedby={origin ? `${approval.id}-origin` : undefined} tabIndex={-1} className="flex min-h-0 flex-col"
        ref={node => {
          if (node && approval.id === focusOnApproval.current) {
            focusOnApproval.current = undefined
            if (document.activeElement === document.body) node.focus({ preventScroll: true })
          }
        }}>
        <ApprovalCard approval={approval} answer={answer} draft={approvalDrafts.drafts.get(approval.id)} origin={origin}
          updateDraft={changes => approvalDrafts.update(approval.id, changes)} />
      </div>}
    </aside>}
    <QueuedFollowUps items={queued} change={input => client.changeQueuedFollowUp(input)} />
  </>
}
