import { participantLabel } from "@/shared/runtime"
import hljs from "highlight.js/lib/core"
import bash from "highlight.js/lib/languages/bash"
import { cn } from "cn"
import { useState } from "react"
import { AgentIcon } from "@/components/AgentIcon"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import type { Approval, ApprovalAnswer } from "@/shared/runtime"

hljs.registerLanguage("bash", bash)

export function CommandPreview({ command }: { command: string }) {
  return <pre tabIndex={0} aria-label="Requested command" className="terminal-command rounded-md p-3 font-mono text-xs whitespace-pre-wrap wrap-anywhere select-text"><code dangerouslySetInnerHTML={{ __html: hljs.highlight(command, { language: "bash" }).value }} /></pre>
}

function requestFields(details: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(details)
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}
  } catch { return {} }
}

export function isCursorPermission(approval: Approval) {
  return approval.providerKind === "cursor" && approval.method === "session/request_permission"
}

export function AcpApprovalCard({ approval, answer }: { approval: Approval; answer: (body: ApprovalAnswer) => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const fields = requestFields(approval.details)
  const cursorPermission = isCursorPermission(approval)
  const toolTitle = cursorPermission && typeof fields.title === "string" ? fields.title.trim() : undefined
  const execution = approval.method === "item/commandExecution/requestApproval" || (cursorPermission && fields.kind === "execute")
  const command = typeof fields.command === "string" ? fields.command : execution ? toolTitle : undefined
  const displayCommand = command && command === toolTitle && command.startsWith("`") && command.endsWith("`") ? command.slice(1, -1) : command
  const reason = typeof fields.reason === "string" ? fields.reason : undefined
  const location = typeof fields.cwd === "string" ? fields.cwd : typeof fields.grantRoot === "string" ? fields.grantRoot : undefined
  const title = approval.method === "cursor/create_plan" ? "Review Cursor’s plan" : execution ? "Run this command?" : approval.method === "item/fileChange/requestApproval" ? "Allow file changes?" : "Allow this action?"
  async function submit(decision: string) {
    if (busy) return
    setBusy(true); setError("")
    try { await answer({ id: approval.id, decision }) }
    catch (error) { setError(error instanceof Error ? error.message : String(error)); setBusy(false) }
  }
  return <section aria-labelledby={`approval-${approval.id}`} aria-busy={busy} className={cn("flex min-w-0 flex-col gap-3 border bg-card p-4 text-sm", cursorPermission ? "cursor-approval-card max-h-[min(60dvh,26rem)] min-h-0 rounded-2xl border-border/30 [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-ring" : "rounded-xl")}>
    <div className="flex shrink-0 flex-wrap items-center gap-2">
      <AgentIcon agent={approval.providerKind ?? "codex"} compact />
      <span className="min-w-0 flex-1 truncate font-medium">{participantLabel(approval.participantName, approval.providerKind)}</span>
      <Badge variant="waiting">Approval needed</Badge>
    </div>
    <div className={cn("flex min-w-0 flex-col gap-3", cursorPermission && "min-h-0 overflow-y-auto overscroll-contain")}>
      <div className="flex min-w-0 flex-col gap-1">
        <h3 id={`approval-${approval.id}`} className="font-medium" role="status">{title}</h3>
        {toolTitle && toolTitle !== command && <p className="whitespace-pre-wrap wrap-anywhere select-text">{toolTitle}</p>}
        {reason && <p className="max-h-24 overflow-auto whitespace-pre-wrap wrap-anywhere text-xs text-muted-foreground">{reason}</p>}
      </div>
      {command && (cursorPermission && displayCommand ? <CommandPreview command={displayCommand} /> : <pre tabIndex={0} aria-label="Requested command" className="max-h-28 overflow-auto rounded-md bg-muted p-3 font-mono text-xs whitespace-pre-wrap wrap-anywhere select-text">{command}</pre>)}
      {location && <p className="wrap-anywhere text-xs text-muted-foreground"><span className="font-medium">{fields.grantRoot ? "Requested write access" : "Working directory"}</span> · <span className="select-text">{location}</span></p>}
      <details open={!command && !reason && !toolTitle ? true : undefined} className="text-xs text-muted-foreground">
        <summary className="w-fit cursor-pointer rounded-sm focus-visible:bg-accent focus-visible:text-foreground">{cursorPermission ? "Technical details" : "Request details"}</summary>
        <div className="mt-2 space-y-2">
          <p className="wrap-anywhere">Session {approval.threadId} · Run {approval.runId}</p>
          <pre tabIndex={0} aria-label="Full request details" className={cn("whitespace-pre-wrap wrap-anywhere select-text", !cursorPermission && "max-h-40 overflow-auto")}>{approval.details}</pre>
        </div>
      </details>
    </div>
    <div className={cn("flex shrink-0 flex-wrap items-center gap-2", !cursorPermission && "border-t pt-3")}>
      {busy && <span role="status" className="flex items-center gap-2 text-xs text-muted-foreground"><Spinner className="motion-reduce:animate-none" />Sending response…</span>}
      <Button type="button" disabled={busy} size="sm" variant="ghost" onClick={() => void submit("cancel")}>Cancel request</Button>
      <div className="ms-auto flex flex-wrap justify-end gap-2">{approval.options ? approval.options.map(option => <Button key={option.id} type="button" disabled={busy} size="sm" variant={cursorPermission ? "secondary" : "outline"} onClick={() => void submit(option.id)}>{option.label}</Button>) : <>
        <Button type="button" disabled={busy} size="sm" variant="outline" onClick={() => void submit("decline")}>Decline</Button>
        <Button type="button" disabled={busy} size="sm" onClick={() => void submit("accept")}>Allow once</Button>
      </>}</div>
    </div>
    {error && <p role="alert" className="wrap-anywhere text-xs text-destructive">{error}</p>}
  </section>
}
