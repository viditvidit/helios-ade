import { useEffect, useState } from "react"
import { CubeIcon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { AppLogo } from "@/components/AppLogo"
import type { AppConnectionView, PluginSourceView, ProjectPlugins as Enabled } from "@/shared/apps"
import type { HubClient } from "../client"

const message = (error: unknown) => error instanceof Error ? error.message : String(error)

/** Chooses which connected app accounts and skill plugins this project's agents may use. */
export function ProjectPlugins({ client, projectId }: { client: HubClient; projectId: string }) {
  const [enabled, setEnabled] = useState<Enabled>()
  const [connections, setConnections] = useState<AppConnectionView[]>([])
  const [sources, setSources] = useState<PluginSourceView[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    const controller = new AbortController()
    void Promise.all([
      client.api<Enabled>(`/apps/project?projectId=${encodeURIComponent(projectId)}`, undefined, controller.signal),
      client.api<AppConnectionView[]>("/apps/connections", undefined, controller.signal),
      client.api<PluginSourceView[]>("/plugins/sources", undefined, controller.signal),
    ]).then(([enabled, connections, sources]) => { setEnabled(enabled); setConnections(connections); setSources(sources) },
      cause => { if (!controller.signal.aborted) setError(message(cause)) })
    return () => controller.abort()
  }, [client, projectId])

  async function save(change: { connectionIds: string[] } | { pluginKey: string; enabled: boolean } | { defaultApp: string; defaultConnectionId: string }) {
    setBusy(true); setError("")
    try { setEnabled(await client.api<Enabled>("/apps/project", { projectId, ...change })) }
    catch (cause) { setError(message(cause)) } finally { setBusy(false) }
  }
  const toggle = (list: string[], id: string, on: boolean) => on ? [...list, id] : list.filter(item => item !== id)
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
              onCheckedChange={on => void save({ pluginKey: plugin.key, enabled: on })} />
          </li>
        })}
      </ul>}
    </section>
  </div>
}
