import { useEffect, useState } from "react"
import { Switch } from "@/components/ui/switch"
import { SettingRow } from "@/features/Settings"
import type { SimulatorHostCapabilities } from "@/shared/simulator"
import type { HubClient } from "../client"

export function SimulatorDeviceSetting({ client }: { client: HubClient }) {
  const [host, setHost] = useState<SimulatorHostCapabilities>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    let live = true
    void client.simulator.list("local").then(hosts => {
      if (live) setHost(hosts[0])
    }).catch(cause => {
      if (live) setError(cause instanceof Error ? cause.message : String(cause))
    })
    return () => { live = false }
  }, [client])

  async function toggle(enabled: boolean) {
    setBusy(true)
    setError("")
    try {
      setHost(await client.simulator.setEnabled(enabled, "local"))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const summary = host
    ? [
        host.ios.available ? `iOS: ${host.ios.details?.[0] ?? "Ready"}` : `iOS: ${host.ios.reason ?? "Unavailable"}`,
        host.android.available ? `Android: ${host.android.details?.[0] ?? "Ready"}` : `Android: ${host.android.reason ?? "Unavailable"}`,
      ].join(" · ")
    : "Checking available simulators…"

  return <SettingRow id="use-simulators" title="Use simulators" description={error || summary}>
    <Switch id="use-simulators" checked={Boolean(host?.enabled)} disabled={!host || busy}
      className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      onCheckedChange={checked => void toggle(checked)} />
  </SettingRow>
}
