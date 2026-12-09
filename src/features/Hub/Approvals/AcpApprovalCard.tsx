import syntax from "@/shared/highlightCode.module.css"
import { renderCodeToken } from "@/components/CodeTokens"
import { highlightCode } from "@/shared/highlightCode"
import { participantDisplayLabel } from "@/shared/runtime"
import { cn } from "cn"
import type { ReactNode } from "react"
import { AgentIcon } from "@/components/AgentIcon"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { acpPermissionSummary, approvalFields, isAcpPermission } from "@/shared/approvalDetails"
import type { Approval, ApprovalAnswer } from "@/shared/runtime"

export function CommandPreview({ command }: { command: string }) {
  const tokens = highlightCode(command, "bash")
  return <pre tabIndex={0} aria-label="Requested command" className={`bg-(--terminal-surface) ${syntax.syntax} max-h-[min(24dvh,9rem)] min-h-0 overflow-auto overscroll-contain rounded-md p-3 font-mono text-xs whitespace-pre-wrap wrap-anywhere select-text`}><code>{tokens?.map((token, index) => renderCodeToken(token, index)) ?? command}</code></pre>
}

export function AcpApprovalCard({ approval, answer, error, sourceDetails }: { approval: Approval; answer: (body: ApprovalAnswer) => void; error?: string; sourceDetails: ReactNode }) {
  const fields = approvalFields(approval.details)
  const permission = isAcpPermission(approval)
  const summary = permission ? acpPermissionSummary(approval, fields) : undefined
  const command = summary ? summary.command : typeof fields.command === "string" ? fields.command : undefined
  const execution = summary?.execution || approval.method === "item/commandExecution/requestApproval"
  const edit = summary?.edit || approval.method === "item/fileChange/requestApproval"
  const reason = typeof fields.reason === "string" ? fields.reason : undefined
  const location = summary?.cwd ?? (typeof fields.cwd === "string" ? fields.cwd : typeof fields.grantRoot === "string" ? fields.grantRoot : undefined)
  const title = execution ? "Run this command?" : edit ? "Allow file changes?" : "Allow this action?"
  const actionDescribed = summary?.action && (approval.providerKind !== "antigravity" || typeof fields.title === "string")
  const expandDetails = !command && (execution || !(reason || actionDescribed || summary?.paths.length))
  const submit = (decision: string) => answer({ id: approval.id, decision })
  return <section aria-labelledby={`approval-${approval.id}`} className={cn("flex min-w-0 flex-col gap-3 border border-border/30 bg-card p-4 text-sm", permission ? `shadow-[0_8px_24px_rgb(0_0_0/.15)] max-h-[min(60dvh,26rem)] min-h-0 rounded-2xl [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-ring` : "rounded-xl")}>
    <header className="flex shrink-0 flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <AgentIcon agent={approval.providerKind ?? "codex"} identity={approval.participantName} compact />
        <span className="min-w-0 flex-1 truncate font-medium">{participantDisplayLabel(approval.participantName, approval.providerKind)}</span>
        <Badge variant="waiting">Approval needed</Badge>
      </div>
      {sourceDetails}
    </header>
    <div className={cn("flex min-h-0 min-w-0 flex-col gap-3", permission && !command && "overflow-y-auto overscroll-contain")}>
      <div className="flex min-w-0 flex-col gap-1">
        <h3 id={`approval-${approval.id}`} className="font-medium" role="status">{title}</h3>
        {summary?.action && <p className="whitespace-pre-wrap wrap-anywhere select-text">{summary.action}</p>}
        {reason && <p className="max-h-24 overflow-auto whitespace-pre-wrap wrap-anywhere text-xs text-muted-foreground">{reason}</p>}
      </div>
      {command && <CommandPreview command={command} />}
      {location && <p className="wrap-anywhere text-xs text-muted-foreground"><span className="font-medium">{fields.grantRoot ? "Requested write access" : "Working directory"}</span> · <span className="select-text">{location}</span></p>}
      {!!summary?.paths.length && <ul aria-label="Requested paths" className="space-y-1 text-xs text-muted-foreground">
        {summary.paths.map(path => <li key={path} className="wrap-anywhere select-text">{path}</li>)}
      </ul>}
      <details open={expandDetails || undefined} className="text-xs text-muted-foreground">
        <summary className="w-fit cursor-pointer rounded-sm focus-visible:bg-accent focus-visible:text-foreground">{permission ? "Technical details" : "Request details"}</summary>
        <div className="mt-2 space-y-2">
          <p className="wrap-anywhere">Session {approval.threadId} · Run {approval.runId}</p>
          <pre tabIndex={0} aria-label="Full request details" className="max-h-[min(18dvh,8rem)] overflow-auto overscroll-contain whitespace-pre-wrap wrap-anywhere select-text">{approval.details}</pre>
        </div>
      </details>
    </div>
    <div className={cn("flex min-w-0 shrink-0 flex-wrap items-center justify-end gap-2", !permission && "border-t border-border/30 pt-3")}>
      <Button type="button" size="sm" variant="ghost" onClick={() => submit("cancel")}>Cancel request</Button>
      {approval.options ? approval.options.map(option => <Button key={option.id} type="button" size="sm" variant={permission ? "secondary" : "outline"}
        className="min-w-0 max-w-full" title={option.label} aria-label={option.label}
        onClick={() => submit(option.id)}><span className="truncate">{option.label}</span></Button>) : <>
        <Button type="button" size="sm" variant="outline" onClick={() => submit("decline")}>Decline</Button>
        <Button type="button" size="sm" onClick={() => submit("accept")}>Allow once</Button>
      </>}
    </div>
    {error && <p role="alert" className="wrap-anywhere text-xs text-destructive">{error}</p>}
  </section>
}
