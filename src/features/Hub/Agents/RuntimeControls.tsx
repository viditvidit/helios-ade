import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { OpenUpdates } from "@/features/Settings"
import { useEffect, useEffectEvent, useRef, useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { AgentIcon } from "@/components/AgentIcon"
import { DeviceIcon } from "@/components/DeviceIcon"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import type { DeviceCatalog } from "@/shared/devices"
import { AgentSetupFields } from "./AgentSetupFields"
import { ApprovalCard } from "../Approvals/ApprovalCard"
import { QueuedFollowUps } from "@/features/Conversations"
import { ConnectionCard } from "./ConnectionCard"
import { Spinner } from "@/components/ui/spinner"
import { activeRun } from "@/shared/runtime"
import { Badge } from "@/components/ui/badge"
import { cn } from "cn"
import type { AccountView, AgentLogin, ApprovalAnswer, Catalog, LoginStatus, ProviderKind, RuntimeView } from "@/shared/runtime"
import type { ApprovalActivity } from "../Approvals/pendingApprovals"
import type { HubClient } from "../client"

export function useRuntimeControls(client?: HubClient) {
  const [removed, setRemoved] = useState<AccountView>()
  const [checking, setChecking] = useState(false)
  const [checkError, setCheckError] = useState("")
  const [devices, setDevices] = useState<DeviceCatalog>({ devices: [], workspaces: [] })
  const [catalog, setCatalog] = useState<Catalog>({ accounts: [], models: [] })
  const [view, setView] = useState<RuntimeView>({ runs: [], approvals: [] })
  const [actionError, setActionError] = useState<{ hostId?: string; message: string }>()
  const [busy, setBusy] = useState(false)
  const [login, setLogin] = useState<AgentLogin & { accountId: string; accountName: string; hostId: string; hostName: string; verificationUrl: string }>()
  async function refresh() {
    if (!client) return
    setChecking(true); setCheckError("")
    try {
      const [next] = await Promise.all([client.catalog(), client.refreshHosts()])
      setCatalog(next)
      setDevices(await client.api<DeviceCatalog>("/devices"))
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
  async function action(fn: () => Promise<unknown>, hostId?: string) {
    setBusy(true); setActionError(undefined)
    try { await fn() } catch (error) { setActionError({ hostId, message: error instanceof Error ? error.message : String(error) }) } finally { setBusy(false) }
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
  const pendingApprovals = new Map<string, ApprovalActivity>()
  for (const approval of view.approvals) {
    const response = client?.approvalResponse(approval.id)
    const current = pendingApprovals.get(approval.threadId)
    if (response === "sent" || (current && (!current.sending || response === "sending"))) continue
    pendingApprovals.set(approval.threadId, { approval, sending: response === "sending" })
  }
  return { catalog, devices, setDevices, view, pendingApprovals, actionError, busy, checking, checkError, login, setLogin, refresh, action, changeAccount, renameAccount, removed, setRemoved }
}

export type Controls = ReturnType<typeof useRuntimeControls>

export function RuntimeSettings({ client, controls }: { client: HubClient; controls: Controls }) {
  const [kind, setKind] = useState<ProviderKind>("codex")
  const [key, setKey] = useState("")
  const [home, setHome] = useState("")
  const [loginCode, setLoginCode] = useState("")
  const [loginError, setLoginError] = useState("")
  const [loginEnded, setLoginEnded] = useState(false)
  const checkingLogin = useRef(false)
  const [name, setName] = useState("")
  const [selected, setSelected] = useState("local")
  const { catalog, devices, view, actionError, busy, checking, checkError, login, setLogin, refresh, action: runAction, changeAccount, renameAccount, removed, setRemoved } = controls
  const hostId = client.hosts.hosts.some(host => host.id === selected) ? selected : "local"
  const local = hostId === "local"
  const action = (fn: () => Promise<unknown>) => runAction(fn, hostId)
  const error = actionError && (!actionError.hostId || actionError.hostId === hostId) ? actionError.message : undefined
  const device = devices.devices.find(device => device.hostId === hostId)
  const check = devices.checks?.find(check => check.hostId === hostId)
  const deviceChecking = check?.state === "checking"
  const deviceError = check?.error ?? device?.error
  const accounts = catalog.accounts.filter(account => local ? !account.hostId : account.hostId === hostId)
  const connected = accounts.some(account => account.identity && !account.error)
  const detection = local ? catalog.detection : device?.detection
  const activeLogin = login?.hostId === hostId ? login : undefined

  async function openLogin(url: string) {
    try { await invoke("open_external_url", { url }); setLoginError("") }
    catch { setLoginError("Couldn’t open the browser. Copy the sign-in link into your browser.") }
  }
  async function beginLogin(accountId: string, accountName: string, mode?: "deviceCode") {
    setLoginError(""); setLoginEnded(false); setLoginCode("")
    const result = await client.api<AgentLogin>("/login", { id: accountId, mode })
    if (!result.verificationUrl) { await refresh(); return }
    setLogin({ ...result, accountId, accountName, hostId, hostName: local ? "This computer" : (client.computerName(hostId) ?? hostId), verificationUrl: result.verificationUrl })
    await openLogin(result.verificationUrl)
  }
  async function checkLogin(id: string, signal?: AbortSignal) {
    if (checkingLogin.current) return
    checkingLogin.current = true
    try {
      const status = await client.api<LoginStatus>("/login/status", { id }, signal ? AbortSignal.any([signal, AbortSignal.timeout(60_000)]) : undefined)
      if (signal?.aborted) return
      if (status.state === "connected") {
        await refresh()
        setLogin(current => current?.accountId === id ? undefined : current)
      }
      if (status.state === "ended") {
        setLoginEnded(true)
        setLoginError("Sign-in ended before the account connected. Start sign-in again.")
      }
    } catch (error) { if (!signal?.aborted) setLoginError(String(error)) }
    finally { checkingLogin.current = false }
  }
  const pollLogin = useEffectEvent(checkLogin)
  useEffect(() => {
    if (!activeLogin || loginEnded) return
    const controller = new AbortController()
    const deadline = Date.now() + 10 * 60_000
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      if (Date.now() >= deadline) {
        setLoginEnded(true); setLoginError("Sign-in expired. Start sign-in again.")
        return
      }
      await pollLogin(activeLogin!.accountId, controller.signal)
      if (!controller.signal.aborted) timer = setTimeout(() => void poll(), 5000)
    }
    timer = setTimeout(() => void poll(), 5000)
    return () => { controller.abort(); clearTimeout(timer) }
  }, [activeLogin, loginEnded])
  async function cancelLogin() {
    if (!login) return
    setLogin(undefined); setLoginCode(""); setLoginError("")
    await client.api("/login/cancel", { id: login.accountId })
  }
  const status = checking || deviceChecking ? "Checking" : checkError || deviceError ? "Check failed" : local
    ? !detection ? "Not checked" : detection.error ? "Unavailable" : "Detected"
    : !device ? "Not checked" : device.status === "unavailable" ? "Unavailable" : "Detected"
  return <div className="min-w-0 space-y-4" aria-busy={checking || deviceChecking}>
    <Tabs value={hostId} onValueChange={setSelected} className="gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 overflow-x-auto">
          <TabsList aria-label="Agent devices">
            <TabsTrigger value="local"><DeviceIcon kind={catalog.deviceKind} />This computer</TabsTrigger>
            {client.hosts.hosts.map(host => <TabsTrigger key={host.id} value={host.id}>
              <DeviceIcon kind={devices.devices.find(device => device.hostId === host.id)?.kind} />{host.name}
            </TabsTrigger>)}
          </TabsList>
        </div>
      </div>
      <TabsContent key={hostId} value={hostId} className="flex flex-col gap-4">
        <section className="rounded-lg border bg-(--settings-surface) divide-y divide-border [&>p]:p-3">
          <div className="flex items-center gap-3 p-3">
            <strong className="text-sm">Accounts</strong>
            {(checking || deviceChecking || checkError || deviceError || !connected) && <Badge variant={status === "Check failed" || detection?.error ? "error" : "neutral"} aria-live="polite">
              {(checking || deviceChecking) && <Spinner />} {status}
            </Badge>}
          </div>
          {!local && (device?.runtimeUpdate === "available" || device?.runtimeUpdate === "newer" || detection?.codexUpdate) && <div className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
            <span>{device?.runtimeUpdate === "newer" ? "A newer local Helios build is needed." : "An update is available on this computer."}</span><OpenUpdates />
          </div>}
          {detection?.error && <p role="alert" className="wrap-anywhere text-sm text-destructive">{detection.error}</p>}
          {detection && !detection.error && !detection.homeFound && <p className="text-sm text-muted-foreground">No existing Codex account home found. Add an account below to sign in.</p>}
          {!local && !checking && !deviceChecking && !accounts.length && !device?.accounts.length && <p className="text-sm text-muted-foreground">{!device ? "Agents are checked automatically when this device connects." : device.status === "unavailable" ? "This device is unavailable. Reconnect to check its accounts." : "Add an account to use an agent on this device."}</p>}
          {!local && !deviceChecking && deviceError && <p role="alert" className="wrap-anywhere text-sm text-destructive">{deviceError}</p>}
          {accounts.map(account => <ConnectionCard key={account.id} account={account} busy={busy}
            active={view.runs.some(run => run.accountId === account.id && activeRun(run.state))} signingIn={Boolean(login)}
            setup={account.providerKind && account.providerKind !== "codex" && !(account.providerKind === "antigravity" && account.source === "detected") ? <AgentSetupFields account={account} client={client}
              disabled={busy || view.runs.some(run => run.accountId === account.id && activeRun(run.state))} refresh={refresh} /> : undefined}
            rename={name => renameAccount(account.id, name)} remove={() => void action(() => changeAccount(account.id, true))}
            changeHome={local && account.providerKind === "codex" ? async home => {
              await client.api("/accounts/configure", { id: account.id, settings: { action: "codexHome", home } })
              await refresh().catch(() => {}) // The catalog reports refresh errors independently of the saved location.
            } : undefined}
            signIn={() => void action(() => beginLogin(account.id, account.name))}
            deviceSignIn={account.providerKind === "codex" ? () => void action(() => beginLogin(account.id, account.name, "deviceCode")) : undefined} />)}
          {local && detection?.antigravity && !accounts.some(account => account.providerKind === "antigravity" && (account.identity || account.source === "managed")) &&
            <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm">
              <AgentIcon agent="antigravity" compact />
              <span className="min-w-0 flex-1">Antigravity CLI detected</span>
              <Button size="sm" variant="outline" disabled={busy || Boolean(login)} onClick={() => void action(async () => {
                const created = await client.api<{ id?: string }>("/accounts", { name: "Antigravity", kind: "antigravity", hostId })
                await refresh()
                if (created.id) await beginLogin(created.id, "Antigravity")
              })}>Sign in</Button>
            </div>}
          {activeLogin && <div className="flex min-w-0 flex-col gap-3 rounded-lg border p-3 text-sm">
            <strong>Sign in to {activeLogin.accountName} on {activeLogin.hostName}</strong>
            <p className="text-muted-foreground">{activeLogin.needsCode ? "Paste the code from the Antigravity page below." : activeLogin.userCode ? "Enter the code shown here in your browser." : "Use your work browser profile or a private window if you need a different account."}</p>
            {!loginEnded && <>
              <Input aria-label="Sign-in link" readOnly value={activeLogin.verificationUrl} onFocus={event => event.currentTarget.select()} />
              {activeLogin.userCode && <code className="w-fit select-all rounded bg-muted px-3 py-2 text-base tracking-widest">{activeLogin.userCode}</code>}
              {activeLogin.needsCode && <Input aria-label="Antigravity sign-in code" type="password" autoComplete="off" value={loginCode} onChange={event => setLoginCode(event.target.value)} />}
            </>}
            {loginError && <p role="alert" className="text-destructive">{loginError}</p>}
            <div className="flex flex-wrap gap-2">
              {!loginEnded && <>
                <Button size="sm" type="button" variant="outline" onClick={() => void openLogin(activeLogin.verificationUrl)}>Open in browser</Button>
                <Button size="sm" type="button" variant="outline" onClick={() => void navigator.clipboard.writeText(activeLogin.verificationUrl).catch(() => setLoginError("Select the sign-in link to copy it."))}>Copy link</Button>
                {activeLogin.needsCode && <Button size="sm" type="button" disabled={busy || !loginCode.trim()} onClick={() => void action(async () => {
                  await client.api("/login", { id: activeLogin.accountId, code: loginCode }); setLoginCode(""); await checkLogin(activeLogin.accountId)
                })}>Submit code</Button>}
                <Button size="sm" type="button" disabled={busy} onClick={() => void checkLogin(activeLogin.accountId)}>Check sign-in</Button>
              </>}
              <Button size="sm" type="button" variant="ghost" disabled={busy} onClick={() => void action(cancelLogin)}>{loginEnded ? "Dismiss" : "Cancel sign-in"}</Button>
            </div>
          </div>}
        </section>
          {(local || device?.status === "connected") && <details className="rounded-lg border bg-(--settings-surface) p-4 text-sm">
            <summary className="cursor-pointer font-medium focus-visible:bg-accent focus-visible:text-foreground">Add a separate account</summary>
            <form className="mt-3 flex flex-col gap-3" onSubmit={event => {
              event.preventDefault()
              void action(async () => {
                await client.api("/accounts", { name, kind, hostId, key: kind === "cursor" && key ? key : undefined,
                  home: local && kind === "codex" ? home.trim() || undefined : undefined })
                setName(""); setKey(""); setHome(""); await refresh()
              })
            }}>
              <Label htmlFor="agent-kind">Coding agent</Label>
              <Select value={kind} disabled={busy} onValueChange={value => { setKind(value as ProviderKind); setKey(""); setHome("") }}>
                <SelectTrigger id="agent-kind" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="codex">Codex</SelectItem>
                  <SelectItem value="cursor">Cursor</SelectItem>
                  <SelectItem value="antigravity">Antigravity</SelectItem>
                </SelectContent>
              </Select>
              {kind === "cursor" && <Input aria-label="Cursor API key" type="password" autoComplete="off" value={key} onChange={event => setKey(event.target.value)} placeholder="API key (optional with CLI sign-in)" />}
              {local && kind === "codex" && <>
                <Label htmlFor="new-codex-home">Existing Codex home folder (optional)</Label>
                <Input id="new-codex-home" autoComplete="off" placeholder="/Users/name/.codex" value={home} onChange={event => setHome(event.currentTarget.value)} />
              </>}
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
  </div>
}

export function RuntimeRequests({ client, controls, threadId }: { client: HubClient; controls: Controls; threadId: string }) {
  const { view } = controls
  const [busy, setBusy] = useState(false)
  const [reconcileError, setReconcileError] = useState<{ id: string; text: string }>()
  const focusOnApproval = useRef<string>(undefined)
  const uncertain = view.runs.filter(r => r.threadId === threadId && r.state === "uncertain")
  const approvals = view.approvals.filter(approval => approval.threadId === threadId)
  const queued = view.queued?.filter(item => item.threadId === threadId) ?? []
  const activity = controls.pendingApprovals.get(threadId)
  const currentApproval = activity?.sending ? undefined : activity?.approval.id
  const hasFloatingRequest = Boolean(currentApproval)
  const showRequests = hasFloatingRequest || uncertain.length > 0 || Boolean(client.connectionError)
  function answer(body: ApprovalAnswer) {
    if (document.activeElement?.matches(":focus-visible")) {
      focusOnApproval.current = approvals.find(approval => approval.id !== body.id && !client.approvalResponse(approval.id))?.id
    }
    return client.answerApproval(body)
  }
  const singleFloatingRequest = hasFloatingRequest && !uncertain.length && !client.connectionError
  const requests = (approvals.length > 0 || uncertain.length > 0 || client.connectionError) && <aside aria-label="Agent requests"
    hidden={!showRequests} data-floating-agent-requests={hasFloatingRequest || undefined} className={cn("mb-3 min-h-0 min-w-0 flex-col gap-2", showRequests && "flex",
    !singleFloatingRequest && "overflow-auto overscroll-contain [&>*]:shrink-0",
    !singleFloatingRequest && (hasFloatingRequest ? "-mx-3 -mt-5 -mb-2 max-h-[min(60dvh,30rem)] px-3 py-5" : "max-h-[min(42dvh,420px)]"))}>
    {client.connectionError && <p role="alert" className="wrap-anywhere text-sm text-destructive">{client.connectionError}</p>}
    {uncertain.map(run => <div key={run.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
      <span className="min-w-0 flex-1 wrap-anywhere">{run.participantName ?? "Codex"}: {run.turn.error}</span>
      <Button size="sm" variant="outline" disabled={busy} onClick={async () => {
        setBusy(true)
        setReconcileError(undefined)
        try { await client.api("/reconcile", { id: run.id }) }
        catch (error) { setReconcileError({ id: run.id, text: error instanceof Error ? error.message : String(error) }) }
        finally { setBusy(false) }
      }}>Reconcile</Button>
      {reconcileError?.id === run.id && <p role="alert" className="basis-full wrap-anywhere text-xs text-destructive">{reconcileError.text}</p>}
    </div>)}
    {approvals.map(approval => <div key={approval.id} hidden={approval.id !== currentApproval} tabIndex={-1}
      ref={node => {
        if (node && approval.id === currentApproval && approval.id === focusOnApproval.current) {
          focusOnApproval.current = undefined
          node.focus({ preventScroll: true })
        }
      }} className={approval.id === currentApproval ? "flex min-h-0 flex-col" : undefined}>
      <ApprovalCard approval={approval} answer={answer} />
    </div>)}
  </aside>
  return <>
    {requests}
    <QueuedFollowUps items={queued} change={input => client.changeQueuedFollowUp(input)} />
  </>
}
