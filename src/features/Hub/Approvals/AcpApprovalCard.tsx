import syntax from "@/shared/highlightCode.module.css"
import { participantLabel } from "@/shared/runtime"
import hljs from "highlight.js/lib/core"
import bash from "highlight.js/lib/languages/bash"
import { cn } from "cn"
import { useState } from "react"
import { AgentIcon } from "@/components/AgentIcon"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { acpPermissionSummary, approvalFields, isAcpPermission } from "@/shared/approvalDetails"
import type { Approval, ApprovalAnswer } from "@/shared/runtime"

hljs.registerLanguage("bash", bash)

export function CommandPreview({ command }: { command: string }) {
  return <pre tabIndex={0} aria-label="Requested command" className={`bg-(--terminal-surface) ${syntax.syntax} max-h-[min(24dvh,9rem)] min-h-0 overflow-auto overscroll-contain rounded-md p-3 font-mono text-xs whitespace-pre-wrap wrap-anywhere select-text`}><code dangerouslySetInnerHTML={{ __html: hljs.highlight(command, { language: "bash" }).value }} /></pre>
}

export function AcpApprovalCard({ approval, answer }: { approval: Approval; answer: (body: ApprovalAnswer) => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const fields = approvalFields(approval.details)
  const permission = isAcpPermission(approval)
  const summary = permission ? acpPermissionSummary(approval, fields) : undefined
  const command = summary ? summary.command : typeof fields.command === "string" ? fields.command : undefined
  const execution = summary?.execution || approval.method === "item/commandExecution/requestApproval"
  const edit = summary?.edit || approval.method === "item/fileChange/requestApproval"
  const reason = typeof fields.reason === "string" ? fields.reason : undefined
  const location = summary?.cwd ?? (typeof fields.cwd === "string" ? fields.cwd : typeof fields.grantRoot === "string" ? fields.grantRoot : undefined)
  const title = approval.method === "cursor/create_plan" ? "Review Cursor’s plan" : execution ? "Run this command?" : edit ? "Allow file changes?" : "Allow this action?"
  const actionDescribed = summary?.action && (approval.providerKind !== "antigravity" || typeof fields.title === "string")
  const expandDetails = !command && (execution || !(reason || actionDescribed || summary?.paths.length))
  async function submit(decision: string) {
    if (busy) return
    setBusy(true); setError("")
    try { await answer({ id: approval.id, decision }) }
    catch (error) { setError(error instanceof Error ? error.message : String(error)); setBusy(false) }
  }
  return <section aria-labelledby={`approval-${approval.id}`} aria-busy={busy} className={cn("flex min-w-0 flex-col gap-3 border bg-card p-4 text-sm", permission ? `shadow-[0_8px_24px_rgb(0_0_0/.15)] max-h-[min(60dvh,26rem)] min-h-0 rounded-2xl border-border/30 [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-ring` : "rounded-xl")}>
    <div className="flex shrink-0 flex-wrap items-center gap-2">
      <AgentIcon agent={approval.providerKind ?? "codex"} compact />
      <span className="min-w-0 flex-1 truncate font-medium">{participantLabel(approval.participantName, approval.providerKind)}</span>
      <Badge variant="waiting">Approval needed</Badge>
    </div>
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
    <div className={cn("flex shrink-0 flex-wrap items-center justify-end gap-2", !permission && "border-t pt-3")}>
      {busy && <span role="status" className="me-auto flex items-center gap-2 text-xs text-muted-foreground"><Spinner className="motion-reduce:animate-none" />Sending response…</span>}
      <Button type="button" disabled={busy} size="sm" variant="ghost" onClick={() => void submit("cancel")}>Cancel request</Button>
      {approval.options ? approval.options.map(option => <Button key={option.id} type="button" disabled={busy} size="sm" variant={permission ? "secondary" : "outline"} onClick={() => void submit(option.id)}>{option.label}</Button>) : <>
        <Button type="button" disabled={busy} size="sm" variant="outline" onClick={() => void submit("decline")}>Decline</Button>
        <Button type="button" disabled={busy} size="sm" onClick={() => void submit("accept")}>Allow once</Button>
      </>}
    </div>
    {error && <p role="alert" className="wrap-anywhere text-xs text-destructive">{error}</p>}
  </section>
}
