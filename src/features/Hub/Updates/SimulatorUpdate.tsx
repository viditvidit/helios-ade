import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { SettingRow } from "@/features/Settings"
import type { SimulatorHostCapabilities, SimulatorToolStatus } from "@/shared/simulator"
import type { HubClient } from "../client"

function toolDescription(tool: SimulatorToolStatus) {
  if (tool.error) return tool.error
  if (tool.installing) return "Installing…"
  if (tool.updateAvailable) return [tool.installedVersion && `Installed ${tool.installedVersion}`, `Available ${tool.pinnedVersion}`].filter(Boolean).join(" · ")
  if (tool.installed) return `Installed ${tool.installedVersion ?? tool.pinnedVersion} · Up to date`
  return `Not installed · Available ${tool.pinnedVersion}`
}

export function SimulatorUpdate({ client, hostId, revision, disabled }: {
  client: HubClient
  hostId: string
  revision: number
  disabled: boolean
}) {
  const [host, setHost] = useState<SimulatorHostCapabilities>()
  const [busyTool, setBusyTool] = useState<string>("")
  const [error, setError] = useState<{ tool?: string; message: string }>()

  useEffect(() => {
    let live = true
    void client.simulator.list(hostId).then(hosts => {
      if (live) { setHost(hosts[0]); setError(undefined) }
    }).catch(cause => {
      if (live) setError({ message: cause instanceof Error ? cause.message : String(cause) })
    })
    return () => { live = false }
  }, [client, hostId, revision])

  async function install(tool: "expo-device-hub" | "agent-device") {
    setBusyTool(tool)
    setError(undefined)
    try {
      const updated = await client.simulator.installTools(hostId, tool)
      setHost(updated)
    } catch (cause) {
      setError({ tool, message: cause instanceof Error ? cause.message : String(cause) })
    } finally {
      setBusyTool("")
    }
  }

  if (error && !error.tool) return <SettingRow title="Simulator tools" description={error.message}>{null}</SettingRow>
  if (!host || (!host.ios.available && !host.android.available && !host.tools.deviceHub.installed && !host.tools.agentDevice.installed)) {
    return null
  }

  const tools = [
    ...(hostId === "local" && host.tools.deviceHub.installed ? [{ title: "Simulator runtime", status: host.tools.deviceHub }] : []),
    { title: "Simulator agent tools (optional)", status: host.tools.agentDevice },
  ]

  return <>
    {tools.map(({ title, status }) => (
      <SettingRow key={status.name} title={title} description={error?.tool === status.name ? error.message : `${status.name} · ${toolDescription(status)}`}>
        {(!status.installed || status.updateAvailable) && (
          <Button size="sm" variant="outline" disabled={disabled || Boolean(busyTool) || status.installing} onClick={() => void install(status.name)}>
            {busyTool === status.name || status.installing ? "Installing…" : status.installed ? "Update" : "Install"}
          </Button>
        )}
      </SettingRow>
    ))}
  </>
}
