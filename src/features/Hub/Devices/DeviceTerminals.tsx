import { useState } from "react"
import { Button } from "@/components/ui/button"
import type { Device, DeviceCatalog, OpenDeviceTerminal } from "@/shared/devices"
import type { HubClient } from "../client"

export function DeviceTerminals({ client, device, busy, onChange }: {
  client: HubClient; device: Device; busy: boolean; onChange: (catalog: DeviceCatalog) => void
}) {
  const [stopping, setStopping] = useState(false)
  const [error, setError] = useState("")
  const terminals = device.openTerminals ?? []
  async function stop({ sessionId, owner }: OpenDeviceTerminal) {
    setStopping(true)
    setError("")
    try {
      onChange(await client.api<DeviceCatalog>("/devices/terminal/stop", { hostId: device.hostId, sessionId, owner }))
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    } finally { setStopping(false) }
  }
  if (!terminals.length) return null
  return <section className="space-y-2 text-sm">
    <h4>{device.status === "connected" ? "Running terminals" : "Last known terminals"}</h4>
    {terminals.map((terminal, index) => <div key={terminal.sessionId ?? index} className="flex items-center justify-between gap-2">
      <code className="wrap-anywhere text-xs">{terminal.directory} {terminal.sessionId?.slice(0, 8)}</code>
      {terminal.owner !== undefined && <Button size="xs" variant="outline" disabled={busy || stopping || device.status !== "connected"}
        onClick={() => void stop(terminal)}>Stop</Button>}
    </div>)}
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </section>
}
