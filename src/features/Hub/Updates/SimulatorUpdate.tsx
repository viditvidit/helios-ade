import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { SettingRow } from "@/features/Settings"
import type { SimulatorHostCapabilities, SimulatorToolStatus } from "@/shared/simulator"
import type { HubClient } from "../client"

function toolDescription(tool: SimulatorToolStatus, error: string) {
  if (error) return error
  if (tool.installing) return "Installing…"
  if (tool.installed) return `Installed ${tool.installedVersion ?? tool.pinnedVersion} · Up to date`
  return `Not installed · Pinned ${tool.pinnedVersion}`
}

export function SimulatorUpdate({ client, hostId, revision, disabled }: {
  client: HubClient
  hostId: string
  revision: number
  disabled: boolean
}) {
  const [host, setHost] = useState<SimulatorHostCapabilities>()
  const [busyTool, setBusyTool] = useState<string>("")
  const [error, setError] = useState("")

  useEffect(() => {
    let live = true
    void client.simulator.list(hostId).then(hosts => {
      if (live) { setHost(hosts[0]); setError("") }
    }).catch(cause => {
      if (live) setError(cause instanceof Error ? cause.message : String(cause))
    })
    return () => { live = false }
  }, [client, hostId, revision])

  async function install(tool: "expo-device-hub" | "agent-device") {
    setBusyTool(tool)
    setError("")
    try {
      const updated = await client.simulator.installTools(hostId, tool)
      setHost(updated)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusyTool("")
    }
  }

  if (!host && !error) return null
  if (host && !host.ios.available && !host.android.available && !host.tools.deviceHub.installed && !host.tools.agentDevice.installed) {
    return null
  }

  const tools: Array<{ key: "expo-device-hub" | "agent-device"; title: string; status?: SimulatorToolStatus }> = [
    { key: "expo-device-hub", title: "Simulator stream helper (expo-device-hub)", status: host?.tools.deviceHub },
    { key: "agent-device", title: "Simulator agent CLI (agent-device)", status: host?.tools.agentDevice },
  ]

  return <>
    {tools.map(({ key, title, status }) => status && (
      <SettingRow key={key} title={title} description={toolDescription(status, busyTool === key ? "" : error)}>
        {(!status.installed || status.updateAvailable) && (
          <Button size="sm" variant="outline" disabled={disabled || Boolean(busyTool) || status.installing} onClick={() => void install(key)}>
            {busyTool === key || status.installing ? "Installing…" : status.installed ? "Update" : "Install"}
          </Button>
        )}
      </SettingRow>
    ))}
  </>
}
