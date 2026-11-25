import { invoke, isTauri } from "@tauri-apps/api/core"
import { useEffect, useState } from "react"

const changed = "helios-external-preview-preference"

export function useExternalPreviewPreference() {
  const [enabled, setEnabled] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    if (!isTauri()) return
    let mounted = true
    let updated = false
    const sync = (event: Event) => {
      updated = true
      setEnabled((event as CustomEvent<boolean>).detail)
    }
    window.addEventListener(changed, sync)
    void invoke<boolean>("browser_external_preference").then(enabled => {
      if (mounted && !updated) setEnabled(enabled)
    }).catch(() => {})
    return () => { mounted = false; window.removeEventListener(changed, sync) }
  }, [])

  async function save(enabled: boolean) {
    setError("")
    try {
      const saved = await invoke<boolean>("browser_external_preference", { enabled })
      window.dispatchEvent(new CustomEvent(changed, { detail: saved }))
    } catch (error) { setError(String(error)) }
  }

  return { enabled, save, error }
}
