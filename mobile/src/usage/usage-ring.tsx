import { usageLevel, type UsageLevel } from "@helios/shared/usageData"
import Svg, { Circle } from "react-native-svg"
import type { ThemeColor } from "@/ui/icon"
import { useTheme } from "@/ui/theme"

/** Neutral until the allowance runs short. */
export const levelColor: Record<UsageLevel, ThemeColor> = { ok: "muted", warning: "attention", low: "destructive" }

const radius = 7
const circumference = 2 * Math.PI * radius

/** What is left of a limit. An empty track means there is no reading yet. */
export function UsageRing({ remaining, size = 20 }: { remaining?: number; size?: number }) {
  const color = useTheme()[levelColor[remaining === undefined ? "ok" : usageLevel(remaining)]]
  const left = Math.max(0, Math.min(100, remaining ?? 0))
  return (
    <Svg width={size} height={size} viewBox="0 0 18 18" fill="none">
      <Circle cx={9} cy={9} r={radius} stroke={color} strokeWidth={2.25} opacity={0.22} />
      {left > 0 && (
        <Circle cx={9} cy={9} r={radius} stroke={color} strokeWidth={2.25} strokeLinecap="round"
          strokeDasharray={circumference} strokeDashoffset={circumference * (1 - left / 100)} rotation={-90} origin="9, 9" />
      )}
    </Svg>
  )
}
