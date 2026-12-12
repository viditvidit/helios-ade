import { invoke, isTauri } from "@tauri-apps/api/core"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { useEffect, useState } from "react"

export const isMacDesktop = isTauri() && navigator.platform.startsWith("Mac")

export function useMacPreference(command: "set_keep_awake" | "set_high_refresh_rate", enabled: boolean) {
  const [error, setError] = useState<string>()
  useEffect(() => {
    if (!isMacDesktop) return
    // Sleep prevention belongs to the process. Refresh rate belongs to each workspace webview.
    if (command === "set_keep_awake" && getCurrentWindow().label !== "main") return
    let current = true
    setError(undefined)
    void invoke(command, { enabled }).catch(reason => {
      if (current) setError(String(reason))
    })
    return () => { current = false }
  }, [command, enabled])
  return error
}
