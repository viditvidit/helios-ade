import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import type { AccountView } from "@/shared/runtime"
import { mergeHistory, type DesktopState } from "@/features/Sessions"
import type { HubClient } from "../client"

export function ImportSettings({ client, accounts, state, restore, lock }: {
  client: HubClient; accounts: AccountView[]; state: DesktopState; restore: (state: DesktopState) => void; lock: (busy: boolean) => void
}) {
  const [warnings, setWarnings] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<number>()
  const [checking, setChecking] = useState(false)
  const ids = accounts.map(account => account.id).sort().join(",")
  useEffect(() => {
    if (!ids) { setPreview(undefined); setChecking(false); return }
    const controller = new AbortController()
    setChecking(true)
    void client.api<{ count: number; warnings: string[] }>("/imports/preview", { accountIds: ids.split(",") },
      AbortSignal.any([controller.signal, AbortSignal.timeout(70_000)])).then(({ count, warnings }) => {
      if (!controller.signal.aborted) { setPreview(count); setWarnings(warnings) }
    }).catch(error => { if (!controller.signal.aborted) setWarnings([String(error)]) })
      .finally(() => { if (!controller.signal.aborted) setChecking(false) })
    return () => controller.abort()
  }, [client, ids])
  async function refresh() {
    setBusy(true); lock(true); setWarnings([])
    try {
      const result = await client.refreshHistory(state, accounts.map(account => account.id))
      restore(mergeHistory(state, result.projects)); setPreview(0); setWarnings(result.warnings)
    } catch (error) { setWarnings([String(error)]) }
    finally { setBusy(false); lock(false) }
  }
  return <section className="rounded-lg border bg-(--settings-surface) space-y-3 p-4" aria-busy={busy || checking}>
    <div className="flex justify-between gap-2">
      <h3 className="font-medium">Agent chat history</h3>
      <Button variant="outline" size="sm" disabled={busy || checking || !accounts.length} onClick={() => void refresh()}>{busy && <Spinner />}Import chats</Button>
    </div>
    <p className="text-sm text-muted-foreground">Import chats links readable history to projects you have added. ACP chat history requires session listing and transcript loading from the installed agent.</p>
    {ids && <p role="status" className="text-sm text-muted-foreground">
      {checking ? "Checking available chats…" : preview === undefined ? "Chat availability could not be checked." :
        preview === 1 ? "1 chat available to import." : `${preview} chats available to import.`}
    </p>}
    {!!warnings.length && <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">{warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>}
  </section>
}
