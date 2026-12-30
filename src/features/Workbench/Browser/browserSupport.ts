import { invoke, isTauri } from "@tauri-apps/api/core"
import { useEffect, useState } from "react"

let supported: Promise<boolean> | undefined
let resolved: boolean | undefined

function probe() {
  if (supported) return supported
  supported = (isTauri() ? invoke<boolean>("browser_profiles_supported").catch(() => false) : Promise.resolve(false))
    .then(value => { resolved = value; return value })
  return supported
}

// Start the one-time capability check at app load so opening the first browser tab doesn't wait on IPC.
if (typeof window !== "undefined") void probe()

/** Whether this computer can keep named browser profiles; otherwise every tab browses privately. */
export function useBrowserProfilesSupported() {
  const [value, setValue] = useState<boolean | undefined>(() => resolved)
  useEffect(() => {
    if (resolved !== undefined) { setValue(resolved); return }
    let current = true
    void probe().then(result => { if (current) setValue(result) })
    return () => { current = false }
  }, [])
  return value
}
