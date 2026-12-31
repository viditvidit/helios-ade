import { useEffect, useEffectEvent, useRef, useState } from "react"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { AgentIcon } from "@/components/AgentIcon"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { SettingRow } from "@/features/Settings"
import { usePreferences } from "@/shared/PreferencesProvider"
import type { SavedTerminalTab } from "@/features/Terminal"
import { activeRun } from "@/shared/runtime"
import { isTerminalUpdateBlocker, type DeviceCatalog } from "@/shared/devices"
import type { HubClient } from "../client"
import type { Controls } from "../Agents/RuntimeControls"
import { installRegistryAgent } from "../Agents/AcpSetup"
import { AntigravityUpdate } from "./AntigravityUpdate"
import { SimulatorUpdate } from "./SimulatorUpdate"
import { TerminalUpdateBlockers } from "./TerminalUpdateBlockers"

export function UpdateSettings({ client, controls, terminals, focusHost }: { client: HubClient; controls: Controls; terminals: SavedTerminalTab[]; focusHost?: { id: string; nonce: number } }) {
  type Update = { id: string; name: string; kind: "runtime" | "codex"; version?: string }
  const [confirmation, setConfirmation] = useState<Update>()
  const [busy, setBusy] = useState("open")
  const [error, setError] = useState<{ message: string; hostId?: string }>()
  const [revision, setRevision] = useState(0)
  const sections = useRef(new Map<string, HTMLElement>())
  const { catalog, devices, refresh, setDevices, view } = controls
  const { preferences, update } = usePreferences()
  useEffect(() => {
    if (!focusHost?.id) return
    sections.current.get(focusHost.id)?.scrollIntoView({ block: "nearest" })
  }, [focusHost?.id, focusHost?.nonce])

  async function check() {
    await refresh()
    setDevices(await client.api<DeviceCatalog>("/updates", undefined, AbortSignal.timeout(120_000)))
  }

  async function perform(operation: string, action?: () => Promise<unknown>, hostId?: string) {
    setBusy(operation); setError(undefined)
    try {
      if (action) await action()
      await check()
      // The agent rows already check on mount.
      if (operation !== "open") setRevision(value => value + 1)
    } catch (cause) {
      setError({ hostId, message: cause instanceof Error ? cause.message : String(cause) })
      if (action) await check().catch(() => {})
    }
    finally { setBusy("") }
  }

  function install(target: Update, stopProcesses = false) {
    setConfirmation(undefined)
    const codex = target.kind === "codex"
    void perform(target.id + "/" + target.kind, () => client.api(codex ? "/hosts/update" : "/devices/update",
      { ...(codex ? { id: target.id, version: target.version } : { hostId: target.id }), stopProcesses }, AbortSignal.timeout(200_000)), target.id)
  }

  const checkOnOpen = useEffectEvent(() => { void perform("open") })
  useEffect(() => { checkOnOpen() }, [client])

  const computers = [{ id: "local", name: "This computer" }, ...client.hosts.hosts]
  return <div className="space-y-4">
    <div className="rounded-lg border bg-(--settings-surface)">
      <SettingRow id="auto-update" title="Update automatically on start" description="Install device runtime, Codex, Antigravity, and Claude adapter updates when Helios connects. Updates that need running work stopped wait for you. Off, Helios shows a notice instead.">
        <Switch id="auto-update" checked={preferences.autoUpdate} onCheckedChange={autoUpdate => update({ autoUpdate })} />
      </SettingRow>
    </div>
    <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => void perform("check")}>{busy === "open" || busy === "check" ? "Checking…" : "Check for updates"}</Button>
    {!devices.expectedCatalogVersion && !busy && <p className="text-sm text-muted-foreground">Restart the hub from the current local build to enable device update checks.</p>}
    {error && !error.hostId && <p role="alert" className="wrap-anywhere text-sm text-destructive">{error.message}</p>}
    {computers.map(({ id, name }) => {
      const local = id === "local"
      const device = devices.devices.find(item => item.hostId === id)
      const online = device?.status === "connected"
      const runtime = device?.runtimeUpdate
      const detection = local ? devices.localCodex : device?.detection
      const activeVersion = local ? catalog.detection?.codexVersion : undefined
      const restart = activeVersion && detection?.codexVersion && activeVersion !== detection.codexVersion
      const deviceCheck = devices.checks?.find(check => check.hostId === id)
      const pending = deviceCheck?.state === "checking"
      const recover = Boolean(devices.expectedCatalogVersion && device && !online && runtime !== "newer")
      const blockers = online ? device?.updateBlockers ?? [] : []
      const otherBlockers = blockers.filter(blocker => !isTerminalUpdateBlocker(blocker))
      const canStop = blockers.length > 0 && device?.canStopForUpdate !== false
      const disabled = Boolean(busy || pending || (blockers.length > 0 && !canStop))
      function update(kind: Update["kind"]) {
        const target = { id, name, kind, version: kind === "codex" ? detection?.codexUpdate : undefined }
        if (canStop) setConfirmation(target)
        else install(target)
      }
      const catalogChange = device?.catalogVersion && devices.expectedCatalogVersion && device.catalogVersion !== devices.expectedCatalogVersion
        ? `Catalog ${device.catalogVersion} → ${devices.expectedCatalogVersion}. ` : ""
      const runtimeStatus = deviceCheck?.error || (!online ? device?.error || "Connect this computer in Devices."
        : runtime === "available" ? catalogChange + "Update available from this hub."
        : runtime === "newer" ? "This device is newer. Rebuild the local desktop and hub."
        : runtime === "current" ? "Up to date" : "Runtime version has not been verified.")
      return <section key={id} ref={node => { if (node) sections.current.set(id, node); else sections.current.delete(id) }} aria-label={name} className="space-y-2">
        <h3 className="font-medium">{name}</h3>
        <div className="rounded-lg border bg-(--settings-surface) [&>*+*]:border-t">
          {local ? <SettingRow title="Helios desktop and hub" description="Updated together through your local build.">{null}</SettingRow> :
            <SettingRow title="Helios device runtime" description={runtimeStatus}>
              {(recover || (online && runtime === "available")) && <Button size="sm" disabled={disabled} onClick={() => update("runtime")}>{busy === id + "/runtime" ? "Updating…" : recover ? "Recover runtime" : canStop ? "Stop processes and update…" : "Update runtime"}</Button>}
            </SettingRow>}
          {(local || detection) && <SettingRow title="Codex" description={!local && !online ? "Device unavailable" : [
            detection?.codexVersion ? `Installed ${detection.codexVersion}` : detection?.error ?? (busy ? "Checking…" : "Version unavailable"),
            detection?.codexUpdate && `Available ${detection.codexUpdate}`,
            devices.codexCheckError,
            local && devices.localCodex?.overridden && "Managed by HELIOS_CODEX_BIN",
            restart && `Running ${activeVersion}. Restart Helios to use the installed version.`,
            local && detection?.binary,
          ].filter(Boolean).join(" · ")}>
            {(local ? !devices.localCodex?.overridden : online) && detection?.codexUpdate && <Button size="sm" variant="outline" disabled={disabled || (!local && runtime !== "current")} onClick={() => update("codex")}>{busy === id + "/codex" ? "Updating…" : canStop ? "Stop processes and update…" : "Install " + detection.codexUpdate}</Button>}
          </SettingRow>}
          {error?.hostId === id && <p role="alert" className="wrap-anywhere p-3 text-sm text-destructive">{error.message}</p>}
          {online && device && (runtime === "available" || detection?.codexUpdate) && <>
            <TerminalUpdateBlockers device={device} savedTabs={terminals} />
            {otherBlockers.length > 0 && <p className="p-3 text-sm text-muted-foreground">{otherBlockers.join(" ")}</p>}
          </>}
          {devices.expectedCatalogVersion && (local || (online && runtime === "current")) && <>
            <AntigravityUpdate client={client} hostId={id} revision={revision} disabled={Boolean(busy || pending)} refresh={refresh} />
            <AntigravityUpdate agent="claude" client={client} hostId={id} revision={revision} disabled={Boolean(busy || pending)} refresh={refresh} />
            <SimulatorUpdate client={client} hostId={id} revision={revision} disabled={Boolean(busy || pending)} />
            {catalog.accounts.filter(account => account.registryId && (account.hostId ?? "local") === id).map(account =>
              <SettingRow key={account.id} title={<span className="flex items-center gap-2"><AgentIcon agent="acp" identity={account.registryId} size={16} />{account.name}</span>} description={`ACP Registry · Installed ${account.registryVersion}`}>
                <Button size="sm" variant="outline" disabled={Boolean(busy || pending || view.runs.some(run => run.accountId === account.id && activeRun(run.state)))}
                  onClick={() => void perform(account.id, () => installRegistryAgent(client, id, account.id, "update"), id)}>
                  {busy === account.id ? "Updating…" : "Install latest"}
                </Button>
              </SettingRow>)}
          </>}
        </div>
      </section>
    })}
    <Dialog open={Boolean(confirmation)} onOpenChange={open => { if (!open) setConfirmation(undefined) }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Stop processes on {confirmation?.name}?</DialogTitle>
          <DialogDescription>Helios will end its terminal shells and their jobs, interrupt active agent runs, then install the {confirmation?.kind === "codex" ? "Codex" : "device runtime"} update. Unsaved terminal work will be lost. Pending workspace operations still require reconciliation.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" autoFocus onClick={() => setConfirmation(undefined)}>Cancel</Button>
          <Button variant="destructive" onClick={() => { if (confirmation) install(confirmation, true) }}>Stop processes and update</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
}
