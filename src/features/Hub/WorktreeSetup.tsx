import { useEffect, useState } from "react"
import { projectName } from "@/features/Sessions"
import { usePublishNotices } from "@/shared/ChatNotices"
import { Button } from "@/components/ui/button"
import type { RuntimeView, SetupView } from "@/shared/runtime"
import type { HubClient } from "./client"

function locationLabel(client: HubClient, computerId: string, checkout: string) {
  const computer = computerId === "local" ? "this computer" : client.computerName(computerId) ?? computerId
  return `${projectName(checkout)} on ${computer}`
}

export function WorktreeActivity({ view, client, owns }: { view: RuntimeView; client: HubClient; owns: (id: string) => boolean }) {
  const creating = (id: string, computerId: string, checkout: string) => ({
    id: `creating-${id}`, busy: true, tone: "info" as const,
    text: `Creating a worktree for ${locationLabel(client, computerId, checkout)}…`,
  })
  usePublishNotices("worktree-creation", [
    ...(view.worktrees ?? []).filter(tree => tree.state === "preparing" && owns(tree.threadId))
      .map(tree => creating(tree.threadId, tree.computerId, tree.checkout)),
    ...(view.delegations ?? []).filter(task => task.state === "preparing" && owns(task.parentThreadId))
      .map(task => creating(task.id, task.computerId, task.directory)),
  ])
  return view.setups?.filter(job => (job.state === "checking" || job.state === "running") && owns(job.parent ?? job.threadId))
    .map(job => <SetupProgress key={job.attempt} job={job} client={client} />)
}

function SetupProgress({ job, client }: { job: SetupView; client: HubClient }) {
  const [error, setError] = useState("")
  const [stopping, setStopping] = useState(false)
  const activity = job.state === "checking" ? "Checking worktree setup" : stopping ? "Stopping setup" : "Running worktree setup"
  usePublishNotices(`setup:${job.attempt}`, [{
    id: job.attempt, busy: true, tone: error ? "error" : "info",
    text: error || `${activity} for ${locationLabel(client, job.computerId, job.checkout)} · ${projectName(job.directory)}`,
    action: job.state === "running" ? { label: "Stop", disabled: stopping, run: async () => {
      setError("")
      setStopping(true)
      try { await client.api("/worktrees/setup", { action: "Stop", threadId: job.threadId, attempt: job.attempt }) }
      catch (e) { setError(String(e)); setStopping(false) }
    } } : undefined,
  }])
  return null
}

export function SetupRequest({ job, client, compact }: { compact?: boolean; job: SetupView; client: HubClient }) {
  const [error, setError] = useState("")
  if (job.state === "checking" || job.state === "running") return null
  if (job.state === "done") return <p className="text-xs text-muted-foreground">Worktree setup · Exit {job.code ?? "unknown"} · {job.duration} ms</p>
  if (compact && !job.error) return null
  const actions = { approval: ["Approve", "Skip"], uncertain: ["Reconcile"], failed: ["Retry", "Skip"], dispatch: ["Resume"] }
  return <aside className="mb-2 rounded-lg border border-border/30 bg-background p-3 text-xs wrap-anywhere">
    <strong>{job.state === "approval" ? "Approve worktree setup" : "Needs attention"}</strong>
    {!compact && <><div>{client.computerName(job.computerId) ?? job.computerId} · {job.checkout} → {job.directory}</div>
    <pre className="max-h-40 overflow-auto whitespace-pre-wrap">{job.setup}</pre>
    {job.copy.map(path => <div key={path}>Copy {path}</div>)}
    {job.output && <pre className="max-h-40 overflow-auto">{job.output}</pre>}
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
