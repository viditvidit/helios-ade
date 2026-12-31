import type { UsageLevel } from "@/shared/usageData"

/** Text and icon colors for each level; neutral until the allowance runs short. */
export const usageTone: Record<UsageLevel, string> = {
  ok: "text-muted-foreground",
  warning: "text-[color:color-mix(in_srgb,var(--attention)_80%,var(--foreground))]",
  low: "text-destructive",
}
