import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { AgentIcon } from "@/components/AgentIcon"
import { DeviceIcon } from "@/components/DeviceIcon"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import type { DeviceCatalog } from "@/shared/devices"
import { AgentSetupFields } from "./AgentSetupFields"
import { useToast } from "@/components/ui/toast"
import { ApprovalCard } from "./ApprovalCard"
import { ConnectionCard } from "./ConnectionCard"
import { Spinner } from "@/components/ui/spinner"
import { activeRun } from "@/shared/runtime"
import { Badge } from "@/components/ui/badge"
import type { AccountView, Catalog, ProviderKind, RuntimeView } from "@/shared/runtime"
import type { HubClient } from "./client"

export function useRuntimeControls(client?: HubClient) {
  const [removed, setRemoved] = useState<AccountView>()
  const [checking, setChecking] = useState(false)
  const [checkError, setCheckError] = useState("")
  const [devices, setDevices] = useState<DeviceCatalog>({ devices: [], workspaces: [] })
  const [catalog, setCatalog] = useState<Catalog>({ accounts: [], models: [] })
  const [view, setView] = useState<RuntimeView>({ runs: [], approvals: [] })
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [login, setLogin] = useState<{ accountId: string; verificationUrl: string; userCode?: string; needsCode?: boolean; loopback?: boolean }>()
  async function refresh() {
    if (!client) return
    setChecking(true); setCheckError("")
    try {
      const [next] = await Promise.all([client.catalog(), client.refreshHosts()])
      setCatalog(next)
      setDevices(await client.api<DeviceCatalog>("/devices"))
      setLogin(current => next.accounts.some(a => a.id === current?.accountId && a.identity) ? undefined : current)
    } catch (error) {
      setCheckError(error instanceof Error ? error.message : String(error))
      throw error
    } finally { setChecking(false) }
  }
  async function changeAccount(id: string, remove: boolean) {
    if (!client) return
    await client.api(remove ? "/accounts/remove" : "/accounts/restore", { id })
    setRemoved(remove ? catalog.accounts.find(account => account.id === id) : undefined)
    if (remove) client.models = client.models.filter(model => !model.id.startsWith(`${id}/`))
    setLogin(current => current?.accountId === id ? undefined : current)
    setCatalog(current => {
      const accounts = [...current.accounts, ...(current.removedAccounts ?? [])]
      const moved = accounts.find(account => account.id === id)
      return {
        ...current, models: client.models,
        accounts: [...current.accounts.filter(a => a.id !== id), ...(!remove && moved ? [moved] : [])],
        removedAccounts: [...(current.removedAccounts ?? []).filter(a => a.id !== id), ...(remove && moved ? [moved] : [])]
      }
    })
    await refresh()
  }
  async function renameAccount(id: string, name: string) {
    if (!client) throw new Error("Reconnect to the hub before renaming.")
    const result = await client.api<{ name: string }>("/accounts/rename", { id, name })
    client.models = client.models.map(model => model.id.startsWith(`${id}/`) ? { ...model, provider: catalog.accounts.find(a => a.id === id)?.hostName ? `${catalog.accounts.find(a => a.id === id)!.hostName} · ${result.name}` : result.name } : model)
    setCatalog(current => ({ ...current, models: client.models, accounts: current.accounts.map(account => account.id === id ? { ...account, name: result.name } : account) }))
  }
  async function action(fn: () => Promise<unknown>) {
    setBusy(true); setError("")
    try { await fn() } catch (error) { setError(String(error)) } finally { setBusy(false) }
  }
  useEffect(() => {
    if (!client) return
    void action(refresh)
    setView(client.runtime)
    return client.subscribe(() => setView({ ...client.runtime }))
  }, [client])
  const pendingDevices = devices.checks?.filter(check => check.state === "checking").map(check => check.hostId).sort().join(",")
  useEffect(() => {
    if (!client || !pendingDevices) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const next = await client!.api<DeviceCatalog>("/devices")
        if (cancelled) return
        setDevices(next)
        if (pendingDevices!.split(",").some(id => !next.checks?.some(check => check.hostId === id && check.state === "checking"))) { await refresh(); return }
      } catch (error) {
        if (!cancelled) {
          const message = error instanceof Error ? error.message : String(error)
          setCheckError(message)
          setDevices(current => ({ ...current, checks: current.checks?.map(check => check.state === "checking" ? { ...check, state: "failed", error: message } : check) }))
        }
        return
      }
      if (!cancelled) timer = setTimeout(() => void poll(), 1500)
    }
    timer = setTimeout(() => void poll(), 1000)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [client, pendingDevices])
  return { catalog, devices, setDevices, view, error, busy, checking, checkError, login, setLogin, refresh, action, changeAccount, renameAccount, removed, setRemoved }
}

type Controls = ReturnType<typeof useRuntimeControls>

export function RuntimeSettings({ client, controls }: { client: HubClient; controls: Controls }) {
  const [kind, setKind] = useState<ProviderKind>("codex")
  const [key, setKey] = useState("")
  const [loginCode, setLoginCode] = useState("")
  const [name, setName] = useState("")
  const [selected, setSelected] = useState("local")
  const { catalog, devices, view, error, busy, checking, checkError, login, setLogin, refresh, action, changeAccount, renameAccount, removed, setRemoved } = controls
  const hostId = client.hosts.hosts.some(host => host.id === selected) ? selected : "local"
  const local = hostId === "local"
  const device = devices.devices.find(device => device.hostId === hostId)
  const check = devices.checks?.find(check => check.hostId === hostId)
  const deviceChecking = check?.state === "checking"
  const deviceError = check?.error ?? device?.error
  const accounts = catalog.accounts.filter(account => local ? !account.hostId : account.hostId === hostId)
  const connected = accounts.some(account => account.identity && !account.error)
  const detection = local ? catalog.detection : undefined
  const status = checking || deviceChecking ? "Checking" : checkError || deviceError ? "Check failed" : local
    ? !detection ? "Not checked" : detection.error ? "Unavailable" : "Detected"
    : !device ? "Not checked" : device.status === "unavailable" ? "Unavailable" : "Detected"
  return <div className="settings-card min-w-0 divide-y divide-border" aria-busy={checking || deviceChecking}>
    <div className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="min-w-0 flex-1">
        <h3 className="font-medium">Coding agents</h3>
        <p className="mt-1 text-sm text-muted-foreground">Codex, Cursor, and Antigravity connections on this computer and your connected devices. Each account keeps its own login and subscription.</p>
      </div>
      <Button size="sm" type="button" variant="outline" disabled={busy || checking} onClick={() => void action(refresh)}>{checking && <Spinner aria-label="Checking coding agents" className="motion-reduce:animate-none" />}{checking ? "Checking…" : "Detect again"}</Button>
    </div>
    <Tabs value={hostId} onValueChange={setSelected} className="gap-0">
      <div className="overflow-x-auto px-4 pt-4">
        <TabsList aria-label="Agent devices">
          <TabsTrigger value="local"><DeviceIcon kind={catalog.deviceKind} />This computer</TabsTrigger>
          {client.hosts.hosts.map(host => <TabsTrigger key={host.id} value={host.id}>
            <DeviceIcon kind={devices.devices.find(device => device.hostId === host.id)?.kind} />{host.name}
          </TabsTrigger>)}
        </TabsList>
      </div>
      <TabsContent key={hostId} value={hostId} className="flex flex-col gap-3 p-4">
        {!local && <div className="flex flex-wrap items-center justify-between gap-2">
          {deviceChecking ? <span role="status" className="flex items-center gap-2 text-xs text-muted-foreground"><Spinner />Checking agents…</span> : (deviceError || device?.status === "unavailable") && <Button size="xs" variant="outline" disabled={busy || checking} onClick={() => void action(async () => {
            await client.api("/devices/connect", { hostId }, AbortSignal.timeout(120_000)); await refresh()
          })}>{busy && <Spinner />}Retry check</Button>}
        </div>}
        <div className="flex items-center gap-3">
          <strong className="text-sm">Accounts</strong>
          {(checking || deviceChecking || checkError || deviceError || !connected) && <Badge variant={status === "Detected" ? "success" : "neutral"} aria-live="polite">
            {(checking || deviceChecking) && <Spinner />} {status}
          </Badge>}
        </div>
        {detection?.error && <p role="alert" className="wrap-anywhere text-sm text-destructive">{detection.error}</p>}
        {detection && !detection.error && !detection.homeFound && <p className="text-sm text-muted-foreground">No existing Codex account home found. Add an account below to sign in.</p>}
        {!local && !checking && !deviceChecking && !accounts.length && !device?.accounts.length && <p className="text-sm text-muted-foreground">{!device ? "Agents are checked automatically when this device connects." : device.status === "unavailable" ? "This device is unavailable. Reconnect to check its accounts." : "Add an account to use an agent on this device."}</p>}
        {!local && !deviceChecking && deviceError && <p role="alert" className="wrap-anywhere text-sm text-destructive">{deviceError}</p>}
        {accounts.map(account => <ConnectionCard key={account.id} account={account} busy={busy}
          active={view.runs.some(run => run.accountId === account.id && activeRun(run.state))} signingIn={Boolean(login)}
          setup={account.providerKind && account.providerKind !== "codex" ? <AgentSetupFields account={account} client={client}
            disabled={busy || view.runs.some(run => run.accountId === account.id && activeRun(run.state))} refresh={refresh} /> : undefined}
          rename={name => renameAccount(account.id, name)} remove={() => void action(() => changeAccount(account.id, true))}
          signIn={() => void action(async () => {
            const result = await client.api<{ verificationUrl?: string; userCode?: string; needsCode?: boolean; loopback?: boolean }>("/login", { id: account.id })
            setLoginCode("")
            if (result.verificationUrl) setLogin({ ...result, verificationUrl: result.verificationUrl, accountId: account.id })
            else await refresh()
          })} />)}
        {login && accounts.some(account => account.id === login.accountId) && <div className="flex min-w-0 flex-col gap-3 rounded-lg border p-3 text-sm">
          <strong>Finish signing in</strong>
          <p className="text-muted-foreground">{login.loopback && !local ? "Open the sign-in address. Paste the final callback address here if the browser cannot connect." : login.needsCode ? "Open the address and paste the code from the Antigravity page below." : login.userCode ? "Open the address and enter the code shown here." : "Open the address to finish signing in."}</p>
          <Input aria-label="Sign-in address" readOnly value={login.verificationUrl} />
          {login.userCode && <code className="w-fit rounded bg-muted px-3 py-2 text-base tracking-widest">{login.userCode}</code>}
          {(login.needsCode || login.loopback && !local) && <Input aria-label={login.loopback ? "Google callback address" : "Antigravity sign-in code"} type="password" autoComplete="off" value={loginCode} onChange={event => setLoginCode(event.target.value)} />}
          <div className="flex flex-wrap gap-2">
            {(login.needsCode || login.loopback && !local) ? <Button size="sm" type="button" disabled={busy || !loginCode.trim()} onClick={() => void action(async () => {
              await client.api("/login", { id: login.accountId, code: loginCode }); setLoginCode(""); await refresh()
            })}>Submit code</Button> : <Button size="sm" type="button" disabled={busy} onClick={() => void action(refresh)}>Check sign-in</Button>}
            <Button size="sm" type="button" variant="ghost" disabled={busy} onClick={() => setLogin(undefined)}>Dismiss</Button>
          </div>
        </div>}
        {(local || device?.status === "connected") && <details className="text-sm">
          <summary className="cursor-pointer font-medium focus-visible:bg-accent focus-visible:text-foreground">Add a separate account</summary>
          <form className="mt-3 flex flex-col gap-3" onSubmit={event => { event.preventDefault(); void action(async () => { await client.api("/accounts", { name, kind, hostId, key: kind === "cursor" && key ? key : undefined }); setName(""); setKey(""); await refresh() }) }}>
            <Label htmlFor="agent-kind">Coding agent</Label>
            <Select value={kind} disabled={busy} onValueChange={value => { setKind(value as ProviderKind); setKey("") }}>
              <SelectTrigger id="agent-kind" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="codex">Codex</SelectItem>
                <SelectItem value="cursor">Cursor</SelectItem>
                <SelectItem value="antigravity">Antigravity</SelectItem>
              </SelectContent>
            </Select>
            {kind === "cursor" && <Input aria-label="Cursor API key" type="password" autoComplete="off" value={key} onChange={event => setKey(event.target.value)} placeholder="API key (optional with CLI sign-in)" />}
            <Label htmlFor="codex-account-name">Account name</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Input className="min-w-0 flex-1 basis-48" id="codex-account-name" required maxLength={80} value={name} onChange={event => setName(event.target.value)} placeholder="Personal or work" />
              <Button size="sm" disabled={busy || !name.trim()}>Add account</Button>
            </div>
          </form>
        </details>}
        {removed && (local ? !removed.hostId : removed.hostId === hostId) && <div className="flex flex-wrap items-center gap-2 text-sm">
          <span role="status" className="min-w-0 flex-1 wrap-anywhere">{removed.name} removed.</span>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void action(() => changeAccount(removed.id, false))}>Undo</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setRemoved(undefined)}>Dismiss</Button>
        </div>}
        {(checkError || error) && <p role="alert" className="wrap-anywhere text-sm text-destructive">{error || checkError}</p>}

      </TabsContent>
    </Tabs>
    <div className="grid gap-3 p-4 sm:grid-cols-3">
      {([['opencode', 'OpenCode']] as const).map(([agent, name]) => <div key={agent} className="flex min-w-0 items-center gap-2">
        <AgentIcon agent={agent} />
        <div className="min-w-0"><p className="text-sm font-medium">{name}</p><p className="text-xs text-muted-foreground">Not available yet</p></div>
      </div>)}
    </div>
  </div>
}

export function RuntimeRequests({ client, controls, threadId }: { client: HubClient; controls: Controls; threadId: string }) {
  const { view } = controls
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const uncertain = view.runs.filter(r => r.threadId === threadId && r.state === "uncertain")
  const approvals = view.approvals.filter(approval => approval.threadId === threadId)
  const queued = view.queued?.filter(item => item.threadId === threadId) ?? []
  async function updateQueue(id: string, action: "resume" | "discard") {
    setBusy(true)
    try { await client.api("/runs/queue/action", { id, action }) }
    catch (error) { toast(String(error), true) }
    finally { setBusy(false) }
  }
  if (!approvals.length && !uncertain.length && !queued.length && !client.connectionError) return null
  return <aside aria-label="Agent requests" className="mb-3 max-h-[min(42dvh,420px)] min-w-0 overflow-auto overscroll-contain">
    {client.connectionError && <p role="alert" className="wrap-anywhere text-sm text-destructive">{client.connectionError}</p>}
    {queued.map(item => <div key={item.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-2 text-xs">
      <div className="min-w-0 flex-1">
        <p className="truncate" title={item.prompt}>{item.state === "held" ? "Held" : "Queued"} · {item.prompt}</p>
        {item.reason && <p className="wrap-anywhere text-muted-foreground">{item.reason}</p>}
      </div>
      {item.state === "held" && <Button size="xs" variant="outline" disabled={busy} onClick={() => void updateQueue(item.id, "resume")}>Resume</Button>}
      <Button size="xs" variant="ghost" disabled={busy} onClick={() => void updateQueue(item.id, "discard")}>Discard</Button>
    </div>)}
    {uncertain.map(run => <div key={run.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
      <span className="min-w-0 flex-1 wrap-anywhere">{run.participantName ?? "Codex"}: {run.turn.error}</span>
      <Button size="sm" variant="outline" disabled={busy} onClick={async () => {
        setBusy(true)
        try { await client.api("/reconcile", { id: run.id }) } catch (error) { toast(String(error), true) } finally { setBusy(false) }
      }}>Reconcile</Button>
    </div>)}
    <div className="flex flex-col gap-2">{approvals.map(approval => <ApprovalCard key={approval.id} approval={approval} answer={async body => { await client.api("/answer", body) }} />)}</div>
  </aside>
}
