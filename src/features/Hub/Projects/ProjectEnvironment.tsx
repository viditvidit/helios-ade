import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import type { EnvironmentValue } from "@/shared/hosts"
import type { HubClient } from "../client"

/** Environment values for one project folder on one computer. Saved values are never read back into the app. */
export function ProjectEnvironment({ client, computerId, directory }: { client: HubClient; computerId: string; directory: string }) {
  const [open, setOpen] = useState(false)
  const [values, setValues] = useState<EnvironmentValue[]>()
  const [name, setName] = useState(""), [value, setValue] = useState("")
  const [busy, setBusy] = useState(false), [error, setError] = useState("")
  const computer = client.computerName(computerId) ?? "This computer"
  const id = `environment-${computerId}-${directory}`
  useEffect(() => {
    if (!open) return
    let live = true
    client.api<EnvironmentValue[]>("/project/environment", { hostId: computerId, directory })
      .then(rows => { if (live) { setValues(rows); setError("") } }, error => { if (live) setError(error instanceof Error ? error.message : String(error)) })
    return () => { live = false }
  }, [client, computerId, directory, open])
  async function change(name: string, value: string | null) {
    setBusy(true); setError("")
    try {
      setValues(await client.api<EnvironmentValue[]>("/project/environment", { hostId: computerId, directory, name, value }))
      setName(""); setValue("")
    } catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setBusy(false) }
  }
  const replacing = values?.some(row => row.name === name.trim())
  return <details className="p-3 text-sm" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Environment · {computer} · {directory}</summary>
    <div className="mt-3 flex flex-col gap-3">
      <p className="text-xs text-muted-foreground">Given to new agent sessions, terminals, scripts and worktree setup in this folder on {computer}. Restart open ones to pick up a change. Agents and commands can read and print these values, so prefer limited test keys.</p>
      {values && values.length > 0 && <ul className="flex flex-col divide-y divide-border rounded-md border">{values.map(row => <li key={row.name} className="flex items-center gap-2 px-3 py-1.5">
        <code className="min-w-0 flex-1 truncate text-xs">{row.name}</code>
        <span className="text-xs text-muted-foreground">{row.storage === "file" ? "Private file" : "Credential store"}</span>
        <Button size="xs" variant="ghost" disabled={busy} aria-label={`Replace ${row.name}`} onClick={() => { setName(row.name); document.getElementById(id + "-value")?.focus() }}>Replace</Button>
        <Button size="xs" variant="ghost" disabled={busy} aria-label={`Remove ${row.name}`} onClick={() => void change(row.name, null)}>Remove</Button>
      </li>)}</ul>}
      <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); void change(name.trim(), value) }}>
        <Field className="w-48"><FieldLabel htmlFor={id + "-name"}>Name</FieldLabel><Input id={id + "-name"} value={name} disabled={busy} autoComplete="off" spellCheck={false} placeholder="DEMO_KEY" onChange={event => setName(event.target.value)} /></Field>
        <Field className="min-w-48 flex-1"><FieldLabel htmlFor={id + "-value"}>Value</FieldLabel><Input id={id + "-value"} type="password" value={value} disabled={busy} autoComplete="off" onChange={event => setValue(event.target.value)} /></Field>
        <Button size="sm" variant="outline" disabled={busy || !values || !name.trim() || !value}>{replacing ? "Replace" : "Add"}</Button>
      </form>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  </details>
}
