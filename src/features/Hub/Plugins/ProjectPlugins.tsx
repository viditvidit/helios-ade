import { useEffect, useState } from "react"
import { CubeIcon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { Switch } from "@/components/ui/switch"
import { AppLogo, useAppLogos } from "./AppLogo"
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

  async function save(change: Partial<Enabled>) {
    setBusy(true); setError("")
    try { setEnabled(await client.api<Enabled>("/apps/project", { projectId, ...change })) }
    catch (cause) { setError(message(cause)) } finally { setBusy(false) }
  }
  useAppLogos(client, connections.map(connection => connection.toolkitSlug))
  const toggle = (list: string[], id: string, on: boolean) => on ? [...list, id] : list.filter(item => item !== id)
  const plugins = sources.flatMap(source => source.plugins.filter(plugin => !plugin.unavailableReason && plugin.skills.length).map(plugin => ({ ...plugin, source: source.name })))
  const empty = (text: string) => <p className="px-4 py-3 text-sm text-muted-foreground">{text}</p>

  return <div className="space-y-4">
    {error && <p role="alert" className="text-sm text-destructive wrap-anywhere">{error}</p>}
    <section aria-labelledby="project-apps" className="rounded-lg border bg-(--settings-surface)">
      <header className="border-b px-4 py-3"><h3 id="project-apps" className="font-medium">Apps</h3>
        <p className="text-xs text-muted-foreground">Every agent in this project can use enabled accounts. Actions that change app data ask first unless the turn uses Codex Auto or Full access.</p></header>
      {!connections.length ? empty("No apps connected. Open Apps beside Settings in the sidebar to connect one.") : <ul className="divide-y divide-border/30">
        {connections.map(connection => {
          const id = `project-app-${connection.id}`
          const account = connection.identity?.email ?? connection.identity?.name
          return <li key={connection.id} className="flex items-center gap-3 px-4 py-2.5">
            <AppLogo slug={connection.toolkitSlug} name={connection.name} className="size-9 p-1.5" />
            <label htmlFor={id} className="min-w-0 flex-1">
              <span className="block text-sm font-medium wrap-anywhere">{connection.name}</span>
              <span className={connection.status === "connected" ? "block truncate text-xs text-muted-foreground" : "block text-xs text-(--attention)"}>
                {connection.status === "connected" ? account : connection.status === "pending" ? "Signing in" : "Needs reconnect"}</span>
            </label>
            <Switch id={id} disabled={busy || !enabled} checked={enabled?.connectionIds.includes(connection.id) ?? false}
              onCheckedChange={on => void save({ connectionIds: toggle(enabled!.connectionIds, connection.id, on) })} />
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
  </div>
}
