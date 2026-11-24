import { useEffect, useEffectEvent, useState } from "react"
import { Button } from "@/components/ui/button"
import { SettingRow } from "@/features/Settings/SettingRow"
import type { HubClient } from "./client"

type ReleaseStatus = {
  installation?: { state: "installing" | "installed" | "failed"; version?: string; error?: string }
  managed?: boolean
  checkError?: string
  installedVersion?: string
  latestVersion?: string
}

export function AntigravityUpdate({ client, hostId, revision, disabled, refresh }: {
  client: HubClient; hostId: string; revision: number; disabled: boolean; refresh: () => Promise<void>
}) {
  const [status, setStatus] = useState<ReleaseStatus>()
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const installed = status?.installedVersion ?? status?.installation?.version
  const current = Boolean(installed && status?.latestVersion && installed.localeCompare(status.latestVersion, "en", { numeric: true }) >= 0)
  const installing = status?.installation?.state === "installing"
  const refreshAccounts = useEffectEvent(() => { void refresh().catch(() => {}) })

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    let polling = false
    async function check() {
      try {
        const next = await client.api<ReleaseStatus>("/updates/antigravity", { hostId, action: "status", checkUpdate: !polling }, AbortSignal.any([controller.signal, AbortSignal.timeout(65_000)]))
        if (controller.signal.aborted) return
        if (polling) setStatus(previous => ({ ...next, latestVersion: previous?.latestVersion, checkError: previous?.checkError }))
        else setStatus(next)
        setError("")
        if (next.installation?.state === "installing") {
          polling = true
          timer = setTimeout(() => void check(), 2500)
        } else if ((attempt || polling) && next.installation?.state === "installed") refreshAccounts()
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause))
      }
    }
    void check()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [client, hostId, revision, attempt])

  async function install() {
    setPending(true); setError("")
    try {
      await client.api("/updates/antigravity", { hostId, action: "install" })
      setAttempt(value => value + 1)
      setStatus(previous => ({ ...previous, installation: { state: "installing" } }))
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setPending(false) }
  }
  if (status?.managed === false && !error) return null
  const description = error || status?.installation?.error || (installing ? "Installing…" : !status ? "Checking…" :
    [installed ? `Installed ${installed}` : "Managed CLI not installed", status.checkError || (current ? "Up to date" : status.latestVersion && `Available ${status.latestVersion}`)].filter(Boolean).join(" · "))
  return <SettingRow title="Managed Antigravity" description={description}>
    {status?.latestVersion && !current && <Button size="sm" variant="outline" disabled={disabled || pending || installing} onClick={() => void install()}>{installed ? "Update" : "Install"}</Button>}
  </SettingRow>
}
