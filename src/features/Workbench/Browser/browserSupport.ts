import { invoke, isTauri } from "@tauri-apps/api/core"
import { useEffect, useState } from "react"

let supported: Promise<boolean> | undefined

/** Whether this computer can keep named browser profiles; otherwise every tab browses privately. */
export function useBrowserProfilesSupported() {
  const [value, setValue] = useState<boolean>()
  useEffect(() => {
    let current = true
    supported ??= isTauri() ? invoke<boolean>("browser_profiles_supported").catch(() => false) : Promise.resolve(false)
    void supported.then(result => { if (current) setValue(result) })
    return () => { current = false }
  }, [])
  return value
}
