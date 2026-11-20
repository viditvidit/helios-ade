import { useState } from "react"
import { Desktop } from "@/app/desktop"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert"
import { loadDesktop } from "../sessions/workspace-state"
import type { DesktopState } from "../sessions/workspace-state"
import type { WorkspaceRunner } from "@/shared/runner"
import { HubClient } from "./client"
import { RuntimeControls } from "./runtime-controls"

export function HubWorkspace({ runner }: { runner?: WorkspaceRunner }) {
  const [connection, setConnection] = useState<{ client: HubClient; state: DesktopState }>()
  const [local, setLocal] = useState(false)
  const [token, setToken] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [, refreshCatalog] = useState(0)
  if (connection) return <div className="flex h-screen flex-col overflow-hidden">
    <RuntimeControls client={connection.client} catalogChanged={() => refreshCatalog(n => n + 1)} />
    <div className="min-h-0 flex-1"><Desktop runner={runner ?? connection.client} initialState={connection.state} persistence={connection.client} /></div>
  </div>
  if (local) return <Desktop runner={runner} />
  return <main className="flex h-screen items-center justify-center p-8">
    <form className="flex w-full max-w-md flex-col gap-4" onSubmit={async event => {
      event.preventDefault(); setBusy(true); setError("")
      try {
        const state = loadDesktop()
        if (!localStorage.getItem("helios.workspace.pre-hub")) localStorage.setItem("helios.workspace.pre-hub", JSON.stringify(state))
        const client = new HubClient(token)
        const restored = await client.connect(state)
        setToken(""); setConnection({ client, state: restored })
      } catch (error) { setError(error instanceof Error ? error.message : String(error)) }
      finally { setBusy(false) }
    }}>
      <h1 className="text-xl font-medium">Connect to your Helios hub</h1>
      <p className="text-sm text-muted-foreground">Connect to the hub on this computer to save projects and conversations. Existing local conversations will be imported; a recovery copy stays on this device.</p>
      <Label htmlFor="hub-token">Hub access token</Label>
      <Input id="hub-token" type="password" autoComplete="off" required minLength={32} value={token} onChange={event => setToken(event.target.value)} />
      {error && <Alert variant="destructive"><AlertTitle>Couldn’t connect</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>}
      <Button type="submit" disabled={busy}>{busy ? "Connecting…" : "Connect"}</Button>
      <Button type="button" variant="ghost" disabled={busy} onClick={() => setLocal(true)}>Continue with device storage</Button>
    </form>
  </main>
}
