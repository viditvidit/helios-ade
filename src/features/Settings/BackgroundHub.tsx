import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import { invoke } from "@tauri-apps/api/core"
import { Button } from "@/components/ui/button"
import { FieldGroup } from "@/components/ui/field"
import { Switch } from "@/components/ui/switch"
import { usePublishNotices } from "@/shared/ChatNotices"
import type { HubClient } from "../Hub/client"
import { SettingRow } from "./components/SettingRow"

type Config = { settings: { enabled: boolean; runAtLoad: boolean }; bundledRelease?: string; child: boolean }
type Health = { release: string; uptimeMs: number; activeRuns: number; blockers: string[]; canStopForUpdate: boolean; command?: { path: string; onPath: boolean } }
const Background = createContext<ReactNode>(null)

export function BackgroundHubSettings() {
  const rows = useContext(Background)
  return <section className="flex flex-col gap-3" aria-labelledby="settings-background">
    <h3 id="settings-background" className="font-medium">Background hub</h3>
    {rows ?? <p className="text-sm text-muted-foreground">Available in the packaged macOS app.</p>}
  </section>
}

export function BackgroundHub({ client, children }: { client: HubClient; children: ReactNode }) {
  const [config, setConfig] = useState<Config>()
  const [health, setHealth] = useState<Health>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ action: string; text: string }>()
  const [installed, setInstalled] = useState<Health["command"]>()
  const [stopped, setStopped] = useState(false)

  useEffect(() => {
    let cancelled = false
    void invoke<Config>("background_hub", { action: "read" }).then(result => {
      if (!cancelled) setConfig(result)
    }).catch(e => setError({ action: "enabled", text: String(e) }))
    async function refresh() {
      try {
        const next = await client.api<Health>("/hub/health", undefined, AbortSignal.timeout(4000))
        if (!cancelled) { setHealth(next); setStopped(false) }
      } catch {
        if (!cancelled) setHealth(undefined)
      }
    }
    void refresh()
    const timer = window.setInterval(refresh, 10000)
    return () => { cancelled = true; window.clearInterval(timer) }
  }, [client])

  async function run(action: string, value?: boolean) {
    setBusy(true)
    setError(undefined)
    try {
      if (action === "command") {
        setInstalled(await invoke<Health["command"]>("background_hub", { action }))
      } else {
        setConfig(await invoke<Config>("background_hub", { action, value }))
        if (action === "stop") { setStopped(true); setHealth(undefined) }
      }
    } catch (e) { setError({ action, text: String(e) }) }
    finally { setBusy(false) }
  }

  const enabled = config?.settings.enabled
  const managed = enabled && !config.child
  const blockers = health?.blockers.join(" ")
  const restart = () => run("restart")
  usePublishNotices("background-hub", managed && config.bundledRelease && health && config.bundledRelease !== health.release ? [{
    id: "hub-update", tone: "info", text: ["Update hub", blockers, error?.action === "restart" && error.text].filter(Boolean).join(" · "),
    action: { label: "Restart now", disabled: busy || !health.canStopForUpdate, run: restart },
  }] : [])

  const status = health ? [health.release.slice(0, 8), "Up " + Math.floor(health.uptimeMs / 60000) + " min",
    health.activeRuns + " active " + (health.activeRuns === 1 ? "run" : "runs"), blockers].filter(Boolean).join(" · ")
    : stopped ? "Stopped" : "Health unavailable"
  const command = health?.command ?? installed
  const failure = (...actions: string[]) => error && actions.includes(error.action)
    ? <p role="alert" className="px-4 pb-3 text-sm text-destructive wrap-anywhere">{error.text}</p> : null
  const rows = <FieldGroup className="rounded-lg border bg-(--settings-surface) gap-0">
    <SettingRow id="background-enabled" title="Keep Helios running in the background"
      description="Runs, queued follow-ups and PR watches continue after quitting. Terminals on this Mac still close. macOS shows a “Background Item Added” notice on installation.">
      <Switch id="background-enabled" disabled={busy || !config} checked={enabled ?? true} onCheckedChange={value => run("enabled", value)} />
    </SettingRow>
    {failure("enabled")}
    <SettingRow id="background-login" title="Start at login" description={enabled && config.child ? "Background mode starts next time you open Helios." : undefined}>
      <Switch id="background-login" checked={config?.settings.runAtLoad ?? true} disabled={busy || !managed} onCheckedChange={value => run("login", value)} />
    </SettingRow>
    {failure("login")}
    <SettingRow title="Hub status" description={status}>
      <div className="flex flex-wrap gap-1">
        <Button variant="outline" size="xs" disabled={busy || !managed || (!stopped && !health?.canStopForUpdate)} onClick={restart}>Restart</Button>
        <Button variant="outline" size="xs" disabled={busy || !managed || !health?.canStopForUpdate} onClick={() => run("stop")}>Stop</Button>
        <Button variant="outline" size="xs" disabled={busy} onClick={() => run("logs")}>View logs</Button>
      </div>
    </SettingRow>
    {failure("restart", "stop", "logs")}
    <SettingRow title="helios command" description={command
      ? command.path + (command.onPath ? " · On PATH" : " · Add this directory to PATH")
      : "List, message and follow chats from a terminal."}>
      {command ? <span className="text-sm text-muted-foreground">Installed</span>
        : <Button variant="outline" size="sm" disabled={busy} onClick={() => run("command")}>Install</Button>}
    </SettingRow>
    {failure("command")}
  </FieldGroup>
  return <Background.Provider value={rows}>{children}</Background.Provider>
}
