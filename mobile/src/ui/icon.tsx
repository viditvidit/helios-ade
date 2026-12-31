import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react-native"
import { useTheme, type Theme } from "./theme"

export type ThemeColor = { [K in keyof Theme]: Theme[K] extends string ? K : never }[keyof Theme]

export function Icon({ icon, size = 20, color = "foreground" }: { icon: IconSvgElement; size?: number; color?: ThemeColor }) {
  return <HugeiconsIcon icon={icon} size={size} color={useTheme()[color]} strokeWidth={1.7} />
}
