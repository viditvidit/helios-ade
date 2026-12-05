import { AcpApprovalCard, CommandPreview } from "./AcpApprovalCard"
import { QuestionCard } from "./QuestionCard"
import { cn } from "cn"
import { useContext, type ReactNode } from "react"
import { OpenPlan, OpenedPlans, PlanDecisionButtons, planTitle } from "@/features/Conversations"
import { AgentIcon } from "@/components/AgentIcon"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { approvalFields } from "@/shared/approvalDetails"
import { codexPermissionRequest, cursorPlanRequest, participantDisplayLabel, type Approval, type ApprovalAnswer } from "@/shared/runtime"
import type { ApprovalDraft } from "./useApprovalDrafts"

export function ApprovalCard({ approval, answer, draft, origin, updateDraft }: {
  approval: Approval
  answer: (body: ApprovalAnswer) => void
  draft?: ApprovalDraft
  origin?: { computer: string; thread: string; delegated: boolean }
  updateDraft: (changes: Partial<ApprovalDraft>) => void
}) {
  const sourceDetails = origin && <dl id={`${approval.id}-origin`} className="flex min-w-0 flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
    <div className="flex min-w-0 gap-1.5"><dt className="shrink-0 font-medium">Computer</dt><dd className="min-w-0 truncate" title={origin.computer}>{origin.computer}</dd></div>
    <div className="flex min-w-0 gap-1.5"><dt className="shrink-0 font-medium">{origin.delegated ? "Delegated thread" : "Thread"}</dt><dd className="min-w-0 truncate" title={origin.thread}>{origin.thread}</dd></div>
  </dl>
  if (approval.questions) return <QuestionCard approval={approval} questions={approval.questions} answer={answer} draft={draft} sourceDetails={sourceDetails} updateDraft={updateDraft} />
  if (approval.method === cursorPlanRequest) return <PlanApprovalActions approval={approval} answer={answer} error={draft?.error} sourceDetails={sourceDetails} />
  if (approval.providerKind && approval.providerKind !== "codex" && approval.method !== "helios/projectCommand") return <AcpApprovalCard approval={approval} answer={answer} error={draft?.error} sourceDetails={sourceDetails} />
  return <CodexApprovalCard approval={approval} answer={answer} error={draft?.error} sourceDetails={sourceDetails} />
}

export function PlanApprovalActions({ approval, answer, error, sourceDetails }: {
  approval: Approval; answer: (body: ApprovalAnswer) => void; error?: string; sourceDetails?: ReactNode
}) {
  const open = useContext(OpenPlan)
  const planOpen = useContext(OpenedPlans).has(approval.details.trim())
  const respond = (decision: string) => answer({ id: approval.id, decision })
  return <div className="flex min-w-0 flex-col gap-2">
    {sourceDetails && <>
      {sourceDetails}
      <Button type="button" variant="ghost" size="xs" className="max-w-full self-start" disabled={!open}
        onClick={() => open?.(approval.details.trim())}><span className="truncate">{planOpen ? "Currently open" : "Open plan"} · {planTitle(approval.details)}</span></Button>
    </>}
    <PlanDecisionButtons approve={() => respond("accept")} decline={() => respond("decline")} cancel={() => respond("cancel")} />
    {error && <p role="alert" className="wrap-anywhere text-xs text-destructive">{error}</p>}
  </div>
}

function CodexApprovalCard({ approval, answer, error, sourceDetails }: { approval: Approval; answer: (body: ApprovalAnswer) => void; error?: string; sourceDetails: ReactNode }) {
  const fields = approvalFields(approval.details)
  const command = typeof fields.command === "string" ? fields.command : undefined
  const reason = typeof fields.reason === "string" ? fields.reason : undefined
  const location = typeof fields.cwd === "string" ? fields.cwd : typeof fields.grantRoot === "string" ? fields.grantRoot : undefined
  const computer = typeof fields.computer === "string" ? fields.computer : undefined
  // Hub app actions share this card with project commands.
  const app = approval.method === "helios/projectCommand" && typeof fields.app === "string" ? fields.app : undefined
  const delegation = approval.method === "helios/projectCommand" && fields.delegation === true
  const scoped = approval.method === codexPermissionRequest
  const access = scoped ? fields.permissions : fields.additionalPermissions
  const title = scoped ? "Grant access for this turn?" : delegation ? "Delegate this task?" : app ? `Allow this ${app} action?` : computer ? `Run this command on ${computer}?` : approval.method === "item/commandExecution/requestApproval" ? "Run this command?" : approval.method === "item/fileChange/requestApproval" ? "Allow file changes?" : "Allow this action?"
  return <section aria-labelledby={`approval-${approval.id}`} className="shadow-[0_8px_24px_rgb(0_0_0/.15)] flex max-h-[min(60dvh,26rem)] min-h-0 min-w-0 flex-col gap-3 rounded-2xl border border-border/30 bg-card p-4 text-sm [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-2 [&_button:focus-visible]:outline-ring">
    <header className="flex shrink-0 flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <AgentIcon agent={approval.providerKind ?? "codex"} compact />
        <span className="min-w-0 flex-1 wrap-anywhere font-medium">{participantDisplayLabel(approval.participantName)}</span>
        <Badge variant="waiting">Approval needed</Badge>
      </div>
      {sourceDetails}
    </header>
    <div className={cn("flex min-h-0 min-w-0 flex-col gap-3", !command && "overflow-y-auto overscroll-contain")}>
    <div className="flex min-w-0 flex-col gap-1">
      <h3 id={`approval-${approval.id}`} className="font-medium"><span role="status">{title}</span></h3>
      {reason && <p className="max-h-24 overflow-auto whitespace-pre-wrap wrap-anywhere text-xs text-muted-foreground">{reason}</p>}
    </div>
    {command && <CommandPreview command={command} />}
    {(app || delegation) && <div className="space-y-1">
      <p className="text-xs font-medium">{delegation ? "Task" : "Arguments"}</p>
      <pre tabIndex={0} aria-label={delegation ? "Delegated task" : "Action arguments"} className="max-h-40 overflow-auto overscroll-contain rounded-md bg-muted p-3 text-xs whitespace-pre-wrap wrap-anywhere select-text">{JSON.stringify(fields.arguments ?? {}, null, 2)}</pre>
    </div>}
    {!!access && <div className="space-y-1">
      <p className="text-xs font-medium">Requested access</p>
      <pre tabIndex={0} aria-label="Requested access" className="rounded-md bg-muted p-3 text-xs whitespace-pre-wrap wrap-anywhere select-text">{JSON.stringify(access, (_key, value) => value ?? undefined, 2)}</pre>
    </div>}
    {location && <p className="wrap-anywhere text-xs text-muted-foreground"><span className="font-medium">{fields.grantRoot ? "Requested write access" : "Working directory"}</span> · <span className="select-text">{location}</span></p>}
    <details open={!command && !reason ? true : undefined} className="text-xs text-muted-foreground">
      <summary className="w-fit cursor-pointer rounded-sm focus-visible:bg-accent focus-visible:text-foreground">Request details</summary>
      <div className="mt-2 space-y-2">
        <p className="wrap-anywhere">Session {approval.threadId} · Run {approval.runId}</p>
        <pre tabIndex={0} aria-label="Full request details" className="max-h-[min(18dvh,8rem)] overflow-auto overscroll-contain whitespace-pre-wrap wrap-anywhere select-text">{approval.details}</pre>
      </div>
    </details>
    </div>
    <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
      {(approval.options ?? [{ id: "cancel", label: "Cancel turn" }, { id: "decline", label: "Decline" },
        { id: "accept", label: scoped ? "Allow for this turn" : "Allow once" }]).map(choice => {
        const commandPrefix = choice.label.startsWith("Always allow prefix ")
        return <Button key={choice.id} type="button" size="sm" variant={choice.id === "cancel" ? "ghost" : "secondary"}
          className="h-auto min-h-8 max-w-full whitespace-normal break-all" aria-description={commandPrefix ? choice.label : undefined}
          onClick={() => answer({ id: approval.id, decision: choice.id })}>{commandPrefix ? "Always allow" : choice.label}</Button>
      })}
    </div>
    {error && <p role="alert" className="wrap-anywhere text-xs text-destructive">Couldn’t send the response. {error} Try again if the request is still pending.</p>}
  </section>
}
