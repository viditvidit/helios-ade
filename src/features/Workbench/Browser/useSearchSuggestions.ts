import { invoke, isTauri } from "@tauri-apps/api/core"
import { useEffect, useState } from "react"
import { usePreference } from "@/shared/PreferencesProvider"
import { resolveBrowserAddress } from "./browserAddress"

const none: string[] = []

/**
 * Search engine suggestions for typed text, when **Settings → Browser → Search suggestions** is on.
 * Private tabs, addresses, and a search engine of Addresses only never send what was typed.
 */
export function useSearchSuggestions(text: string, profile: string) {
  const enabled = usePreference(state => state.preferences.browserSearchSuggestions)
  const engine = usePreference(state => state.preferences.browserSearch)
  const [result, setResult] = useState<{ engine: string; query: string; list: string[] }>({ engine: "", query: "", list: none })
  const query = text.trim()
  const asks = isTauri() && enabled && engine !== "off" && profile !== "private" && query.length > 0 && query.length <= 200 && !isAddress(query)

  useEffect(() => {
    if (!asks) return
    let current = true
    // Wait for a pause in typing so each keystroke does not become a request.
    const timer = window.setTimeout(() => {
      void invoke<string[]>("browser_search_suggestions", { engine, query })
        .then(list => { if (current) setResult({ engine, query, list }) })
        .catch(() => { if (current) setResult({ engine, query, list: none }) })
    }, 200)
    return () => { current = false; window.clearTimeout(timer) }
  }, [asks, engine, query])

  return asks && result.engine === engine && result.query === query ? result.list : none
}

/**
 * Anything that may be an address stays on this computer, including incomplete addresses and ones the
 * browser refuses, such as an address with a username and password.
 */
function isAddress(value: string) {
  if (/:\/\/|@|^\/\//.test(value) || (!/\s/.test(value) && /[.:/]/.test(value))) return true
  try { resolveBrowserAddress(value, "off"); return true } catch { return false }
}
