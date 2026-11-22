import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import type { AccountView } from "@/shared/runtime"
import { mergeHistory, type DesktopState } from "../Sessions/workspaceState"
import type { HubClient } from "./client"

export function ImportSettings({ client, accounts, state, restore, lock }: {
  client: HubClient; accounts: AccountView[]; state: DesktopState; restore: (state: DesktopState) => void; lock: (busy: boolean) => void
}) {
  const [warnings, setWarnings] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  async function refresh() {
    setBusy(true); lock(true); setWarnings([])
    try {
      const result = await client.refreshHistory(state, accounts.map(account => account.id))
      restore(mergeHistory(state, result.projects)); setWarnings(result.warnings)
    } catch (error) { setWarnings([String(error)]) }
    finally { setBusy(false); lock(false) }
  }
  return <section className="settings-card space-y-3 p-4" aria-busy={busy}>
    <div className="flex justify-between gap-2">
      <h3 className="font-medium">Agent chat history</h3>
      <Button variant="outline" size="sm" disabled={busy || !accounts.length} onClick={() => void refresh()}>{busy && <Spinner />}Import chats</Button>
    </div>
    <p className="text-sm text-muted-foreground">Import chats links readable history to projects you have added. ACP chat history requires session listing and transcript loading from the installed agent.</p>
    {!!warnings.length && <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">{warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>}
  </section>
}
