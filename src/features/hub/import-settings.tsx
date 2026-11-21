import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import type { AccountView } from "@/shared/runtime"
import type { ImportCandidate } from "@/shared/imports"
import type { DesktopState } from "../sessions/workspace-state"
import type { HubClient } from "./client"

export function ImportSettings({ client, accounts, state, restore, lock }: {
  client: HubClient; accounts: AccountView[]; state: DesktopState; restore: (state: DesktopState) => void; lock: (busy: boolean) => void
}) {
  const [warnings, setWarnings] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [status, setStatus] = useState("")
  const importing = useRef(false)
  const latest = useRef({ state, restore, lock })
  latest.current = { state, restore, lock }

  async function sync(sources: AccountView[]) {
    if (importing.current || !sources.length) return
    importing.current = true
    for (const source of sources) client.checkedImportSources.add(source.id)
    setBusy(true); setError(""); setWarnings([]); setStatus("Finding existing Codex chats…"); latest.current.lock(true)
    let workspace = latest.current.state
    let imported = 0
    try {
      for (const source of sources) {
        let found: { conversations: ImportCandidate[]; warnings: string[] }
        try { found = await client.api("/imports/discover", { accountId: source.id }) }
        catch (error) {
          setWarnings(current => [...current, `${source.name}: ${error instanceof Error ? error.message : String(error)} Restore the source and refresh chats to retry.`])
          continue
        }
        setWarnings(current => [...current, ...found.warnings])
        // Reuse bounded imports; each accepted batch updates the same native identities.
        for (let offset = 0; offset < Math.max(1, found.conversations.length); offset += 20) {
          const batch = found.conversations.slice(offset, offset + 20)
          setStatus(`Finding chats from ${source.name}… ${offset} of ${found.conversations.length}`)
          const result = await client.importCodex(workspace, source.id, batch.map(({ key, directory }) => ({ key, directory })), true, offset + 20 >= found.conversations.length)
          workspace = result.state
          imported += batch.length - result.warnings.length
          latest.current.restore(workspace)
          setWarnings(current => [...current, ...result.warnings])
        }
      }
      setStatus(imported ? `${imported} chats available in their projects.` : "No local chats found.")
    } catch (error) {
      setError(`${error instanceof Error ? error.message : String(error)} Reconnect to the hub to retry.`)
      setStatus("")
    } finally { importing.current = false; setBusy(false); latest.current.lock(false) }
  }

  useEffect(() => {
    if (!importing.current) void sync(accounts.filter(account => !client.checkedImportSources.has(account.id)))
  }, [client, accounts, busy])

  return <div className="settings-card min-w-0 p-4" aria-busy={busy}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="font-medium">Codex chats</h3>
      <Button variant="outline" size="sm" disabled={busy || !accounts.length} onClick={() => void sync(accounts)}>Refresh chats</Button>
    </div>
    <p className="mt-1 text-sm text-muted-foreground">Local Codex chats appear automatically in their original projects. Messages are read directly from Codex when you open a chat.</p>
    <p role="status" className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
      {busy && <Spinner className="motion-reduce:animate-none" />}
      {status || (!accounts.length ? "Waiting for a Codex connection." : "Chats appear in the project sidebar.")}
    </p>
    {!!warnings.length && <details className="mt-3"><summary className="cursor-pointer text-sm focus-visible:bg-accent">Unavailable chats · {warnings.length}</summary><ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-muted-foreground">{warnings.map((warning, index) => <li className="wrap-anywhere" key={index}>{warning}</li>)}</ul></details>}
    {error && <p role="alert" className="mt-3 wrap-anywhere text-sm text-destructive">{error}</p>}
  </div>
}
