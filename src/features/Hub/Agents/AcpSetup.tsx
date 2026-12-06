import { useEffect, useId, useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { AgentIcon } from "@/components/AgentIcon"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { AccountView } from "@/shared/runtime"
import type { HubClient } from "../client"

type RegistryAgent = { id: string; name: string; version: string; description: string; available: boolean }
type RegistryOperation = { pending?: boolean; complete?: boolean; error?: string }
type InstalledAgent = { id: string; name: string; binary: string; connected: boolean }
type SetupSection = "installed" | "registry" | "custom"

const scanInstalled = (client: HubClient, hostId: string, signal?: AbortSignal) =>
  client.api<InstalledAgent[]>("/accounts/acp-registry", { hostId, action: "scan" }, signal)

export async function installRegistryAgent(client: HubClient, hostId: string, id: string, action: "install" | "update") {
  const operation = crypto.randomUUID()
  const route = "/accounts/acp-registry"
  let result = await client.api<RegistryOperation>(route, { hostId, id, action, operation })
  while (result.pending) {
    await new Promise(resolve => setTimeout(resolve, 1500))
    result = await client.api<RegistryOperation>(route, { hostId, operation, action: "status" })
  }
  if (result.error || !result.complete) throw new Error(result.error ?? "The ACP Registry installation did not complete")
}

export function AcpSetup({ client, hostId, busy, refresh }: {
  client: HubClient; hostId: string; busy: boolean; refresh: () => Promise<unknown>
}) {
  const [entries, setEntries] = useState<RegistryAgent[]>()
  const [installed, setInstalled] = useState<InstalledAgent[]>()
  const [search, setSearch] = useState("")
  const [selected, setSelected] = useState("")
  const [name, setName] = useState("")
  const [binary, setBinary] = useState("")
  const [args, setArgs] = useState("")
  const [working, setWorking] = useState("")
  const [errors, setErrors] = useState<Partial<Record<SetupSection, string>>>({})
  const id = useId()

  useEffect(() => {
    const controller = new AbortController()
    void scanInstalled(client, hostId, AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)])).then(
      agents => { if (!controller.signal.aborted) setInstalled(agents) },
      () => { if (!controller.signal.aborted) setErrors(previous => ({ ...previous, installed: "Could not scan this computer for installed agents." })) },
    )
    return () => controller.abort()
  }, [client, hostId])

  async function perform(section: SetupSection, action: string, work: () => Promise<unknown>) {
    setErrors(previous => ({ ...previous, [section]: undefined })); setWorking(action)
    try { await work() }
    catch (cause) { setErrors(previous => ({ ...previous, [section]: cause instanceof Error ? cause.message : String(cause) })) }
    finally { setWorking("") }
  }
  const scanning = working === "scan" || (!installed && !errors.installed)
  const disabled = busy || Boolean(working) || scanning
  const visible = entries?.filter(entry => `${entry.name} ${entry.id} ${entry.description}`.toLowerCase().includes(search.trim().toLowerCase()))
  const agent = entries?.find(entry => entry.id === selected)
  const choices = agent && !visible?.includes(agent) ? [agent, ...(visible ?? [])] : visible
  const installedMatch = installed?.find(entry => entry.id === (selected === "opencode-v2" ? "opencode" : selected))
  const inlineError = (section: SetupSection) => errors[section] &&
    <p role="alert" className="wrap-anywhere text-sm text-destructive">{errors[section]}</p>

  async function connectInstalled(agent: InstalledAgent) {
    await client.api("/accounts/acp-registry", { hostId, action: "connect-installed", id: agent.id })
    setInstalled(previous => previous?.map(entry => entry.id === agent.id ? { ...entry, connected: true } : entry))
    await refresh()
  }

  return <section aria-label="Connect ACP agents" className="space-y-2">
    <section aria-labelledby={id + "-installed"} className="space-y-3 rounded-lg border bg-(--settings-surface) p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={id + "-installed"} className="font-medium">Installed agents</h3>
        <Button size="sm" variant="outline" disabled={disabled} onClick={() => void perform("installed", "scan", async () =>
          setInstalled(await scanInstalled(client, hostId)))}>{scanning ? "Scanning…" : "Scan for installed agents"}</Button>
      </div>
      {installed && (installed.length ? <ul className="space-y-2">
        {installed.map(entry => <li key={entry.id} className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <AgentIcon agent="acp" identity={entry.id} compact />
            <div className="min-w-0">
              <p>{entry.name}</p>
              <p className="wrap-anywhere text-xs text-muted-foreground">{entry.binary}</p>
            </div>
          </div>
          {entry.connected ? <span className="text-muted-foreground">Added</span> : <Button size="sm" variant="outline"
            aria-label={`Connect ${entry.name}`} disabled={disabled} onClick={() => void perform("installed", entry.id, () => connectInstalled(entry))}>
            {working === entry.id ? "Connecting…" : "Connect"}
          </Button>}
        </li>)}
      </ul> : <p role="status" className="text-muted-foreground">No supported ACP executables found on this computer.</p>)}
      {inlineError("installed")}
    </section>
    <details className="rounded-lg border bg-(--settings-surface) p-4 text-sm" onToggle={event => {
      if (event.currentTarget.open && !entries && !working) {
        void perform("registry", "load", async () => setEntries(await client.api<RegistryAgent[]>("/accounts/acp-registry", { hostId, action: "list" })))
      }
    }}>
      <summary className="cursor-pointer font-medium">ACP Registry</summary>
      <div className="mt-3 flex flex-col gap-3">
        {!entries ? <Button size="sm" variant="outline" className="self-start" disabled={disabled} onClick={() => void perform("registry", "load", async () =>
          setEntries(await client.api<RegistryAgent[]>("/accounts/acp-registry", { hostId, action: "list" })))}>{working === "load" ? "Loading registry…" : "Load registry"}</Button> : <>
          <Input aria-label="Search ACP Registry" placeholder="Search agents" value={search} onChange={event => setSearch(event.currentTarget.value)} />
          {choices?.length ? <Select value={selected} onValueChange={setSelected} disabled={disabled}>
            <SelectTrigger aria-label="Registry agent" className="w-full"><SelectValue placeholder="Choose an agent" /></SelectTrigger>
            <SelectContent>
              {choices.map(entry => {
                const found = installed?.some(local => local.id === (entry.id === "opencode-v2" ? "opencode" : entry.id))
                return <SelectItem key={entry.id} value={entry.id} disabled={!entry.available && !found}>
                  <AgentIcon agent="acp" identity={entry.id} size={16} />
                  <span>{entry.name} · {found ? "Installed" : entry.available ? entry.version : "Unavailable"}</span>
                </SelectItem>
              })}
            </SelectContent>
          </Select> : <p className="text-muted-foreground">No matching agents.</p>}
          {agent?.description && <p className="text-muted-foreground">{agent.description}</p>}
          {installedMatch?.connected ? <p className="text-muted-foreground">Installed agent already added.</p> : installedMatch ?
            <Button className="self-start" size="sm" disabled={disabled} onClick={() =>
              void perform("registry", "use-installed", () => connectInstalled(installedMatch))}>
              {working === "use-installed" ? "Connecting…" : "Use installed agent"}
            </Button> : <Button className="self-start" size="sm" disabled={disabled || !agent?.available} onClick={() => {
              if (agent) void perform("registry", "install", async () => { await installRegistryAgent(client, hostId, agent.id, "install"); await refresh() })
            }}>{working === "install" ? "Installing…" : "Install agent"}</Button>}
        </>}
        {inlineError("registry")}
      </div>
    </details>
    <details className="rounded-lg border bg-(--settings-surface) p-4 text-sm">
      <summary className="cursor-pointer font-medium">Custom command</summary>
      <form className="mt-3 flex flex-col gap-3" onSubmit={event => {
        event.preventDefault()
        void perform("custom", "connect", async () => {
          let argumentsList: unknown
          try { argumentsList = args.trim() ? JSON.parse(args) : [] }
          catch { throw new Error('Enter a JSON array with straight double quotes, such as ["acp"].') }
          if (!Array.isArray(argumentsList) || !argumentsList.every(arg => typeof arg === "string")) throw new Error("Enter the arguments as a JSON array of strings.")
          await client.api("/accounts", { hostId, kind: "acp", name, acp: { binary: binary.trim(), args: argumentsList } })
          setName(""); setBinary(""); setArgs("")
          await refresh()
          try { setInstalled(await scanInstalled(client, hostId)) }
          catch { setErrors(previous => ({ ...previous, installed: "Could not refresh installed agents." })) }
        })
      }}>
        <Label htmlFor={id + "-name"}>Account name</Label>
        <Input id={id + "-name"} required maxLength={80} value={name} onChange={event => setName(event.currentTarget.value)} />
        <Label htmlFor={id + "-binary"}>Executable</Label>
        <Input id={id + "-binary"} required autoComplete="off" placeholder="Command on PATH or absolute path" value={binary} onChange={event => setBinary(event.currentTarget.value)} />
        <Label htmlFor={id + "-args"}>Arguments (optional JSON array)</Label>
        <Input id={id + "-args"} autoComplete="off" autoCorrect="off" spellCheck={false} placeholder='["acp", "--stdio"]' value={args} onChange={event => setArgs(event.currentTarget.value)} />
        <Button className="self-start" size="sm" disabled={disabled || !name.trim() || !binary.trim()}>{working === "connect" ? "Connecting…" : "Connect agent"}</Button>
        {inlineError("custom")}
      </form>
    </details>
  </section>
}

export function AcpAccountSetup({ client, account, disabled, refresh, signIn }: {
  client: HubClient; account: AccountView; disabled: boolean; refresh: () => Promise<unknown>; signIn: (mode: string) => void
}) {
  const [selected, setSelected] = useState("")
  const [keys, setKeys] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const method = account.acpAuthMethods?.find(entry => entry.id === selected)
  const id = useId()

  async function save(settings: object) {
    setBusy(true); setError("")
    try {
      await client.api("/accounts/configure", { id: account.id, settings })
      setKeys({})
      await refresh()
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy(false) }
  }

  return <div className="mt-3 flex flex-col gap-2 text-sm">
    <div className="wrap-anywhere text-xs text-muted-foreground">
      {account.registryId ? `ACP Registry · ${account.registryVersion}` : <code>{account.binary}</code>}
    </div>
    {!!account.acpAuthMethods?.length && <>
      <Label htmlFor={id}>Sign-in method</Label>
      <Select value={selected} onValueChange={value => { setSelected(value); setKeys({}); setError("") }} disabled={disabled || busy}>
        <SelectTrigger id={id} className="w-full"><SelectValue placeholder="Choose a method" /></SelectTrigger>
        <SelectContent>{account.acpAuthMethods.map(entry => <SelectItem key={entry.id} value={entry.id}>{entry.name}</SelectItem>)}</SelectContent>
      </Select>
      {method?.description && <p className="text-muted-foreground">{method.description}</p>}
      {method?.type === "agent" && <Button className="self-start" variant="outline" size="sm" disabled={disabled || busy} onClick={() => signIn(method.id)}>Sign in with browser</Button>}
      {method?.type === "terminal" && <Button className="self-start" variant="outline" size="sm" disabled={disabled || busy} onClick={() => signIn(method.id)}>Open sign-in terminal</Button>}
      {method?.type === "env_var" && <form className="flex flex-col gap-2" onSubmit={event => {
        event.preventDefault()
        void save({ action: "acpKeys", method: method.id, keys })
      }}>
        {method.link && <Button className="self-start" type="button" size="sm" variant="ghost"
          onClick={() => void invoke("open_external_url", { url: method.link }).catch(cause => setError(String(cause)))}>Open key setup</Button>}
        {method.envVarNames?.map((key, index) => <div key={key} className="space-y-1">
          <Label htmlFor={`${id}-${index}`}>{key}</Label>
          <Input id={`${id}-${index}`} type="password" autoComplete="off" required value={keys[key] ?? ""}
            onChange={event => { const value = event.currentTarget.value; setKeys(previous => ({ ...previous, [key]: value })) }} />
        </div>)}
        {!!method.envVarNames?.length && <Button className="self-start" size="sm" disabled={disabled || busy}>Save keys</Button>}
      </form>}
    </>}
    {error && <p role="alert" className="wrap-anywhere text-sm text-destructive">{error}</p>}
  </div>
}
