import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { Approval, Catalog } from "@/shared/runtime"
import type { HubClient } from "./client"

function ApprovalForm({ approval, answer }: { approval: Approval; answer: (body: unknown) => Promise<void> }) {
  const [values, setValues] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function submit(decision?: string) {
    setBusy(true); setError("")
    try { await answer({ id: approval.id, decision, answers: approval.questions ? Object.fromEntries(approval.questions.map(q => [q.id, { answers: [values[q.id] ?? ""] }])) : undefined }) }
    catch (error) { setError(String(error)); setBusy(false) }
  }
  return <form className="flex flex-col gap-2 rounded border p-3" onSubmit={event => { event.preventDefault(); void submit() }}>
    <strong className="text-sm">{approval.questions ? "Codex needs your input" : "Codex requests approval"}</strong>
    <p className="text-xs text-muted-foreground">Session {approval.threadId} · Run {approval.runId}</p>
    <details><summary className="cursor-pointer text-sm">Request details</summary><pre className="max-h-48 overflow-auto whitespace-pre-wrap text-xs">{approval.details}</pre></details>
    {approval.questions?.map(q => <div key={q.id} className="flex flex-col gap-2">
      <Label htmlFor={`${approval.id}-${q.id}`}>{q.question}</Label>
      {q.options?.map(option => <Button key={option.label} type="button" size="sm" variant={values[q.id] === option.label ? "secondary" : "outline"} title={option.description} disabled={busy} onClick={() => setValues(v => ({ ...v, [q.id]: option.label }))}>{option.label}</Button>)}
      <Input id={`${approval.id}-${q.id}`} type={q.isSecret ? "password" : "text"} required disabled={busy} value={values[q.id] ?? ""} onChange={event => setValues(v => ({ ...v, [q.id]: event.target.value }))} />
    </div>)}
    <div className="flex gap-2">{approval.questions ? <Button disabled={busy} size="sm">Send answers</Button> : <>
      <Button type="button" disabled={busy} size="sm" onClick={() => void submit("accept")}>Allow once</Button>
      <Button type="button" disabled={busy} size="sm" variant="outline" onClick={() => void submit("decline")}>Decline</Button>
      <Button type="button" disabled={busy} size="sm" variant="ghost" onClick={() => void submit("cancel")}>Cancel turn</Button>
    </>}</div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </form>
}

export function RuntimeControls({ client, catalogChanged }: { client: HubClient; catalogChanged: () => void }) {
  const [catalog, setCatalog] = useState<Catalog>({ accounts: [], models: [] })
  const [view, setView] = useState(client.runtime)
  const [name, setName] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [login, setLogin] = useState<{ verificationUrl: string; userCode: string }>()
  async function refresh() { const next = await client.catalog(); setCatalog(next); catalogChanged() }
  async function action(fn: () => Promise<unknown>) {
    setBusy(true); setError("")
    try { await fn() } catch (error) { setError(String(error)) } finally { setBusy(false) }
  }
  useEffect(() => { void action(refresh); return client.subscribe(() => setView({ ...client.runtime })) }, [client])
  return <div className="max-h-[45vh] shrink-0 overflow-auto border-b px-4 py-2">
    <details open={!catalog.models.length}>
      <summary className="cursor-pointer text-sm">Codex accounts · {catalog.accounts.length}</summary>
      <div className="flex flex-col gap-3 py-3">
        <form className="flex items-end gap-2" onSubmit={event => { event.preventDefault(); void action(async () => { await client.api("/accounts", { name }); setName(""); await refresh() }) }}>
          <div className="flex flex-col gap-1"><Label htmlFor="codex-account-name">Account name</Label><Input id="codex-account-name" required maxLength={80} value={name} onChange={event => setName(event.target.value)} placeholder="Personal or work" /></div>
          <Button size="sm" disabled={busy}>Add account</Button>
          <Button size="sm" type="button" variant="outline" disabled={busy} onClick={() => void action(refresh)}>Refresh accounts</Button>
        </form>
        {catalog.accounts.map(account => <div key={account.id} className="flex flex-wrap items-center gap-3 text-sm">
          <strong>{account.name}</strong><span>{account.identity ?? account.error}</span>
          <Button size="xs" variant="outline" disabled={busy} onClick={() => void action(async () => {
            const result = await client.api<{ verificationUrl: string; userCode: string }>("/login", { id: account.id })
            setLogin(result)
          })}>Sign in</Button>
          <details><summary className="cursor-pointer text-xs">Account storage</summary><code className="text-xs">{account.home}</code></details>
        </div>)}
        {login && <div className="flex flex-col gap-2 rounded border p-3 text-sm">
          <p>Open this address in your browser and enter the code. Then refresh accounts.</p>
          <Input aria-label="Sign-in address" readOnly value={login.verificationUrl} />
          <code>{login.userCode}</code>
        </div>}
      </div>
    </details>
    {(error || client.connectionError) && <p role="alert" className="text-sm text-destructive">{error || client.connectionError}</p>}
    {view.runs.filter(r => r.state === "uncertain").map(run => <div key={run.id} className="flex items-center gap-3 py-2 text-sm">
      <span>Session {run.threadId}: {run.turn.error}</span>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void action(() => client.api("/reconcile", { id: run.id }))}>Reconcile</Button>
    </div>)}
    <div className="flex flex-col gap-2">{view.approvals.map(approval => <ApprovalForm key={approval.id} approval={approval} answer={async body => { await client.api("/answer", body) }} />)}</div>
  </div>
}
