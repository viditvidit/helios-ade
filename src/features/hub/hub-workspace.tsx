import { useState } from "react"
import { Desktop } from "@/app/desktop"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { DesktopState } from "../sessions/workspace-state"
import type { WorkspaceRunner } from "@/shared/runner"
import { ImportSettings } from "./import-settings"
import { HubClient } from "./client"
import { RuntimeRequests, RuntimeSettings, useRuntimeControls } from "./runtime-controls"

export function HubWorkspace({ runner }: { runner?: WorkspaceRunner }) {
  const [client, setClient] = useState<HubClient>()
  const [token, setToken] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const controls = useRuntimeControls(client)

  async function connect(state: DesktopState, restore: (state: DesktopState) => void) {
    setBusy(true); setError("")
    try {
      if (!localStorage.getItem("helios.workspace.pre-hub")) localStorage.setItem("helios.workspace.pre-hub", JSON.stringify(state))
      const next = new HubClient(token)
      const restored = await next.connect(state)
      restore(restored); setClient(next); setToken("")
    } catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setBusy(false) }
  }

  return <Desktop runner={runner ?? client} persistence={client} connecting={busy} downloadArchive={client ? hash => client.downloadArchive(hash) : undefined}
    runtimeRequests={client && <RuntimeRequests client={client} controls={controls} />}
    agentSettings={(state, restore) => <>
      <div className="settings-card min-w-0 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-medium">Helios hub</h3><Badge variant={client ? "success" : "neutral"}>{client ? "Connected" : "Device storage"}</Badge></div>
        <p className="mt-1 text-sm text-muted-foreground">{client ? "Projects and conversations are saved in the hub on this computer." : "Connect to detect coding agents and save conversations in your hub. Your local conversations will be imported, with a recovery copy kept on this device."}</p>
        {!client && <form className="mt-4 flex flex-col gap-3" onSubmit={event => { event.preventDefault(); void connect(state, restore) }}>
          <Label htmlFor="hub-token">Hub access token</Label>
          <div className="flex flex-wrap gap-2">
            <Input className="min-w-0 flex-1 basis-48" id="hub-token" type="password" autoComplete="off" required minLength={32} disabled={busy} value={token} onChange={event => setToken(event.target.value)} />
            <Button type="submit" size="sm" disabled={busy}>{busy ? "Connecting…" : "Connect"}</Button>
          </div>
          <p className="text-xs text-muted-foreground">Start your hub, then enter its access token. You can keep drafting without connecting.</p>
          {error && <p role="alert" className="wrap-anywhere text-sm text-destructive">{error}</p>}
        </form>}
      </div>
      {client && <RuntimeSettings client={client} controls={controls} />}
      {client && <ImportSettings client={client} accounts={controls.catalog.accounts} state={state} restore={restore} lock={setBusy} />}
    </>} />
}
