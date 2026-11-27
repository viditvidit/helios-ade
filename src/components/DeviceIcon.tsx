import { ComputerIcon, LaptopIcon, ServerStack01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import type { DeviceKind } from "@/shared/devices"
import { usePreferences } from "@/shared/PreferencesProvider"

const icons = { computer: ComputerIcon, laptop: LaptopIcon, server: ServerStack01Icon }

export function DeviceIcon({ computerId, kind = "computer", className, size }: {
  computerId?: string; kind?: DeviceKind; className?: string; size?: number
}) {
  const { preferences } = usePreferences()
  const chosen = computerId && preferences.deviceIcons[computerId]
  return <Icon icon={icons[chosen || kind] ?? icons.computer} className={className} size={size ?? 16} />
}
