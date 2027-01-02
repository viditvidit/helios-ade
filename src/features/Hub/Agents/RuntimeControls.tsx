import { OpenUpdates } from "@/features/Settings"
import { lazy, startTransition, Suspense, useEffect, useEffectEvent, useMemo, useRef, useState } from "react"
import { invoke, isTauri } from "@tauri-apps/api/core"
import { AlertCircleIcon, Copy01Icon, ReloadIcon, Tick02Icon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/IconButton"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { AgentIcon } from "@/components/AgentIcon"
import { DeviceIcon } from "@/components/DeviceIcon"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import type { DeviceCatalog } from "@/shared/devices"
import { AcpAccountSetup } from "./AcpSetup"
import { AddAgentDialog } from "./AddAgentDialog"
import { AgentSetupFields } from "./AgentSetupFields"
import { ConnectionCard } from "./ConnectionCard"
import { Spinner } from "@/components/ui/spinner"
import { activeRun } from "@/shared/runtime"
import { Badge } from "@/components/ui/badge"
import type { AgentLogin, Catalog, LoginStatus, RunView, RuntimeView } from "@/shared/runtime"
import type { ApprovalActivity } from "../Approvals/pendingApprovals"
import type { HubClient } from "../client"

const AcpSignInTerminal = lazy(() => import("./AcpSignInTerminal"))

function SignInLink({ url, onError }: { url: string; onError: (message: string) => void }) {
  const [state, setState] = useState<"done" | "failed">()
  const reset = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(reset.current), [])

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setState("done")
    } catch {
      setState("failed")
      onError("Select the sign-in link to copy it.")
    } finally {
      clearTimeout(reset.current)
      reset.current = setTimeout(() => setState(undefined), 1800)
    }
  }

  const label = state === "done" ? "Sign-in link copied" : state === "failed" ? "Couldn’t copy sign-in link" : "Copy sign-in link"
  return <InputGroup className="h-9 bg-card dark:bg-card">
    <InputGroupInput aria-label="Sign-in link" readOnly value={url} title="Click to copy sign-in link"
      className="cursor-pointer pl-3" onFocus={event => event.currentTarget.select()} onClick={() => void copy()} />
    <InputGroupAddon align="inline-end">
      <IconButton label={label} title={label} size="icon-xs" data-copy-state={state}
        className="cursor-pointer text-muted-foreground hover:bg-transparent hover:text-foreground focus-visible:bg-accent" onClick={() => void copy()}>
        <Icon icon={state === "done" ? Tick02Icon : state === "failed" ? AlertCircleIcon : Copy01Icon}
          className={state === "done" ? "text-(--success)" : state === "failed" ? "text-destructive" : undefined} />
      </IconButton>
    </InputGroupAddon>
  </InputGroup>
}

// RuntimeRequests reads the reconciliation error and provider from the turn.
// Keep all run metadata (including routing and context usage) live for runner-backed controls.
function controlRun({ turn, sequence: _, ...metadata }: RunView) {
  return JSON.stringify([metadata, turn?.providerKind, turn?.error, turn?.reasoningEffort])
}

function sameControls(previous: RuntimeView, next: RuntimeView) {
  return previous.runs.length === next.runs.length && next.runs.every((run, index) =>
    run === previous.runs[index] || controlRun(run) === controlRun(previous.runs[index])) &&
    (["approvals", "queued", "setups", "worktrees", "removedTrees", "delegations", "delegationsVersion", "moves"] as const)
      .every(key => previous[key] === next[key] || JSON.stringify(previous[key]) === JSON.stringify(next[key]))
}

export function useRuntimeControls(client?: HubClient) {
  const [checking, setChecking] = useState(false)
  const [checkError, setCheckError] = useState("")
  const [devices, setDevices] = useState<DeviceCatalog>({ devices: [], workspaces: [] })
  const [catalog, setCatalog] = useState<Catalog>({ accounts: [], models: [] })
  const [view, setView] = useState<RuntimeView>({ runs: [], approvals: [] })
  const [actionError, setActionError] = useState<{ hostId?: string; message: string }>()
  const [busy, setBusy] = useState(false)
  const [login, setLogin] = useState<AgentLogin & { accountId: string; accountName: string; hostId: string; hostName: string }>()
  async function refresh(options?: { refresh?: boolean; hostId?: string }) {
    if (!client) return
    setChecking(true); setCheckError("")
    try {
      const [next] = await Promise.all([client.catalog(options), client.refreshHosts()])
      setCatalog(next)
      setDevices(await client.api<DeviceCatalog>("/devices"))
    } catch (error) {
      setCheckError(error instanceof Error ? error.message : String(error))
      throw error
    } finally { setChecking(false) }
  }
  async function removeAccount(id: string) {
    if (!client) return
    await client.api("/accounts/remove", { id })
    client.models = client.models.filter(model => !model.id.startsWith(`${id}/`))
    setLogin(current => current?.accountId === id ? undefined : current)
    setCatalog(current => ({
      ...current, models: client.models,
      accounts: current.accounts.filter(a => a.id !== id),
      removedAccounts: []
    }))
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
    let previous = client.runtime
    let catalog = client.lastCatalog
    const requestState = () => JSON.stringify([client.connectionError, client.runtime.approvals.map(a => client.approvalResponse(a.id))])
    let requests = requestState()
    setView(previous)
    return client.subscribe(() => {
      const next = client.runtime
      const nextRequests = requestState()
      const changed = catalog !== client.lastCatalog || requests !== nextRequests || !sameControls(previous, next)
      previous = next
      if (!changed) return
      requests = nextRequests
      catalog = client.lastCatalog
      startTransition(() => {
        setView({ ...next })
        if (catalog) setCatalog(catalog)
      })
    })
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
  const pendingApprovals = useMemo(() => {
    const map = new Map<string, ApprovalActivity>()
    for (const approval of view.approvals) {
      const response = client?.approvalResponse(approval.id)
      const current = map.get(approval.threadId)
      if (response === "sent" || (current && (!current.sending || response === "sending"))) continue
      map.set(approval.threadId, { approval, sending: response === "sending" })
    }
    return map
  }, [view, client])
  return { catalog, devices, setDevices, view, pendingApprovals, actionError, busy, checking, checkError, login, setLogin, refresh, action, removeAccount, renameAccount }
}

export type Controls = ReturnType<typeof useRuntimeControls>

export function RuntimeSettings({ client, controls, focusHost }: { client: HubClient; controls: Controls; focusHost?: { id: string; nonce: number } }) {
  const [loginCode, setLoginCode] = useState("")
  const [loginError, setLoginError] = useState("")
  const [loginEnded, setLoginEnded] = useState(false)
  const checkingLogin = useRef(false)
  const [selected, setSelected] = useState(focusHost?.id ?? "local")
  useEffect(() => { if (focusHost?.id) setSelected(focusHost.id) }, [focusHost?.id, focusHost?.nonce])
  const { catalog, devices, view, actionError, busy, checking, checkError, login, setLogin, refresh, action: runAction, removeAccount, renameAccount } = controls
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
    try {
      if (isTauri()) await invoke("open_external_url", { url })
      else if (/^https?:\/\//i.test(url)) window.open(url, "_blank", "noopener,noreferrer")
      setLoginError("")
    }
    catch { setLoginError("Couldn’t open the browser. Copy the sign-in link into your browser.") }
  }
  async function beginLogin(accountId: string, accountName: string, mode?: string) {
    setLoginError(""); setLoginEnded(false); setLoginCode("")
    const result = await client.api<AgentLogin>("/login", { id: accountId, mode })
    if (!result.verificationUrl && !result.terminal) { await refresh(); return }
    setLogin({ ...result, accountId, accountName, hostId, hostName: local ? "This computer" : (client.computerName(hostId) ?? hostId), verificationUrl: result.verificationUrl })
    if (result.verificationUrl) await openLogin(result.verificationUrl)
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
            <TabsTrigger value="local"><DeviceIcon computerId="local" kind={catalog.deviceKind} />This computer</TabsTrigger>
            {client.hosts.hosts.map(host => <TabsTrigger key={host.id} value={host.id}>
              <DeviceIcon computerId={host.id} kind={devices.devices.find(device => device.hostId === host.id)?.kind} />{host.name}
            </TabsTrigger>)}
          </TabsList>
        </div>
      </div>
      <TabsContent key={hostId} value={hostId} className="flex flex-col gap-4">
        <section className="rounded-lg border bg-(--settings-surface) divide-y divide-border [&>p]:p-3">
          <div className="flex flex-wrap items-center gap-3 p-3">
            <strong className="text-sm">Accounts</strong>
            {(checking || deviceChecking || checkError || deviceError || !connected) && <Badge variant={status === "Check failed" || detection?.error ? "error" : "neutral"} aria-live="polite">
              {(checking || deviceChecking) && <Spinner />} {status}
            </Badge>}
            <div className="ms-auto flex items-center gap-2">
              <Button size="sm" variant="outline" disabled={busy || checking || deviceChecking || (!local && device?.status !== "connected")}
                onClick={() => void action(() => refresh({ refresh: true, hostId }))}>
                <Icon icon={ReloadIcon} className={checking ? "animate-spin" : undefined} />Refresh models
              </Button>
              <AddAgentDialog client={client} hostId={hostId} disabled={busy || (!local && device?.status !== "connected")}
                allowAcp={local || device?.runtimeUpdate === "current"} onAdded={() => void action(refresh)} />
            </div>
          </div>
          {!local && (device?.runtimeUpdate === "available" || device?.runtimeUpdate === "newer" || detection?.codexUpdate) && <div className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
            <span>{device?.runtimeUpdate === "newer" ? "A newer local Helios build is needed." : "An update is available on this computer."}</span><OpenUpdates />
          </div>}
          {detection?.error && <p role="alert" className="wrap-anywhere text-sm text-destructive">{detection.error}</p>}
          {detection && !detection.error && !detection.homeFound && <p className="text-sm text-muted-foreground">No existing Codex account home found. Choose Add agent to sign in.</p>}
          {!local && !checking && !deviceChecking && !accounts.length && !device?.accounts.length && <p className="text-sm text-muted-foreground">{!device ? "Agents are checked automatically when this device connects." : device.status === "unavailable" ? "This device is unavailable. Reconnect to check its accounts." : "Add an account to use an agent on this device."}</p>}
          {!local && !deviceChecking && deviceError && <p role="alert" className="wrap-anywhere text-sm text-destructive">{deviceError}</p>}
          {accounts.map(account => {
            const loginKey = account.usageAccountKey ? `key:${account.providerKind ?? "codex"}:${account.usageAccountKey}`
              : account.identity?.includes("@") ? `email:${account.providerKind ?? "codex"}:${account.identity.toLowerCase()}` : undefined
            const alsoOn = loginKey ? catalog.accounts
              .filter(other => other.id !== account.id && (other.hostId ?? "local") !== (account.hostId ?? "local") && (
                (other.usageAccountKey && `key:${other.providerKind ?? "codex"}:${other.usageAccountKey}` === loginKey) ||
                (!other.usageAccountKey && other.identity?.includes("@") && `email:${other.providerKind ?? "codex"}:${other.identity.toLowerCase()}` === loginKey) ||
                (account.identity?.includes("@") && other.identity?.includes("@") && other.providerKind === account.providerKind && other.identity.toLowerCase() === account.identity.toLowerCase())
              ))
              .map(other => ({ host: other.hostName ?? "This computer", name: other.name })) : undefined
            return <ConnectionCard key={account.id} account={account} alsoOn={alsoOn} busy={busy}
            active={view.runs.some(run => run.accountId === account.id && activeRun(run.state))} signingIn={Boolean(login)}
            setup={account.providerKind === "acp" ? <AcpAccountSetup key={account.id} account={account} client={client} refresh={refresh}
              disabled={busy || Boolean(login) || view.runs.some(run => run.accountId === account.id && activeRun(run.state))}
              signIn={mode => void action(() => beginLogin(account.id, account.name, mode))} /> : account.providerKind && account.providerKind !== "codex" && !(account.providerKind === "antigravity" && account.source === "detected") ? <AgentSetupFields account={account} client={client}
              disabled={busy || view.runs.some(run => run.accountId === account.id && activeRun(run.state))} refresh={refresh} /> : undefined}
            rename={name => renameAccount(account.id, name)} remove={() => void action(() => removeAccount(account.id))}
            changeHome={local && account.providerKind === "codex" ? async home => {
              await client.api("/accounts/configure", { id: account.id, settings: { action: "codexHome", home } })
              await refresh().catch(() => {}) // The catalog reports refresh errors independently of the saved location.
            } : undefined}
            signIn={() => void action(() => beginLogin(account.id, account.name))}
            deviceSignIn={account.providerKind === "codex" ? () => void action(() => beginLogin(account.id, account.name, "deviceCode")) : undefined} />
          })}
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
          {activeLogin && <div className="flex min-w-0 flex-col gap-3 p-3 text-sm">
            <strong>Sign in to {activeLogin.accountName} on {activeLogin.hostName}</strong>
            {!activeLogin.terminal && <p className="text-muted-foreground">{activeLogin.needsCode ? "Paste the code from the Antigravity page below." : activeLogin.userCode ? "Enter the code shown here in your browser." : "Use your work browser profile or a private window if you need a different account."}</p>}
            {!loginEnded && activeLogin.terminal && <Suspense fallback={<Spinner />}><AcpSignInTerminal client={client} accountId={activeLogin.accountId} /></Suspense>}
            {!loginEnded && activeLogin.verificationUrl && <>
              <SignInLink key={activeLogin.verificationUrl} url={activeLogin.verificationUrl} onError={setLoginError} />
              {activeLogin.userCode && <code className="w-fit select-all rounded bg-muted px-3 py-2 text-base tracking-widest">{activeLogin.userCode}</code>}
              {activeLogin.needsCode && <Input aria-label="Antigravity sign-in code" type="password" autoComplete="off" value={loginCode} onChange={event => setLoginCode(event.target.value)} />}
            </>}
            {loginError && <p role="alert" className="text-destructive">{loginError}</p>}
            <div className="flex flex-wrap gap-2">
              {!loginEnded && <>
                {activeLogin.verificationUrl && <Button size="sm" type="button" variant="outline" onClick={() => void openLogin(activeLogin.verificationUrl!)}>Open in browser</Button>}
                {activeLogin.needsCode && <Button size="sm" type="button" disabled={busy || !loginCode.trim()} onClick={() => void action(async () => {
                  await client.api("/login", { id: activeLogin.accountId, code: loginCode }); setLoginCode(""); await checkLogin(activeLogin.accountId)
                })}>Submit code</Button>}
                <Button size="sm" type="button" disabled={busy} onClick={() => void checkLogin(activeLogin.accountId)}>Check sign-in</Button>
              </>}
              <Button size="sm" type="button" variant="ghost" disabled={busy} onClick={() => void action(cancelLogin)}>{loginEnded ? "Dismiss" : "Cancel sign-in"}</Button>
            </div>
          </div>}
        </section>
        {(checkError || error) && <p role="alert" className="wrap-anywhere text-sm text-destructive">{error || checkError}</p>}

      </TabsContent>
    </Tabs>
  </div>
}
