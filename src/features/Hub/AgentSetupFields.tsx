import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { AccountView } from "@/shared/runtime"
import type { HubClient } from "./client"

type Install = { state: "installing" | "installed" | "failed"; version?: string; error?: string }

export function AgentSetupFields({ account, client, disabled, refresh }: {
  account: AccountView; client: HubClient; disabled: boolean; refresh: () => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [binary, setBinary] = useState(account.binary ?? "")
  const [method, setMethod] = useState(account.authMethod ?? "oauth-personal")
  const [project, setProject] = useState(account.cloudProject ?? "")
  const [location, setLocation] = useState(account.cloudLocation ?? "")
  const [apiKey, setApiKey] = useState("")
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const [install, setInstall] = useState<Install>()
  const antigravity = account.providerKind === "antigravity"
  useEffect(() => {
    if (!antigravity || !open) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    let wasInstalling = false
    async function status() {
      try {
        const { installation } = await client.api<{ installation?: Install }>("/accounts/configure", { id: account.id, settings: { action: "status" } })
        if (cancelled) return
        setInstall(installation)
        if (wasInstalling && installation?.state === "installed") void refresh().catch(() => {})
        wasInstalling = installation?.state === "installing"
      } catch { /* The account card displays refresh errors. */ }
      if (!cancelled && wasInstalling) timer = setTimeout(status, 2500)
    }
    if (install?.state === "installing") wasInstalling = true
    void status()
    return () => { cancelled = true; clearTimeout(timer) }
  }, [account.id, antigravity, client, install?.state, open])
  async function setup(settings: object, installing = false) {
    setBusy(true); setMessage("")
    try {
      const result = await client.api<{ installation?: Install }>("/accounts/configure", { id: account.id, settings })
      if (installing) setInstall(result.installation)
      else { setApiKey(""); setMessage("Saved"); await refresh() }
    } catch (error) { setMessage(String(error)) }
    finally { setBusy(false) }
  }
  const cloud = method === "oauth-business" || method === "agent-platform"
  const key = method === "gemini-api-key" || method === "agent-platform"
  return <details className="mt-3 text-sm" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer">Agent setup</summary>
    <form className="mt-3 flex flex-col gap-2" onSubmit={event => {
      event.preventDefault()
      void setup({ binary, ...(antigravity ? { method, project, location, apiKey: key && apiKey ? apiKey : undefined } : {}) })
    }}>
      <Label htmlFor={`binary-${account.id}`}>Binary path</Label>
      <Input id={`binary-${account.id}`} value={binary} onChange={e => setBinary(e.target.value)} placeholder="Detect automatically" disabled={disabled || busy} />
      {antigravity && <>
        <Label htmlFor={`auth-${account.id}`}>Sign-in method</Label>
        <Select disabled={disabled || busy} value={method} onValueChange={setMethod}>
          <SelectTrigger id={`auth-${account.id}`} className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="oauth-personal">Google account</SelectItem>
            <SelectItem value="oauth-business">Gemini Enterprise</SelectItem>
            <SelectItem value="gemini-api-key">Gemini API key</SelectItem>
            <SelectItem value="agent-platform">Agent Platform or Vertex AI</SelectItem>
          </SelectContent>
        </Select>
        {cloud && <>
          <Input aria-label="GCP project" placeholder="GCP project" value={project} onChange={e => setProject(e.target.value)} disabled={disabled || busy} />
          <Input aria-label="GCP location" placeholder="GCP location" value={location} onChange={e => setLocation(e.target.value)} disabled={disabled || busy} />
        </>}
        {key && <Input aria-label="API key" type="password" autoComplete="off" placeholder={account.keySaved ? "API key saved" : "API key"} value={apiKey} onChange={e => setApiKey(e.target.value)} disabled={disabled || busy} />}
      </>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={disabled || busy}>Save setup</Button>
        {antigravity && <Button type="button" size="sm" variant="outline" disabled={disabled || busy || install?.state === "installing"} onClick={() => void setup({ action: "install" }, true)}>Install or update Antigravity</Button>}
      </div>
      {install && <p role="status" className="text-xs text-muted-foreground">{install.state === "installing" ? "Installing Antigravity…" : install.error ?? `Installed Antigravity ${install.version}`}</p>}
      {message && <p role="status" className="text-xs text-muted-foreground">{message}</p>}
    </form>
  </details>
}
