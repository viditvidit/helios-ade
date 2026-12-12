import { useEffect, useEffectEvent } from "react"
import { usePreference } from "@/shared/PreferencesProvider"
import type { DeviceCatalog } from "@/shared/devices"
import { dismissToast, showToast } from "@/shared/toasts"
import type { HubClient } from "../client"
import type { Controls } from "../Agents/RuntimeControls"

type Pending = { id: string; label: string; blocked: boolean; install: () => Promise<void> }
type ReleaseStatus = { installation?: { state: "installing" | "installed" | "failed"; error?: string }; managed?: boolean; installedVersion?: string; latestVersion?: string }

const toastId = "startup-updates"
const agents = [["antigravity", "Antigravity"], ["claude", "Claude Code adapter"]] as const
const openUpdates = () => window.dispatchEvent(new CustomEvent("helios:open-settings", { detail: "updates" }))
const pause = (ms: number, signal: AbortSignal) => new Promise<void>(resolve => {
  if (signal.aborted) { resolve(); return }
  const onAbort = () => { clearTimeout(timer); resolve() }
  const timer = setTimeout(() => { signal.removeEventListener("abort", onAbort); resolve() }, ms)
  signal.addEventListener("abort", onAbort, { once: true })
})
const behind = (status: ReleaseStatus) => Boolean(status.managed !== false && status.installedVersion && status.latestVersion
  && status.installedVersion.localeCompare(status.latestVersion, "en", { numeric: true }) < 0)

/**
 * Once the hub connects, looks for runtime, Codex, Antigravity, and Claude adapter updates. With **Update automatically on
 * start** it installs those that don't need running work stopped; otherwise it offers them in a toast.
 */
export function useStartupUpdates(client: HubClient | undefined, controls: Controls) {
  const autoUpdate = usePreference(state => state.preferences.autoUpdate)
  const automatic = useEffectEvent(() => autoUpdate)
  const publish = useEffectEvent((catalog: DeviceCatalog) => controls.setDevices(catalog))

  useEffect(() => {
    if (!client) return
    const controller = new AbortController()
    async function run(client: HubClient) {
      const catalog = await client.api<DeviceCatalog>("/updates", undefined, AbortSignal.any([controller.signal, AbortSignal.timeout(120_000)]))
      publish(catalog)
      const pending: Pending[] = []
      const computers = [{ id: "local", name: "This computer", ready: true }, ...client.hosts.hosts.map(host => {
        const device = catalog.devices.find(item => item.hostId === host.id)
        return { id: host.id, name: host.name, ready: device?.status === "connected" && device.runtimeUpdate === "current" }
      })]
      const local = catalog.localCodex
      if (local?.codexVersion && local.codexUpdate && !local.overridden) pending.push({
        id: "local/codex", label: "Codex on this computer", blocked: false,
        install: () => client.api("/hosts/update", { id: "local", version: local.codexUpdate }, AbortSignal.any([controller.signal, AbortSignal.timeout(200_000)])).then(() => {}),
      })
      for (const device of catalog.devices) {
        if (device.status !== "connected") continue
        const name = client.computerName(device.hostId) ?? device.hostId
        const blocked = Boolean(device.updateBlockers?.length)
        if (device.runtimeUpdate === "available") pending.push({ id: `${device.hostId}/runtime`, label: `${name} runtime`, blocked,
          install: () => client.api("/devices/update", { hostId: device.hostId, stopProcesses: false }, AbortSignal.any([controller.signal, AbortSignal.timeout(200_000)])).then(() => {}) })
        else if (device.runtimeUpdate === "current" && device.detection?.codexUpdate) pending.push({ id: `${device.hostId}/codex`, label: `Codex on ${name}`, blocked,
          install: () => client.api("/hosts/update", { id: device.hostId, version: device.detection?.codexUpdate, stopProcesses: false }, AbortSignal.any([controller.signal, AbortSignal.timeout(200_000)])).then(() => {}) })
      }
      for (const computer of computers) {
        if (!computer.ready || controller.signal.aborted) continue
        for (const [agent, title] of agents) {
          if (controller.signal.aborted) return
          const route = `/updates/${agent}`
          const status = await client.api<ReleaseStatus>(route, { hostId: computer.id, action: "status", checkUpdate: true }, AbortSignal.any([controller.signal, AbortSignal.timeout(65_000)])).catch(() => undefined)
          if (!status || !behind(status)) continue
          pending.push({ id: `${computer.id}/${agent}`, label: computer.id === "local" ? title : `${title} on ${computer.name}`, blocked: false,
            install: async () => {
              await client.api(route, { hostId: computer.id, action: "install" }, AbortSignal.any([controller.signal, AbortSignal.timeout(70_000)]))
              for (let attempt = 0; attempt < 120; attempt++) {
                await pause(2500, controller.signal)
                if (controller.signal.aborted) return
                const next = await client.api<ReleaseStatus>(route, { hostId: computer.id, action: "status" }, AbortSignal.any([controller.signal, AbortSignal.timeout(70_000)]))
                if (next.installation?.state === "failed") throw new Error(next.installation.error || `${title} could not be installed.`)
                if (next.installation?.state !== "installing") return
              }
              throw new Error(`${title} is still installing.`)
            } })
        }
      }
      if (!pending.length || controller.signal.aborted) return
      const names = (items: Pending[]) => items.length > 3 ? `${items.slice(0, 3).map(item => item.label).join(", ")} and ${items.length - 3} more` : items.map(item => item.label).join(", ")
      if (!automatic()) {
        showToast({ id: toastId, tone: "info", persistent: true, title: pending.length === 1 ? "An update is available" : `${pending.length} updates are available`,
          description: names(pending), actions: [{ label: "Later", run: () => {} }, { label: "Update", run: openUpdates }] })
        return
      }
      const ready = pending.filter(item => !item.blocked), waiting = pending.filter(item => item.blocked)
      const failed: string[] = []
      if (ready.length) {
        showToast({ id: toastId, tone: "info", persistent: true, title: "Updating Helios…", description: names(ready) })
        for (const item of ready) {
          if (controller.signal.aborted) return
          await item.install().catch(() => { if (!controller.signal.aborted) failed.push(item.label) })
        }
        if (controller.signal.aborted) return
        const latest = await client.api<DeviceCatalog>("/updates", undefined, AbortSignal.any([controller.signal, AbortSignal.timeout(120_000)])).catch(() => catalog)
        if (controller.signal.aborted) return
        publish(latest)
      }
      if (controller.signal.aborted) return
      const rest = [...failed, ...waiting.map(item => item.label)]
      if (rest.length) showToast({ id: toastId, tone: "warning", persistent: true, title: failed.length ? "Some updates didn’t install" : "Updates are waiting for running work",
        description: names(pending.filter(item => rest.includes(item.label))), actions: [{ label: "Later", run: () => {} }, { label: "Open Updates", run: openUpdates }] })
      else if (ready.length) showToast({ id: toastId, tone: "success", title: ready.length === 1 ? "Helios is up to date" : `Installed ${ready.length} updates`, description: names(ready) + (ready.some(item => item.id === "local/codex") ? ". Restart Helios to use the new Codex version." : "") })
      else dismissToast(toastId)
    }
    const timer = setTimeout(() => void run(client).catch(() => {}), 4000)
    return () => { clearTimeout(timer); controller.abort() }
  }, [client])
}
