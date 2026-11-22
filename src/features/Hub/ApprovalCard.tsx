import { AcpApprovalCard } from "./AcpApprovalCard"
import { useState, type FormEvent } from "react"
import { AgentIcon } from "@/components/AgentIcon"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import type { Approval } from "@/shared/runtime"

type Question = NonNullable<Approval["questions"]>[number]

function QuestionField({ question, id, disabled }: { question: Question; id: string; disabled: boolean }) {
  const [custom, setCustom] = useState(false)
  const options = question.options ?? []
  const input = <Input id={id} name={`custom-${question.id}`} autoComplete="off" type={question.isSecret ? "password" : "text"} required
    disabled={options.length > 0 && !custom}
    className="text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:text-sm" />

  return <fieldset disabled={disabled} className="min-w-0">
    <legend className="mb-2 wrap-anywhere font-medium leading-normal">{question.question}</legend>
    {options.length ? <>
      <div className="grid gap-1.5">
        {options.map((option, index) => <label key={index} className="flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 has-checked:border-primary has-checked:bg-muted hover:bg-muted">
          <input type="radio" name={`choice-${question.id}`} value={index} required onChange={() => setCustom(false)}
            className="mt-0.5 size-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" />
          <span className="min-w-0 wrap-anywhere leading-normal">
            <span className="block font-medium">{option.label}</span>
            {option.description && <span className="block text-muted-foreground">{option.description}</span>}
          </span>
        </label>)}
        <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 has-checked:border-primary has-checked:bg-muted hover:bg-muted">
          <input type="radio" name={`choice-${question.id}`} value="custom" required onChange={() => setCustom(true)}
            className="mt-0.5 size-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" />
          <span className="font-medium leading-normal">Something else</span>
        </label>
      </div>
      <div className={custom ? "mt-2 grid gap-1.5" : "hidden"}>
        <Label htmlFor={id}>Custom answer</Label>
        {input}
      </div>
    </> : <div className="grid gap-1.5">
      <Label htmlFor={id} className="sr-only">{question.question}</Label>
      {input}
    </div>}
  </fieldset>
}

function requestFields(details: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(details)
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}
  } catch { return {} }
}

export function ApprovalCard({ approval, answer }: { approval: Approval; answer: (body: unknown) => Promise<void> }) {
  if (approval.providerKind) return <AcpApprovalCard approval={approval} answer={answer} />
  return <CodexApprovalCard approval={approval} answer={answer} />
}

function CodexApprovalCard({ approval, answer }: { approval: Approval; answer: (body: unknown) => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const fields = requestFields(approval.details)
  const command = typeof fields.command === "string" ? fields.command : undefined
  const reason = typeof fields.reason === "string" ? fields.reason : undefined
  const location = typeof fields.cwd === "string" ? fields.cwd : typeof fields.grantRoot === "string" ? fields.grantRoot : undefined
  const title = approval.questions ? "Input needed" : approval.method === "item/commandExecution/requestApproval" ? "Run this command?" : approval.method === "item/fileChange/requestApproval" ? "Allow file changes?" : "Allow this action?"
  async function submit(decision?: string, answers?: Record<string, { answers: string[] }>) {
    if (busy) return
    setBusy(true); setError("")
    try { await answer({ id: approval.id, decision, answers }) }
    catch (error) { setError(error instanceof Error ? error.message : String(error)); setBusy(false) }
  }
  function submitAnswers(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!approval.questions) return
    const form = new FormData(event.currentTarget)
    const answers = Object.fromEntries(approval.questions.map(question => {
      const choice = form.get(`choice-${question.id}`)
      const value = choice !== null && choice !== "custom"
        ? question.options?.[Number(choice)]?.label
        : form.get(`custom-${question.id}`)
      return [question.id, { answers: [typeof value === "string" ? value : ""] }]
    }))
    void submit(undefined, answers)
  }
  return <form aria-labelledby={`approval-${approval.id}`} aria-busy={busy} className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4 text-sm [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-2 [&_button:focus-visible]:outline-ring" onSubmit={submitAnswers}>
    <div className="flex flex-wrap items-center gap-2">
      <AgentIcon agent="codex" compact />
      <span className="min-w-0 flex-1 wrap-anywhere font-medium">{approval.participantName ?? "Codex"}</span>
      {!approval.questions && <Badge variant="waiting">Approval needed</Badge>}
    </div>
    <div className="flex min-w-0 flex-col gap-1">
      <h3 id={`approval-${approval.id}`} className="font-medium"><span role="status">{title}</span></h3>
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
    {approval.questions && <div className="grid gap-4">
      {approval.questions.map(question => <QuestionField key={question.id} id={`${approval.id}-${question.id}`} question={question} disabled={busy} />)}
    </div>}
    <div className="flex flex-wrap items-center gap-2 border-t pt-3">
      {busy && <span role="status" className="flex items-center gap-2 text-xs text-muted-foreground"><Spinner className="motion-reduce:animate-none" />Sending response…</span>}
      {!approval.questions && <Button type="button" disabled={busy} size="sm" variant="ghost" onClick={() => void submit("cancel")}>Cancel turn</Button>}
      <div className="ms-auto flex gap-2">{approval.questions ? <Button type="submit" disabled={busy} size="sm">{approval.questions.length === 1 ? "Send answer" : "Send answers"}</Button> : <>
        <Button type="button" disabled={busy} size="sm" variant="outline" onClick={() => void submit("decline")}>Decline</Button>
        <Button type="button" disabled={busy} size="sm" onClick={() => void submit("accept")}>Allow once</Button>
      </>}</div>
    </div>
    {error && <p role="alert" className="wrap-anywhere text-xs text-destructive">Couldn’t send the response. {error} Try again if the request is still pending.</p>}
  </form>
}
