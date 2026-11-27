import { DeviceIcon } from "@/components/DeviceIcon"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { usePreferences } from "@/shared/PreferencesProvider"

const choices = ["default", "computer", "laptop", "server"] as const

export function DeviceIconPicker({ computerId, name }: { computerId: string; name: string }) {
  const { preferences, update } = usePreferences()
  return <Select value={preferences.deviceIcons[computerId] ?? "default"} onValueChange={value => {
    const choice = choices.find(option => option === value)
    if (!choice) return
    update(current => {
      const deviceIcons = { ...current.deviceIcons }
      if (choice === "default") delete deviceIcons[computerId]
      else deviceIcons[computerId] = choice
      return { deviceIcons }
    })
  }}>
    <SelectTrigger aria-label={`Device icon for ${name}`} size="sm"><SelectValue /></SelectTrigger>
    <SelectContent>{choices.map(choice => <SelectItem key={choice} value={choice}>
      {choice !== "default" && <DeviceIcon kind={choice} />}
      <span className="capitalize">{choice}</span>
    </SelectItem>)}</SelectContent>
  </Select>
}
