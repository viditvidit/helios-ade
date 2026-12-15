import { SetupRequest } from "../WorktreeSetup"
import { useRef, useState } from "react"
import { usePublishNotices, type ChatNotice } from "@/shared/ChatNotices"
import type { Session } from "@/features/Sessions"
import type { DelegationView } from "@/shared/delegation"
import { participantDisplayLabel, type ApprovalAnswer, type RuntimeView } from "@/shared/runtime"
import type { HubClient } from "../client"
import { ApprovalCard } from "./ApprovalCard"
import type { useApprovalDrafts } from "./useApprovalDrafts"

export function RuntimeRequests({ client, view, approvalDrafts, thread, hiddenDelegations, inlinePlanId }: {
  client: HubClient
  view: RuntimeView
  approvalDrafts: ReturnType<typeof useApprovalDrafts>
  thread: Pick<Session, "id" | "title">
  hiddenDelegations: readonly DelegationView[]
  inlinePlanId?: string
}) {
  const [busy, setBusy] = useState(false)
  const [reconcileError, setReconcileError] = useState<{ id: string; text: string }>()
  const focusOnApproval = useRef<string>(undefined)
  const threadId = thread.id
  const removed = view.removedTrees?.find(tree => tree.threadId === threadId)
  const uncertain = view.runs.filter(run => run.threadId === threadId && run.state === "uncertain")
  const delegatedChats = new Map(hiddenDelegations.map(task => [task.child.id, task]))
  const pending = view.approvals.filter(approval => !client.approvalResponse(approval.id))
  const [first, nextApproval] = [
    ...pending.filter(request => request.threadId === threadId),
    ...pending.filter(request => delegatedChats.has(request.threadId)),
  ]
  const approval = first?.id === inlinePlanId ? undefined : first
  const delegation = approval && delegatedChats.get(approval.threadId)
  const originRun = approval && view.runs.find(run => run.id === approval.runId && run.threadId === approval.threadId)
  const computerId = originRun ? originRun.runtimeHostId ?? originRun.hostId ?? "local" : delegation?.computerId
  const computerName = computerId === "local" ? "This computer" : computerId ? client.computerName(computerId) ?? computerId : "Unknown computer"
  const origin = approval && (!approval.questions || delegation) ? {
    computer: computerName,
    thread: (delegation?.child.title ?? thread.title).trim() || approval.threadId,
    delegated: Boolean(delegation),
  } : undefined
  // Connection problems and runs that need reconciling are listed from the title bar, not above the composer.
  usePublishNotices(`requests:${threadId}`, [
    ...client.connectionError ? [{ id: "hub-connection", tone: "error", text: client.connectionError } satisfies ChatNotice] : [],
    ...uncertain.flatMap((run): ChatNotice[] => [{
      id: `uncertain:${run.id}`, tone: "error", text: `${participantDisplayLabel(run.participantName, run.turn?.providerKind)}: ${run.turn?.error}`,
      action: { label: "Reconcile", disabled: busy, run: async () => {
        setBusy(true)
        setReconcileError(undefined)
        try { await client.api("/reconcile", { id: run.id }) }
        catch (error) { setReconcileError({ id: run.id, text: error instanceof Error ? error.message : String(error) }) }
        finally { setBusy(false) }
      } },
    }, ...reconcileError?.id === run.id ? [{ id: `reconcile:${run.id}`, tone: "error" as const, text: reconcileError.text }] : []]),
  ])

  function answer(body: ApprovalAnswer) {
    focusOnApproval.current = document.activeElement?.matches(":focus-visible") ? nextApproval?.id : undefined
    void approvalDrafts.answer(client, body)
  }

  return <>
    {removed && <div className="mb-2 rounded-lg border border-border/30 p-3 text-sm">
      <p>This checkout was removed. Recreate {removed.directory} to continue.</p>
      <button className="underline disabled:opacity-50" disabled={busy} onClick={async () => {
        setBusy(true)
        setReconcileError(undefined)
        try { await client.api("/worktrees/change", { ...removed, recreate: true, terminals: [] }) }
        catch (error) { setReconcileError({ id: threadId, text: String(error) }) }
        finally { setBusy(false) }
      }}>Recreate from {removed.branch}</button>
      {reconcileError?.id === threadId && <p role="alert">{reconcileError.text}</p>}
    </div>}
    {view.setups?.filter(job => job.state === "approval" && job.parent === threadId)
      .map(job => <SetupRequest key={job.attempt} client={client} job={job} />)}
    {approval && <aside aria-label="Agent requests" data-floating-agent-requests className="mb-3 flex min-h-0 min-w-0 flex-col gap-2">
      <div key={approval.id} data-approval-id={approval.id} aria-describedby={origin ? `${approval.id}-origin` : undefined} tabIndex={-1} className="flex min-h-0 flex-col"
        ref={node => {
          if (node && approval.id === focusOnApproval.current) {
            focusOnApproval.current = undefined
            if (document.activeElement === document.body) node.focus({ preventScroll: true })
          }
        }}>
        <ApprovalCard approval={approval} answer={answer} draft={approvalDrafts.drafts.get(approval.id)} origin={origin}
          updateDraft={changes => approvalDrafts.update(approval.id, changes)} />
      </div>
    </aside>}
  </>
}
