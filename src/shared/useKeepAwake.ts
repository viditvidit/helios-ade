import { invoke, isTauri } from "@tauri-apps/api/core"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { useEffect, useState } from "react"

export const supportsKeepAwake = isTauri() && navigator.platform.startsWith("Mac")

export function useKeepAwake(enabled: boolean) {
  const [error, setError] = useState<string>()
  useEffect(() => {
    // The main window stays alive while detached chats are open and receives their shared preferences.
    if (!supportsKeepAwake || getCurrentWindow().label !== "main") return
    let current = true
    setError(undefined)
    void invoke("set_keep_awake", { enabled }).catch(reason => {
      if (current) setError(String(reason))
    })
    return () => { current = false }
  }, [enabled])
  return error
}
