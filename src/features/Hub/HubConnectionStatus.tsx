import { useCallback, useEffect, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { HubClient } from "./client"

export function HubConnectionStatus({ client }: { client?: HubClient }) {
  const [status, setStatus] = useState<{ state: "checking" | "connected" | "unavailable"; error?: string }>({ state: "checking" })
  const check = useCallback(async (signal?: AbortSignal) => {
    if (!client) return
    setStatus({ state: "checking" })
    try {
      const timeout = AbortSignal.timeout(15_000)
      await client.api("/device/health", undefined, signal ? AbortSignal.any([signal, timeout]) : timeout)
      if (!signal?.aborted) setStatus({ state: "connected" })
    } catch (error) {
      if (!signal?.aborted) setStatus({ state: "unavailable", error: String(error) })
    }
  }, [client])
  useEffect(() => {
    const controller = new AbortController()
    void check(controller.signal)
    return () => controller.abort()
  }, [check])

  if (!client) return <Badge variant="neutral">Device storage</Badge>
  return <div className="flex flex-wrap items-center gap-2" aria-live="polite">
    <Badge variant={status.state === "connected" ? "success" : status.state === "unavailable" ? "error" : "neutral"}>
      {status.state === "connected" ? "Connected" : status.state === "unavailable" ? "Unavailable" : "Checking…"}
    </Badge>
    <Button size="sm" variant="outline" disabled={status.state === "checking"} onClick={() => void check()}>Check connection</Button>
    {status.error && <span role="alert" className="text-xs text-destructive">{status.error}</span>}
  </div>
}
