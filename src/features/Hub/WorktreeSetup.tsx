import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import type { SetupView } from "@/shared/runtime"
import type { HubClient } from "./client"

export function SetupRequest({ job, client, compact }: { compact?: boolean; job: SetupView; client: HubClient }) {
  const [error, setError] = useState("")
  const actions = { approval: ["Approve", "Skip"], checking: [], running: ["Stop"], uncertain: ["Reconcile"], failed: ["Retry", "Skip"], dispatch: ["Resume"], done: [] }
  if (job.state === "done") return <p className="text-xs text-muted-foreground">Worktree setup · Exit {job.code ?? "unknown"} · {job.duration} ms</p>
  if (compact && !job.error) return null
  return <aside className="mb-2 rounded-lg border border-border/30 bg-background p-3 text-xs wrap-anywhere">
    <strong>{job.state === "approval" ? "Approve worktree setup" : job.error ? "Needs attention" : "Preparing worktree…"}</strong>
    {!compact && <><div>{client.computerName(job.computerId) ?? job.computerId} · {job.checkout} → {job.directory}</div>
    <pre className="max-h-40 overflow-auto whitespace-pre-wrap">{job.setup}</pre>
    {job.copy.map(path => <div key={path}>Copy {path}</div>)}
    {job.state !== "running" && job.output && <pre className="max-h-40 overflow-auto">{job.output}</pre>}
    {job.duration !== undefined && <div>Exit {job.code ?? "unknown"} · {job.duration} ms</div>}
    </>}<div role="alert">{error || job.error}</div>
    {job.state === "uncertain" && <div>Reconcile only after verifying the terminal has stopped on this computer.</div>}
    {actions[job.state].map(action => <Button key={action} size="xs" variant="outline" onClick={() => {
      setError("")
      void client.api("/worktrees/setup", { action, threadId: job.threadId, attempt: job.attempt }).catch(e => setError(String(e)))
    }}>{action}</Button>)}
  </aside>
}

export function SetupOverride({ client, computerId, checkout }: { client: HubClient; computerId: string; checkout: string }) {
  const [value, setValue] = useState<string>()
  const [message, setMessage] = useState("")
  useEffect(() => {
    void client.api<{ override?: string }>("/worktrees/preferences", { computerId, checkout }).then(row => setValue(row.override ?? ""), e => setMessage(String(e)))
  }, [client, computerId, checkout])
  return <details className="p-3 text-sm">
    <summary>Worktree setup · {client.computerName(computerId) ?? computerId} · {checkout}</summary>
    <label>Override helios.json for this folder. Clear to inherit.
      <textarea className="block w-full rounded border p-2 font-mono" placeholder='{"setup":"","copy":[]}' disabled={value === undefined}
        value={value ?? ""} onChange={e => { setValue(e.target.value); setMessage("") }} />
    </label>
    <Button size="xs" disabled={value === undefined} onClick={() => void client.api("/worktrees/preferences", { computerId, checkout, value })
      .then(() => setMessage("Saved"), e => setMessage(String(e)))}>Save override</Button> {message}
  </details>
}
