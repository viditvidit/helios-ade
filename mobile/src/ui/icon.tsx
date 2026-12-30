import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react-native"
import { useTheme, type Theme } from "./theme"

export function Icon({ icon, size = 20, color = "foreground" }: { icon: IconSvgElement; size?: number; color?: keyof Theme }) {
  return <HugeiconsIcon icon={icon} size={size} color={useTheme()[color]} strokeWidth={1.7} />
}
