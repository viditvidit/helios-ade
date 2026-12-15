import { useEffect, useState, type FormEvent } from "react"
import { Alert02Icon, Cancel01Icon, ComputerTerminal01Icon, Download04Icon, Globe02Icon, PlusSignIcon, ReloadIcon, Tick02Icon } from "@hugeicons/core-free-icons"
import { invoke, isTauri } from "@tauri-apps/api/core"
import { cn } from "cn"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Icon } from "@/components/ui/icon"
import { IconButton } from "@/components/IconButton"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { WebLink } from "@/components/WebLink"
import type { McpDiscoveredServer, McpHealth, McpServerView, McpTransport } from "@/shared/mcp"
import type { HubClient } from "../client"

const message = (error: unknown) => error instanceof Error ? error.message : String(error)
const detailClass = "flex h-full min-h-0 w-[min(420px,44vw)] shrink-0 flex-col border-s border-border/30 bg-sidebar @max-[650px]/apps:absolute @max-[650px]/apps:inset-y-0 @max-[650px]/apps:end-0 @max-[650px]/apps:z-10 @max-[650px]/apps:w-[min(420px,100%)]"
const rowClass = "group flex w-full items-center gap-4 rounded-xl p-3 text-start hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-pressed:bg-muted"

function openExternal(url: string) {
  if (isTauri()) return invoke("open_external_url", { url })
  window.open(url, "_blank", "noopener,noreferrer")
  return Promise.resolve()
}

function parseKeyValueLines(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith("#")) continue
    const eq = line.indexOf("=")
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    if (key) out[key] = line.slice(eq + 1)
  }
  return out
}

function formatKeyValueLines(record?: Record<string, string>) {
  return Object.entries(record ?? {}).map(([k, v]) => `${k}=${v}`).join("\n")
}

function healthLabel(health: McpHealth) {
  switch (health) {
    case "connected": return "Connected"
    case "starting": return "Starting…"
    case "auth_required": return "Sign-in required"
    case "error": return "Error"
    default: return "Idle"
  }
}

function HealthBadge({ health }: { health: McpHealth }) {
  return <Badge variant={health === "error" || health === "auth_required" ? "waiting" : "secondary"}
    className={cn(health === "error" && "text-destructive")}>{healthLabel(health)}</Badge>
}

export function McpServerDialog({ client, initial, saved, close }: {
  client: HubClient
  initial?: McpServerView
  saved: (server: McpServerView) => void
  close: () => void
}) {
  const editing = Boolean(initial)
  const [transport, setTransport] = useState<McpTransport>(initial?.transport ?? "stdio")
  const [name, setName] = useState(initial?.name ?? "")
  const [command, setCommand] = useState(initial?.command ?? "")
  const [argsText, setArgsText] = useState((initial?.args ?? []).join("\n"))
  const [envText, setEnvText] = useState(formatKeyValueLines(initial?.env))
  const [secretEnvText, setSecretEnvText] = useState("")
  const [removedSecrets, setRemovedSecrets] = useState<string[]>([])
  const [url, setUrl] = useState(initial?.url ?? "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setError("")
    try {
      const payload = transport === "http"
        ? { action: editing ? "update" : "add", ...(initial ? { id: initial.id } : { transport }), name, url }
        : {
          action: editing ? "update" : "add",
          ...(initial ? { id: initial.id } : { transport }),
          name,
          command,
          args: argsText.split(/\r?\n/).map(line => line.trim()).filter(Boolean),
          env: parseKeyValueLines(envText),
          secretEnv: parseKeyValueLines(secretEnvText),
          ...(removedSecrets.length ? { removeSecretEnvKeys: removedSecrets } : {}),
        }
      const result = await client.api<McpServerView>("/mcp/servers", payload, AbortSignal.timeout(35_000))
      saved(result)
      close()
    } catch (cause) {
      setError(message(cause))
    } finally {
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={open => { if (!open && !busy) close() }}>
    <DialogContent className="max-w-lg">
      <form className="space-y-4" onSubmit={submit}>
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${initial!.name}` : "Add MCP server"}</DialogTitle>
          <DialogDescription>Configured once on this hub computer and shared across enabled projects for local and remote agents.</DialogDescription>
        </DialogHeader>
        {!editing && <div className="flex gap-2">
          <Button type="button" size="sm" variant={transport === "stdio" ? "default" : "outline"} onClick={() => setTransport("stdio")}>Stdio command</Button>
          <Button type="button" size="sm" variant={transport === "http" ? "default" : "outline"} onClick={() => setTransport("http")}>Remote HTTP</Button>
        </div>}
        <div className="space-y-1.5">
          <label htmlFor="mcp-name" className="text-xs font-medium">Short name</label>
          <Input id="mcp-name" required value={name} disabled={busy} spellCheck={false} autoCapitalize="none"
            placeholder="github" onChange={e => setName(e.target.value)} />
          <p className="text-xs text-muted-foreground">Relayed tools appear as <code className="font-mono">{name.trim() || "server"}__&lt;tool&gt;</code>.</p>
        </div>
        {transport === "http" ? <div className="space-y-1.5">
          <label htmlFor="mcp-url" className="text-xs font-medium">Server URL</label>
          <Input id="mcp-url" type="url" required value={url} disabled={busy} spellCheck={false} autoCapitalize="none"
            placeholder="https://mcp.example.com/mcp" onChange={e => setUrl(e.target.value)} />
          <p className="text-xs text-muted-foreground">If the server requires OAuth, Helios opens sign-in in your browser and stores tokens in Keychain.</p>
        </div> : <>
          <div className="space-y-1.5">
            <label htmlFor="mcp-command" className="text-xs font-medium">Command</label>
            <Input id="mcp-command" required value={command} disabled={busy} spellCheck={false} autoCapitalize="none"
              placeholder="npx" onChange={e => setCommand(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="mcp-args" className="text-xs font-medium">Arguments (one per line)</label>
            <Textarea id="mcp-args" rows={3} value={argsText} disabled={busy} spellCheck={false}
              placeholder={"-y\n@modelcontextprotocol/server-filesystem\n/path/to/dir"} onChange={e => setArgsText(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="mcp-env" className="text-xs font-medium">Environment variables (optional, KEY=value per line)</label>
            <Textarea id="mcp-env" rows={2} value={envText} disabled={busy} spellCheck={false}
              placeholder="NODE_ENV=production" onChange={e => setEnvText(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="mcp-secrets" className="text-xs font-medium">Secret environment variables (stored in Keychain, KEY=value per line)</label>
            {editing && initial!.secretEnvKeys.filter(k => !removedSecrets.includes(k)).length > 0 && (
              <div className="flex flex-wrap gap-1.5 pb-1">
                {initial!.secretEnvKeys.filter(k => !removedSecrets.includes(k)).map(key => (
                  <span key={key} className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 font-mono text-xs">
                    {key}
                    <button type="button" className="text-muted-foreground hover:text-foreground" aria-label={`Remove secret ${key}`}
                      onClick={() => setRemovedSecrets(prev => [...prev, key])}>×</button>
                  </span>
                ))}
              </div>
            )}
            <Textarea id="mcp-secrets" rows={2} value={secretEnvText} disabled={busy} spellCheck={false}
              placeholder={editing ? "Add or replace secrets: API_KEY=..." : "API_KEY=..."} onChange={e => setSecretEnvText(e.target.value)} />
          </div>
        </>}
        {error && <p role="alert" className="text-sm text-destructive wrap-anywhere">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? "Saving…" : editing ? "Save changes" : "Add server"}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

export function McpImportDialog({ client, imported, close }: {
  client: HubClient
  imported: (servers: McpServerView[]) => void
  close: () => void
}) {
  const [discovered, setDiscovered] = useState<McpDiscoveredServer[]>()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [secrets, setSecrets] = useState<Record<string, Record<string, string>>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    const controller = new AbortController()
    void client.api<McpDiscoveredServer[]>("/mcp/discover", undefined, controller.signal)
      .then(rows => {
        setDiscovered(rows)
        setSelected(new Set(rows.filter(r => !r.alreadyImported).map(r => r.key)))
      }, cause => { if (!controller.signal.aborted) setError(message(cause)) })
    return () => controller.abort()
  }, [client])

  const toggle = (key: string) => setSelected(prev => {
    const next = new Set(prev)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return next
  })

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!discovered) return
    const chosen = discovered.filter(item => selected.has(item.key))
    if (!chosen.length) return
    setBusy(true); setError("")
    try {
      const servers = chosen.map(item => ({
        name: item.name,
        transport: item.transport,
        ...(item.transport === "http" ? { url: item.url } : {
          command: item.command,
          args: item.args ?? [],
          env: item.env ?? {},
          secretEnv: Object.fromEntries(Object.entries(secrets[item.key] ?? {}).filter(([, v]) => v.trim())),
        }),
      }))
      const updated = await client.api<McpServerView[]>("/mcp/servers", { action: "import", servers }, AbortSignal.timeout(60_000))
      imported(updated)
      close()
    } catch (cause) {
      setError(message(cause))
    } finally {
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={open => { if (!open && !busy) close() }}>
    <DialogContent className="max-w-xl">
      <form className="space-y-4" onSubmit={submit}>
        <DialogHeader>
          <DialogTitle>Import from installed agents</DialogTitle>
          <DialogDescription>Select MCP servers found in installed agents’ native configurations on this computer. Native config files are never modified, and secret values are never copied automatically.</DialogDescription>
        </DialogHeader>
        {!discovered && !error && <p className="py-6 text-center text-sm text-muted-foreground">Scanning installed agent configurations…</p>}
        {discovered && !discovered.length && <p className="py-6 text-center text-sm text-muted-foreground">No MCP servers found in installed agents’ configurations.</p>}
        {discovered && discovered.length > 0 && <ul className="max-h-80 divide-y divide-border/30 overflow-y-auto rounded-xl border border-border/30">
          {discovered.map(item => {
            const checked = selected.has(item.key)
            return <li key={item.key} className="space-y-2 px-4 py-3">
              <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" className="mt-1 size-4 accent-primary" disabled={busy}
                  checked={checked} onChange={() => toggle(item.key)} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-sm">{item.name}</span>
                    <Badge variant="secondary">{item.transport}</Badge>
                    <span className="text-xs text-muted-foreground">{item.source} · {item.sourcePath}</span>
                    {item.alreadyImported && <Badge variant="outline">Already added</Badge>}
                  </div>
                  <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                    {item.transport === "http" ? item.url : [item.command, ...(item.args ?? [])].join(" ")}
                  </p>
                </div>
              </label>
              {checked && item.secretEnvKeys.length > 0 && <div className="ms-7 space-y-2 rounded-lg bg-muted/50 p-3">
                <p className="text-xs text-muted-foreground">Enter secret values separately (saved in Keychain, optional):</p>
                {item.secretEnvKeys.map(secretKey => (
                  <div key={secretKey} className="flex items-center gap-2">
                    <label className="w-40 shrink-0 truncate font-mono text-xs" title={secretKey}>{secretKey}</label>
                    <Input type="password" autoComplete="off" spellCheck={false} disabled={busy} className="h-8 flex-1"
                      placeholder="Leave blank to skip" value={secrets[item.key]?.[secretKey] ?? ""}
                      onChange={e => setSecrets(prev => ({ ...prev, [item.key]: { ...prev[item.key], [secretKey]: e.target.value } }))} />
                  </div>
                ))}
              </div>}
            </li>
          })}
        </ul>}
        {error && <p role="alert" className="text-sm text-destructive wrap-anywhere">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
          <Button type="submit" disabled={busy || selected.size === 0}>{busy ? "Importing…" : `Import selected (${selected.size})`}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

export function McpServerDetails({ client, server, updated, removed, edit, close }: {
  client: HubClient
  server: McpServerView
  updated: (server: McpServerView) => void
  removed: (servers: McpServerView[]) => void
  edit: () => void
  close: () => void
}) {
  const [busy, setBusy] = useState("")
  const [error, setError] = useState("")
  const [confirmRemove, setConfirmRemove] = useState(false)

  async function perform(id: string, run: () => Promise<void>) {
    setBusy(id); setError("")
    try { await run() } catch (cause) { setError(message(cause)) } finally { setBusy("") }
  }

  const toggleTrusted = (toolName: string, trusted: boolean) => perform(`tool:${toolName}`, async () => {
    const current = server.tools.filter(t => t.trustedReadOnly).map(t => t.name)
    const next = trusted ? [...new Set([...current, toolName])] : current.filter(name => name !== toolName)
    updated(await client.api<McpServerView>("/mcp/servers", { action: "update", id: server.id, trustedReadOnlyTools: next }))
  })

  return <aside aria-label={`${server.name} details`} className={detailClass}>
    <div className="flex justify-end p-2"><IconButton label="Close details" onClick={close}><Icon icon={Cancel01Icon} /></IconButton></div>
    <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-8">
      <span aria-hidden className="grid size-14 place-items-center rounded-xl bg-background text-muted-foreground ring-1 ring-border/30">
        <Icon icon={server.transport === "http" ? Globe02Icon : ComputerTerminal01Icon} className="size-6" />
      </span>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold tracking-tight">{server.name}</h2>
        <HealthBadge health={server.health} />
      </div>
      <p className="mt-1 text-xs text-muted-foreground">Owning computer: Hub · {server.transport === "http" ? "Remote HTTP" : "Stdio process"}</p>
      <p className="mt-2 rounded-lg bg-muted/60 px-3 py-2 font-mono text-xs break-all text-muted-foreground">
        {server.transport === "http" ? server.url : [server.command, ...(server.args ?? [])].join(" ")}
      </p>
      {server.error && <p role="alert" className="mt-3 text-xs text-destructive wrap-anywhere">{server.error}</p>}
      {server.secretEnvKeys.length > 0 && <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <span>Keychain secrets:</span>
        {server.secretEnvKeys.map(key => <code key={key} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">{key}</code>)}
      </div>}

      <div className="mt-5 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" className="rounded-full" disabled={busy === "refresh"}
          onClick={() => void perform("refresh", async () => updated(await client.api<McpServerView>("/mcp/servers", { action: "refresh", id: server.id }, AbortSignal.timeout(35_000))))}>
          <Icon icon={ReloadIcon} className="size-3.5" />{busy === "refresh" ? "Checking…" : "Refresh tools"}
        </Button>
        {server.transport === "http" && server.oauth && !server.oauth.pending && (
          <Button size="sm" variant={server.oauth.required && !server.oauth.connected ? "default" : "outline"} className="rounded-full" disabled={busy === "oauth"}
            onClick={() => void perform("oauth", async () => {
              const next = await client.api<McpServerView>("/mcp/servers", { action: "oauth_start", id: server.id })
              updated(next)
              if (next.oauth?.authorizationUrl) await openExternal(next.oauth.authorizationUrl)
            })}>{server.oauth.connected ? "Reconnect OAuth" : "Sign in"}</Button>
        )}
        {server.oauth?.pending && <>
          {server.oauth.authorizationUrl && <WebLink href={server.oauth.authorizationUrl}>Continue sign-in</WebLink>}
          <Button size="sm" variant="ghost" className="rounded-full" disabled={busy === "oauth_cancel"}
            onClick={() => void perform("oauth_cancel", async () => updated(await client.api<McpServerView>("/mcp/servers", { action: "oauth_cancel", id: server.id })))}>Cancel sign-in</Button>
        </>}
        <Button size="sm" variant="ghost" className="rounded-full" disabled={Boolean(busy)} onClick={edit}>Edit</Button>
        <Button size="sm" variant="ghost" className="rounded-full text-destructive hover:text-destructive" disabled={Boolean(busy)} onClick={() => setConfirmRemove(true)}>Remove</Button>
      </div>

      {error && <p role="alert" className="mt-3 text-xs text-destructive wrap-anywhere">{error}</p>}

      <section className="mt-7">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-medium">Tools ({server.tools.length})</h3>
          <span className="text-xs text-muted-foreground">Trusted read-only</span>
        </div>
        {!server.tools.length ? <p className="rounded-xl border border-border/30 bg-background px-4 py-3 text-xs text-muted-foreground">
          No tools discovered yet. Choose Refresh tools{server.transport === "http" ? " or Sign in" : ""} to inspect this server.
        </p> : <ul className="divide-y divide-border/30 rounded-xl border border-border/30 bg-background">
          {server.tools.map(tool => {
            const id = `mcp-trust-${server.id}-${tool.name}`
            return <li key={tool.name} className="flex items-start gap-3 px-4 py-3">
              <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
                <span className="block truncate font-mono text-[13px]" title={`${server.name}__${tool.name}`}>{server.name}__{tool.name}</span>
                {tool.description && <span className="mt-0.5 block line-clamp-2 text-xs text-muted-foreground">{tool.description}</span>}
                {tool.readOnlyHint && !tool.trustedReadOnly && <span className="mt-1 inline-block text-[11px] text-muted-foreground">Server hints read-only</span>}
              </label>
              <Switch id={id} disabled={busy === `tool:${tool.name}`} checked={tool.trustedReadOnly}
                onCheckedChange={value => void toggleTrusted(tool.name, value)} />
            </li>
          })}
        </ul>}
        <p className="mt-3 text-xs text-muted-foreground">Only tools marked trusted read-only run without approval. Unknown tools ask before running. Enable this server and its tools per project in Project Settings → Apps.</p>
      </section>
    </div>

    {confirmRemove && <Dialog open onOpenChange={open => { if (!open && busy !== "remove") setConfirmRemove(false) }}>
      <DialogContent>
        <form className="space-y-4" onSubmit={event => {
          event.preventDefault()
          void perform("remove", async () => {
            removed(await client.api<McpServerView[]>("/mcp/servers", { action: "remove", id: server.id }))
            setConfirmRemove(false)
            close()
          })
        }}>
          <DialogHeader>
            <DialogTitle>Remove {server.name}?</DialogTitle>
            <DialogDescription>This stops its hub process, removes its Keychain credentials, and turns it off in every project.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={busy === "remove"} onClick={() => setConfirmRemove(false)}>Cancel</Button>
            <Button type="submit" variant="destructive" disabled={busy === "remove"}>Remove server</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>}
  </aside>
}

export function McpSection({ servers, query, selected, select, onAdd, onImport }: {
  servers?: McpServerView[]
  query: string
  selected?: string
  select: (id: string) => void
  onAdd: () => void
  onImport: () => void
}) {
  const filtered = (servers ?? []).filter(server => !query || `${server.name} ${server.command ?? ""} ${server.url ?? ""} ${server.tools.map(t => t.name).join(" ")}`.toLowerCase().includes(query))
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3 pt-5">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">MCP servers</h2>
        <p className="mt-1 text-xs text-muted-foreground">Configure an MCP server once on this hub computer. Local and remote agents use it in projects where you enable it.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" className="rounded-full" onClick={onImport}><Icon icon={Download04Icon} className="size-4" />Import from agents</Button>
        <Button size="sm" className="rounded-full" onClick={onAdd}><Icon icon={PlusSignIcon} className="size-4" />Add server</Button>
      </div>
    </div>

    {servers && !servers.length && <p className="py-20 text-center text-sm text-muted-foreground">No MCP servers configured yet. Add a stdio or remote HTTP server, or import from installed agents.</p>}
    {servers && servers.length > 0 && query && !filtered.length && <p className="py-20 text-center text-sm text-muted-foreground">No MCP servers match.</p>}

    {filtered.length > 0 && <ul className="mt-7 grid gap-x-8 gap-y-1 @min-[620px]/app-list:grid-cols-2">
      {filtered.map(server => <li key={server.id}>
        <button type="button" aria-pressed={selected === server.id} className={rowClass} onClick={() => select(server.id)}>
          <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
            <Icon icon={server.transport === "http" ? Globe02Icon : ComputerTerminal01Icon} className="size-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              <span className="truncate text-sm font-medium">{server.name}</span>
              <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">Hub · {server.transport}</span>
            </span>
            <span className="mt-0.5 block truncate font-mono text-xs text-muted-foreground">
              {server.transport === "http" ? server.url : [server.command, ...(server.args ?? [])].join(" ")}
            </span>
            <span className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
              <span className={cn(server.health === "error" || server.health === "auth_required" ? "text-destructive" : "")}>{healthLabel(server.health)}</span>
              <span>·</span>
              <span>{server.tools.length} tool{server.tools.length === 1 ? "" : "s"}</span>
            </span>
          </span>
          <span className="shrink-0 text-muted-foreground">
            {server.health === "error" || server.health === "auth_required"
              ? <Icon icon={Alert02Icon} className="size-4 text-destructive" />
              : server.health === "connected" ? <Icon icon={Tick02Icon} className="size-4" /> : null}
          </span>
        </button>
      </li>)}
    </ul>}
  </>
}
