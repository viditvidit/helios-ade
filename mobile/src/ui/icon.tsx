import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react-native"
import { useTheme, type Theme } from "./theme"

/** The branch glyph used by the desktop workspace selector. */
export const workspaceBranchIcon: IconSvgElement = [
  ["path", { d: "M6 8v8m12-8a6 6 0 0 1-6 6H6", strokeLinecap: "round" }],
  ["circle", { cx: "6", cy: "5", r: "3" }],
  ["circle", { cx: "6", cy: "19", r: "3" }],
  ["circle", { cx: "18", cy: "5", r: "3" }],
]

export type ThemeColor = { [K in keyof Theme]: Theme[K] extends string ? K : never }[keyof Theme]

export function Icon({ icon, size = 20, color = "foreground" }: { icon: IconSvgElement; size?: number; color?: ThemeColor }) {
  return <HugeiconsIcon icon={icon} size={size} color={useTheme()[color]} strokeWidth={1.7} />
}
