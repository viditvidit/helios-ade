import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import type { AccountView } from "@/shared/runtime"
import type { ImportCandidate } from "@/shared/imports"
import type { DesktopState } from "../sessions/workspace-state"
import type { HubClient } from "./client"

export function ImportSettings({ client, accounts, state, restore, lock }: {
  client: HubClient; accounts: AccountView[]; state: DesktopState; restore: (state: DesktopState) => void; lock: (busy: boolean) => void
}) {
  const [accountId, setAccountId] = useState("")
  const [rows, setRows] = useState<ImportCandidate[]>([])
  const [selected, setSelected] = useState<Record<string, string>>({})
  const [warnings, setWarnings] = useState<string[]>([])
  const [pending, setPending] = useState<"discover" | "import">()
  const busy = Boolean(pending)
  const [error, setError] = useState("")
  const [status, setStatus] = useState("")
  const source = accountId || accounts[0]?.id || ""
  async function action(kind: "discover" | "import", fn: () => Promise<void>) {
    setPending(kind); setError(""); setStatus(""); lock(true)
    try { await fn() } catch (error) { setError(`${error instanceof Error ? error.message : String(error)} Refresh the source and try again.`) }
    finally { setPending(undefined); lock(false) }
  }
  return <div className="settings-card min-w-0 p-4">
    <h3 className="font-medium">Import Codex chats</h3>
    <p className="mt-1 text-sm text-muted-foreground">Bring existing chats from this computer into a Helios project. Importing does not start an agent.</p>
    <div className="mt-4 flex flex-col gap-3">
      <Label htmlFor="import-source">Source connection</Label>
      <div className="flex flex-wrap gap-2">
        <select id="import-source" className="min-w-0 flex-1 rounded-lg border bg-card p-2 text-sm focus-visible:ring-2 focus-visible:ring-ring" value={source} disabled={busy} onChange={event => { setAccountId(event.target.value); setRows([]); setSelected({}); setWarnings([]); setStatus("") }}>
          {!accounts.length && <option value="">Connect Codex first</option>}
          {accounts.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
        </select>
        <Button variant="outline" size="sm" disabled={busy || !source} onClick={() => void action("discover", async () => {
          const result = await client.api<{ conversations: ImportCandidate[]; warnings: string[] }>("/imports/discover", { accountId: source })
          setRows(result.conversations); setWarnings(result.warnings); setSelected({}); setStatus(result.conversations.length ? `${result.conversations.length} chats found.` : "No chats found in this account home.")
        })}>{pending === "discover" && <Spinner className="motion-reduce:animate-none" />}{pending === "discover" ? "Finding chats…" : "Find chats"}</Button>
      </div>
      {!!rows.length && <div className="max-h-96 space-y-3 overflow-auto overscroll-contain">
        {rows.map(row => <div key={row.key} className="rounded-lg border p-3 text-sm">
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1 focus-visible:ring-2 focus-visible:ring-ring" checked={row.key in selected} disabled={busy} onChange={event => setSelected(current => { const next = { ...current }; if (event.target.checked) next[row.key] = row.directory || state.directory || ""; else delete next[row.key]; return next })} />
            <span className="min-w-0 flex-1"><strong className="block wrap-anywhere">{row.title}</strong><span className="block wrap-anywhere text-xs text-muted-foreground">{row.directory || "Project unknown"} · {new Date(row.updatedAt).toLocaleString()} · History only</span></span>
          </label>
          {row.key in selected && <div className="mt-3 flex flex-col gap-2">
            <Label htmlFor={`project-${row.key}`}>Import into project directory</Label>
            <Input id={`project-${row.key}`} list="import-projects" value={selected[row.key]} disabled={busy} onChange={event => setSelected(current => ({ ...current, [row.key]: event.target.value }))} />
            <ul className="list-disc pl-4 text-xs text-muted-foreground">{row.gaps.map(gap => <li key={gap}>{gap}</li>)}</ul>
          </div>}
        </div>)}
      </div>}
      <datalist id="import-projects">{state.projects.map(project => <option key={project.directory} value={project.directory} />)}</datalist>
      {!!rows.length && <Button className="self-start" disabled={busy || !Object.keys(selected).length} onClick={() => void action("import", async () => {
        const next = await client.importCodex(state, source, Object.entries(selected).map(([key, directory]) => ({ key, directory })))
        restore(next); setStatus("Chats imported. Open them from the project sidebar."); setSelected({})
      })}>{pending === "import" && <Spinner className="motion-reduce:animate-none" />}{pending === "import" ? "Importing…" : "Import selected chats"}</Button>}
      {!!warnings.length && <details><summary className="cursor-pointer text-sm focus-visible:bg-accent">Source warnings · {warnings.length}</summary><ul className="list-disc pl-4 text-xs">{warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></details>}
      <p role="status" className="text-sm text-muted-foreground">{status}</p>
      {error && <p role="alert" className="wrap-anywhere text-sm text-destructive">{error}</p>}
    </div>
  </div>
}
