import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import type { Approval, Catalog, RuntimeView } from "@/shared/runtime"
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

export function useRuntimeControls(client?: HubClient) {
  const [catalog, setCatalog] = useState<Catalog>({ accounts: [], models: [] })
  const [view, setView] = useState<RuntimeView>({ runs: [], approvals: [] })
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [login, setLogin] = useState<{ accountId: string; verificationUrl: string; userCode: string }>()
  async function refresh() {
    if (!client) return
    const next = await client.catalog()
    setCatalog(next)
    setLogin(current => next.accounts.some(a => a.id === current?.accountId && a.identity) ? undefined : current)
  }
  async function action(fn: () => Promise<unknown>) {
    setBusy(true); setError("")
    try { await fn() } catch (error) { setError(String(error)) } finally { setBusy(false) }
  }
  useEffect(() => {
    if (!client) return
    void action(refresh)
    setView(client.runtime)
    return client.subscribe(() => setView({ ...client.runtime }))
  }, [client])
  return { catalog, view, error, busy, login, setLogin, refresh, action }
}

type Controls = ReturnType<typeof useRuntimeControls>

export function RuntimeSettings({ client, controls }: { client: HubClient; controls: Controls }) {
  const [name, setName] = useState("")
  const { catalog, error, busy, login, setLogin, refresh, action } = controls
  return <div className="settings-card min-w-0 divide-y divide-border">
    <div className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="min-w-0 flex-1">
        <h3 className="font-medium">Coding agents</h3>
        <p className="mt-1 text-sm text-muted-foreground">Helios detects Codex and its existing login on the hub computer.</p>
      </div>
      <Button size="sm" type="button" variant="outline" disabled={busy} onClick={() => void action(refresh)}>{busy ? "Checking…" : "Detect again"}</Button>
    </div>
    <div className="flex flex-col gap-3 p-4">
      <div className="flex items-center gap-2"><strong className="text-sm">Codex</strong>
        <Badge variant={catalog.detection && !catalog.detection.error ? "success" : "neutral"}>{!catalog.detection ? "Checking" : catalog.detection.error ? "Unavailable" : "Detected"}</Badge>
      </div>
      {catalog.detection?.error && <p role="alert" className="wrap-anywhere text-sm text-destructive">{catalog.detection.error}</p>}
      {catalog.detection && !catalog.detection.error && !catalog.detection.homeFound && <p className="text-sm text-muted-foreground">No existing Codex account home found. Add an account below to sign in.</p>}
      {catalog.accounts.map(account => <div key={account.id} className="min-w-0 rounded-lg border p-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2"><strong className="text-sm">{account.name}</strong><Badge variant={account.identity ? "success" : "neutral"}>{account.identity ? "Connected" : "Needs attention"}</Badge></div>
            <p className="mt-1 wrap-anywhere text-sm text-muted-foreground">{account.identity ?? account.error}</p>
            <p className="mt-1 text-xs text-muted-foreground">{account.source === "detected" ? "Uses your existing Codex login. Credentials stay in Codex." : "Separate account managed by Helios."}</p>
          </div>
          {!account.identity && <Button size="sm" variant="outline" disabled={busy || Boolean(login)} onClick={() => void action(async () => {
            const result = await client.api<{ verificationUrl: string; userCode: string }>("/login", { id: account.id })
            setLogin({ ...result, accountId: account.id })
          })}>Sign in</Button>}
        </div>
        <details className="mt-3 text-xs text-muted-foreground"><summary className="cursor-pointer">Account location</summary><code className="mt-2 block wrap-anywhere">{account.home}</code></details>
      </div>)}
      {login && <div className="flex min-w-0 flex-col gap-3 rounded-lg border p-3 text-sm">
        <strong>Finish signing in</strong>
        <p className="text-muted-foreground">Open this address in your browser and enter the code.</p>
        <Input aria-label="Sign-in address" readOnly value={login.verificationUrl} />
        <code className="w-fit rounded bg-muted px-3 py-2 text-base tracking-widest">{login.userCode}</code>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" type="button" disabled={busy} onClick={() => void action(refresh)}>Check sign-in</Button>
          <Button size="sm" type="button" variant="ghost" disabled={busy} onClick={() => setLogin(undefined)}>Dismiss</Button>
        </div>
      </div>}
      <details className="text-sm">
        <summary className="cursor-pointer font-medium">Add a separate account</summary>
        <form className="mt-3 flex flex-col gap-3" onSubmit={event => { event.preventDefault(); void action(async () => { await client.api("/accounts", { name }); setName(""); await refresh() }) }}>
          <p className="text-muted-foreground">Use this for another personal or work account.</p>
          <Label htmlFor="codex-account-name">Account name</Label>
          <div className="flex flex-wrap gap-2">
            <Input className="min-w-0 flex-1 basis-48" id="codex-account-name" required maxLength={80} value={name} onChange={event => setName(event.target.value)} placeholder="Personal or work" />
            <Button size="sm" disabled={busy}>Add account</Button>
          </div>
        </form>
      </details>
      {error && <p role="alert" className="wrap-anywhere text-sm text-destructive">{error}</p>}
      <p className="text-xs text-muted-foreground">Codex is supported now. Cursor and Antigravity support is planned.</p>
    </div>
  </div>
}

export function RuntimeRequests({ client, controls }: { client: HubClient; controls: Controls }) {
  const { view } = controls
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const uncertain = view.runs.filter(r => r.state === "uncertain")
  if (!view.approvals.length && !uncertain.length && !client.connectionError && !error) return null
  return <aside aria-label="Agent requests" className="max-h-[40vh] shrink-0 overflow-auto border-b p-4">
    {(error || client.connectionError) && <p role="alert" className="wrap-anywhere text-sm text-destructive">{error || client.connectionError}</p>}
    {uncertain.map(run => <div key={run.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
      <span className="min-w-0 flex-1 wrap-anywhere">Session {run.threadId}: {run.turn.error}</span>
      <Button size="sm" variant="outline" disabled={busy} onClick={async () => {
        setBusy(true); setError("")
        try { await client.api("/reconcile", { id: run.id }) } catch (error) { setError(String(error)) } finally { setBusy(false) }
      }}>Reconcile</Button>
    </div>)}
    <div className="flex flex-col gap-2">{view.approvals.map(approval => <ApprovalForm key={approval.id} approval={approval} answer={async body => { await client.api("/answer", body) }} />)}</div>
  </aside>
}
