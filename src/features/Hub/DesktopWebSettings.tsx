import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import type { DesktopState } from "@/features/Sessions"
import { SettingRow } from "@/features/Settings"
import { usePreference, useReadPreferences, type Preferences } from "@/shared/PreferencesProvider"
import type { HubClient } from "./client"

function webPreferences(preferences: Preferences) {
  // Keep local timers, read receipts and workbench history with the window that owns them.
  const { expiresAt, readReplies, usageAlertsSeen, chatGitWork, chatLifecycle, chatContextVisible, sideChatComputers, ...settings } = preferences
  return settings
}

// The terminal can launch a tab after the desktop window has closed.
export function DesktopWebPreferences({ client }: { client: HubClient }) {
  const preferences = usePreference(state => state.preferences)
  useEffect(() => {
    const timer = setTimeout(() => {
      void client.api("/desktop/preferences", webPreferences(preferences)).catch(error => console.warn("Could not save Local Web preferences", error))
    }, 250)
    return () => clearTimeout(timer)
  }, [client, preferences])
  return null
}

export function DesktopWebSettings({ client, state }: { client: HubClient; state: DesktopState }) {
  const preferences = useReadPreferences()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [manual, setManual] = useState<{ url: string; code: string }>()
  useEffect(() => {
    if (!manual) return
    const timer = setTimeout(() => setManual(undefined), 120_000)
    return () => clearTimeout(timer)
  }, [manual])

  async function launch(open: boolean) {
    setBusy(true)
    setError("")
    setManual(undefined)
    try {
      const project = state.projects.find(item => item.id === state.projectId)
      await client.api("/desktop/preferences", webPreferences(preferences()))
      const result = await client.api<{ url: string; code?: string }>("/web/launch", {
        open, projectId: project?.id, chatId: state.draftProjectId ? undefined : project?.active,
      })
      if (result.code) setManual({ url: result.url, code: result.code })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open Local Web.")
    } finally { setBusy(false) }
  }

  return <SettingRow id="open-local-web" title="Local Web" description="Use the same projects and chats in a browser on this computer.">
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" disabled={busy} onClick={() => void launch(false)}>Get code</Button>
        <Button id="open-local-web" variant="outline" disabled={busy} onClick={() => void launch(true)}>Open in browser</Button>
      </div>
      {manual && <p role="status" className="select-text text-right text-sm">Open {manual.url} and enter <strong className="font-mono tracking-wider">{manual.code}</strong> within two minutes.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  </SettingRow>
}
