import { participantLabel } from "@/shared/runtime"
import { useState } from "react"
import { AgentIcon } from "@/components/AgentIcon"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import type { Approval } from "@/shared/runtime"

function requestFields(details: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(details)
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}
  } catch { return {} }
}

export function AcpApprovalCard({ approval, answer }: { approval: Approval; answer: (body: unknown) => Promise<void> }) {
  const [values, setValues] = useState<Record<string, string[]>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const fields = requestFields(approval.details)
  const command = typeof fields.command === "string" ? fields.command : undefined
  const reason = typeof fields.reason === "string" ? fields.reason : undefined
  const location = typeof fields.cwd === "string" ? fields.cwd : typeof fields.grantRoot === "string" ? fields.grantRoot : undefined
  const title = approval.method === "cursor/create_plan" ? "Review Cursor’s plan" : approval.questions ? "Your input is needed" : approval.method === "item/commandExecution/requestApproval" ? "Run this command?" : approval.method === "item/fileChange/requestApproval" ? "Allow file changes?" : "Allow this action?"
  async function submit(decision?: string) {
    if (busy) return
    setBusy(true); setError("")
    try { await answer({ id: approval.id, decision, answers: approval.questions && !decision ? Object.fromEntries(approval.questions.map(q => [q.id, { answers: values[q.id] ?? [] }])) : undefined }) }
    catch (error) { setError(error instanceof Error ? error.message : String(error)); setBusy(false) }
  }
  return <form aria-labelledby={`approval-${approval.id}`} aria-busy={busy} className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4 text-sm" onSubmit={event => { event.preventDefault(); if (approval.questions) void submit() }}>
    <div className="flex flex-wrap items-center gap-2">
      <AgentIcon agent={approval.providerKind ?? "codex"} compact />
      <span className="min-w-0 flex-1 truncate font-medium">{participantLabel(approval.participantName, approval.providerKind)}</span>
      <Badge variant="waiting">{approval.questions ? "Input needed" : "Approval needed"}</Badge>
    </div>
    <div className="flex min-w-0 flex-col gap-1">
      <h3 id={`approval-${approval.id}`} className="font-medium" role="status">{title}</h3>
      {reason && <p className="max-h-24 overflow-auto whitespace-pre-wrap wrap-anywhere text-xs text-muted-foreground">{reason}</p>}
    </div>
    {command && <pre tabIndex={0} aria-label="Requested command" className="max-h-28 overflow-auto rounded-md bg-muted p-3 font-mono text-xs whitespace-pre-wrap wrap-anywhere select-text">{command}</pre>}
    {location && <p className="wrap-anywhere text-xs text-muted-foreground"><span className="font-medium">{fields.grantRoot ? "Requested write access" : "Working directory"}</span> · <span className="select-text">{location}</span></p>}
    <details open={!command && !reason && !approval.questions ? true : undefined} className="text-xs text-muted-foreground">
      <summary className="w-fit cursor-pointer rounded-sm focus-visible:bg-accent focus-visible:text-foreground">Request details</summary>
      <div className="mt-2 space-y-2">
        <p className="wrap-anywhere">Session {approval.threadId} · Run {approval.runId}</p>
        <pre tabIndex={0} aria-label="Full request details" className="max-h-40 overflow-auto whitespace-pre-wrap wrap-anywhere select-text">{approval.details}</pre>
      </div>
    </details>
    {approval.questions?.map(q => <div key={q.id} className="flex flex-col gap-2" role="group" aria-labelledby={`question-${approval.id}-${q.id}`}>
      <Label id={`question-${approval.id}-${q.id}`} htmlFor={q.options?.some(option => option.id !== undefined) ? undefined : `${approval.id}-${q.id}`}>{q.question}</Label>
      {q.options && <div className="flex flex-wrap gap-2">{q.options.map(option => {
        const key = option.id ?? option.label
        const selected = values[q.id]?.includes(key) ?? false
        return <Button key={key} type="button" size="sm" variant={selected ? "secondary" : "outline"} aria-pressed={selected} disabled={busy}
          className={option.description ? "h-auto min-h-7 min-w-0 flex-col items-start gap-0 rounded-md px-2.5 py-1.5 text-start whitespace-normal wrap-anywhere" : undefined}
          onClick={() => setValues(current => ({ ...current, [q.id]: q.multiple ? selected ? (current[q.id] ?? []).filter(value => value !== key) : [...(current[q.id] ?? []), key] : [key] }))}>
          {option.label}
          {option.description && <small className="text-xs text-muted-foreground">{option.description}</small>}
        </Button>
      })}</div>}
      {!q.options?.some(option => option.id !== undefined) && <Input id={`${approval.id}-${q.id}`} type={q.isSecret ? "password" : "text"} required disabled={busy} value={values[q.id]?.[0] ?? ""} onChange={event => setValues(v => ({ ...v, [q.id]: [event.target.value] }))} />}
    </div>)}
    <div className="flex flex-wrap items-center gap-2 border-t pt-3">
      {busy && <span role="status" className="flex items-center gap-2 text-xs text-muted-foreground"><Spinner className="motion-reduce:animate-none" />Sending response…</span>}
      {(!approval.questions || approval.providerKind) && <Button type="button" disabled={busy} size="sm" variant="ghost" onClick={() => void submit("cancel")}>{approval.providerKind ? "Cancel request" : "Cancel turn"}</Button>}
      <div className="ml-auto flex gap-2">{approval.questions ? <Button disabled={busy || approval.questions.some(q => !values[q.id]?.length)} size="sm">Send answers</Button> : approval.options ? approval.options.map(option => <Button key={option.id} type="button" disabled={busy} size="sm" variant="outline" onClick={() => void submit(option.id)}>{option.label}</Button>) : <>
        <Button type="button" disabled={busy} size="sm" variant="outline" onClick={() => void submit("decline")}>Decline</Button>
        <Button type="button" disabled={busy} size="sm" onClick={() => void submit("accept")}>Allow once</Button>
      </>}</div>
    </div>
    {error && <p role="alert" className="wrap-anywhere text-xs text-destructive">{error}</p>}
  </form>
}
