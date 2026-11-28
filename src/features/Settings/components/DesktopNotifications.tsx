import { isPermissionGranted, requestPermission } from "@tauri-apps/plugin-notification"
import { useState } from "react"
import { Switch } from "@/components/ui/switch"
import { usePreferences } from "@/shared/PreferencesProvider"
import { SettingRow } from "./SettingRow"

const options = [
  ["notifyForInput", "Agent questions and approvals", "Notify when an agent needs your input and Helios is in the background."],
  ["notifyForReply", "Completed replies", "Notify when an agent reply is ready to review and Helios is in the background."],
] as const

export function DesktopNotifications() {
  const { preferences, update } = usePreferences()
  const [error, setError] = useState("")

  async function change(id: (typeof options)[number][0], enabled: boolean) {
    setError("")
    if (enabled) {
      try {
        if (!await isPermissionGranted() && await requestPermission() !== "granted") {
          setError("Allow Helios in your system notification settings to turn this on.")
          return
        }
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Couldn’t check notification permission.")
        return
      }
    }
    update({ [id]: enabled })
  }

  return <section className="flex flex-col gap-3" aria-labelledby="settings-notifications">
    <h3 id="settings-notifications" className="font-medium">Desktop notifications</h3>
    <div className="rounded-lg border bg-(--settings-surface)">
      {options.map(([id, label, description]) => <SettingRow key={id} id={id} title={label} description={description}>
        <Switch id={id} checked={preferences[id]} onCheckedChange={enabled => void change(id, enabled)} />
      </SettingRow>)}
    </div>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
  </section>
}
