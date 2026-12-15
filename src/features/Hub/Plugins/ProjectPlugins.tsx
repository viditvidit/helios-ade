import { useEffect, useState } from "react"
import { ComputerTerminal01Icon, CubeIcon, Globe02Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { AppLogo } from "@/components/AppLogo"
import type { AppConnectionView, PluginSourceView, ProjectPlugins as Enabled } from "@/shared/apps"
import type { McpServerView, ProjectMcpServer } from "@/shared/mcp"
import type { HubClient } from "../client"

const message = (error: unknown) => error instanceof Error ? error.message : String(error)

/** Chooses which connected app accounts and skill plugins this project's agents may use. */
export function ProjectPlugins({ client, projectId }: { client: HubClient; projectId: string }) {
  const [enabled, setEnabled] = useState<Enabled>()
  const [connections, setConnections] = useState<AppConnectionView[]>([])
  const [sources, setSources] = useState<PluginSourceView[]>([])
  const [mcpServers, setMcpServers] = useState<McpServerView[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    const controller = new AbortController()
    void Promise.all([
      client.api<Enabled>(`/apps/project?projectId=${encodeURIComponent(projectId)}`, undefined, controller.signal),
      client.api<AppConnectionView[]>("/apps/connections", undefined, controller.signal),
      client.api<PluginSourceView[]>("/plugins/sources", undefined, controller.signal),
      client.api<McpServerView[]>("/mcp/servers", undefined, controller.signal),
    ]).then(([enabled, connections, sources, mcpServers]) => { setEnabled(enabled); setConnections(connections); setSources(sources); setMcpServers(mcpServers) },
      cause => { if (!controller.signal.aborted) setError(message(cause)) })
    return () => controller.abort()
  }, [client, projectId])

  async function save(change: Partial<Enabled> | { defaultApp: string; defaultConnectionId: string }) {
    setBusy(true); setError("")
    try { setEnabled(await client.api<Enabled>("/apps/project", { projectId, ...change })) }
    catch (cause) { setError(message(cause)) } finally { setBusy(false) }
  }
  const toggle = (list: string[], id: string, on: boolean) => on ? [...list, id] : list.filter(item => item !== id)
  const projectMcp = enabled?.mcpServers ?? []
  const saveMcpServer = (server: McpServerView, on: boolean) => {
    const rest = projectMcp.filter(entry => entry.serverId !== server.id)
    const next: ProjectMcpServer[] = on ? [...rest, { serverId: server.id, tools: server.tools.map(t => t.name) }] : rest
    void save({ mcpServers: next })
  }
  const saveMcpTool = (serverId: string, toolName: string, on: boolean) => {
    const current = projectMcp.find(entry => entry.serverId === serverId)
    if (!current) return
    const nextTools = toggle(current.tools, toolName, on)
    const next = projectMcp.map(entry => entry.serverId === serverId ? { ...entry, tools: nextTools } : entry)
    void save({ mcpServers: next })
  }
  // One group per app, so a project can turn on several accounts and pick its default.
  const apps = [...connections.reduce((groups, connection) => groups.set(connection.toolkitSlug, [...groups.get(connection.toolkitSlug) ?? [], connection]),
    new Map<string, AppConnectionView[]>())]
  const label = (account: AppConnectionView, accounts: AppConnectionView[]) =>
    account.label ?? account.identity?.email ?? account.identity?.name ?? `Account ${accounts.indexOf(account) + 1}`
  const plugins = sources.flatMap(source => source.plugins.filter(plugin => !plugin.unavailableReason && plugin.skills.length).map(plugin => ({ ...plugin, source: source.name })))
  const empty = (text: string) => <p className="px-4 py-3 text-sm text-muted-foreground">{text}</p>

  return <div className="space-y-4">
    {error && <p role="alert" className="text-sm text-destructive wrap-anywhere">{error}</p>}
    <section aria-labelledby="project-apps" className="rounded-lg border bg-(--settings-surface)">
      <header className="border-b px-4 py-3"><h3 id="project-apps" className="font-medium">Apps</h3>
        <p className="text-xs text-muted-foreground">Every agent in this project can use the accounts turned on here. With several accounts for one app, agents use the default unless you name another. Actions that change app data ask first unless the turn uses Codex Auto or Full access.</p></header>
      {!apps.length ? empty("No apps connected. Open Apps beside Settings in the sidebar to connect one.") : <ul className="divide-y divide-border/30">
        {apps.map(([slug, accounts]) => {
          const on = accounts.filter(account => enabled?.connectionIds.includes(account.id))
          // The project's choice, or the first account turned on, matching how the hub picks the default.
          const chosen = on.find(account => account.id === enabled?.defaults?.[slug]) ?? on[0]
          return <li key={slug} className="px-4 py-3">
            <div className="flex items-center gap-3">
              <AppLogo slug={slug} name={accounts[0].name} className="size-9 p-1.5" />
              <span className="min-w-0 flex-1 text-sm font-medium wrap-anywhere">{accounts[0].name}</span>
              {on.length > 1 && <label className="flex items-center gap-2 text-xs text-muted-foreground">Default
                <Select value={chosen?.id} disabled={busy} onValueChange={id => void save({ defaultApp: slug, defaultConnectionId: id })}>
                  <SelectTrigger size="sm" aria-label={`Default ${accounts[0].name} account`} className="max-w-48"><SelectValue /></SelectTrigger>
                  <SelectContent position="popper" align="end">{on.map(account => <SelectItem key={account.id} value={account.id}>{label(account, accounts)}</SelectItem>)}</SelectContent>
                </Select>
              </label>}
            </div>
            <ul className="ms-12 mt-1.5 space-y-1">
              {accounts.map(account => {
                const id = `project-app-${account.id}`
                return <li key={account.id} className="flex min-h-8 items-center gap-3">
                  <label htmlFor={id} className="min-w-0 flex-1 truncate text-sm">
                    {label(account, accounts)}
                    {account.status !== "connected" && <span className="ms-2 text-xs text-(--attention)">{account.status === "pending" ? "Signing in" : "Needs reconnect"}</span>}
                    {accounts.length > 1 && account === chosen && <span className="ms-2 text-xs text-muted-foreground">Default</span>}
                  </label>
                  <Switch id={id} disabled={busy || !enabled} checked={enabled?.connectionIds.includes(account.id) ?? false}
                    onCheckedChange={value => void save({ connectionIds: toggle(enabled!.connectionIds, account.id, value) })} />
                </li>
              })}
            </ul>
          </li>
        })}
      </ul>}
    </section>
    <section aria-labelledby="project-skills" className="rounded-lg border bg-(--settings-surface)">
      <header className="border-b px-4 py-3"><h3 id="project-skills" className="font-medium">Skills</h3>
        <p className="text-xs text-muted-foreground">Enabled skills appear under / in the composer for every agent.</p></header>
      {!plugins.length ? empty("No skills added. Open Apps beside Settings in the sidebar, then Skills, to add a marketplace.") : <ul className="divide-y divide-border/30">
        {plugins.map(plugin => {
          const id = `project-plugin-${plugin.key}`
          return <li key={plugin.key} className="flex items-center gap-3 px-4 py-2.5">
            <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground"><Icon icon={CubeIcon} className="size-4" /></span>
            <label htmlFor={id} className="min-w-0 flex-1">
              <span className="block text-sm font-medium wrap-anywhere">{plugin.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{plugin.source} · {plugin.skills.map(skill => `/${skill.name}`).join(" ")}</span>
            </label>
            <Switch id={id} disabled={busy || !enabled} checked={enabled?.pluginKeys.includes(plugin.key) ?? false}
              onCheckedChange={on => void save({ pluginKeys: toggle(enabled!.pluginKeys, plugin.key, on) })} />
          </li>
        })}
      </ul>}
    </section>
    <section aria-labelledby="project-mcp" className="rounded-lg border bg-(--settings-surface)">
      <header className="border-b px-4 py-3"><h3 id="project-mcp" className="font-medium">MCP servers</h3>
        <p className="text-xs text-muted-foreground">Turn on shared hub MCP servers and choose which individual tools this project’s agents may call. Only tools marked trusted read-only run without approval.</p></header>
      {!mcpServers.length ? empty("No MCP servers configured. Open Apps beside Settings in the sidebar, then MCP, to add or import one.") : <ul className="divide-y divide-border/30">
        {mcpServers.map(server => {
          const entry = projectMcp.find(item => item.serverId === server.id)
          const serverSwitchId = `project-mcp-${server.id}`
          return <li key={server.id} className="px-4 py-3">
            <div className="flex items-center gap-3">
              <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
                <Icon icon={server.transport === "http" ? Globe02Icon : ComputerTerminal01Icon} className="size-4" />
              </span>
              <label htmlFor={serverSwitchId} className="min-w-0 flex-1">
                <span className="block text-sm font-medium wrap-anywhere">{server.name}</span>
                <span className="block truncate text-xs text-muted-foreground">Hub · {server.transport} · {server.tools.length} tool{server.tools.length === 1 ? "" : "s"}</span>
              </label>
              <Switch id={serverSwitchId} disabled={busy || !enabled} checked={Boolean(entry)}
                onCheckedChange={on => saveMcpServer(server, on)} />
            </div>
            {entry && server.tools.length > 0 && <ul className="ms-12 mt-2 space-y-1 border-t border-border/30 pt-2">
              {server.tools.map(tool => {
                const toolId = `project-mcp-tool-${server.id}-${tool.name}`
                return <li key={tool.name} className="flex min-h-7 items-center gap-3">
                  <label htmlFor={toolId} className="min-w-0 flex-1 truncate font-mono text-xs">
                    {server.name}__{tool.name}
                    {tool.trustedReadOnly && <span className="ms-2 font-sans text-[11px] text-muted-foreground">Trusted read-only</span>}
                  </label>
                  <Switch id={toolId} disabled={busy} checked={entry.tools.includes(tool.name)}
                    onCheckedChange={on => saveMcpTool(server.id, tool.name, on)} />
                </li>
              })}
            </ul>}
          </li>
        })}
      </ul>}
    </section>
  </div>
}
