import { useEffect, useRef, useSyncExternalStore } from "react"
import { groupUsage, usageLevel, resetLabel } from "@/features/Usage"
import { useWorkspacePreferences } from "@/shared/PreferencesProvider"
import { showToast } from "@/shared/toasts"
import type { UsageSource } from "@/shared/usage"

const noSubscribe = () => () => {}
const noSnapshot = () => undefined
const rank = { ok: 0, warning: 1, low: 2 } as const
const hour = 36e5

/**
 * Toasts once per limit window when an account's remaining allowance falls to the warning or low threshold.
 * A window is the limit plus its reset time, so the next window alerts again; recovering within a window re-arms it.
 */
export function useUsageAlerts(usage: UsageSource | undefined, openUsage: () => void) {
  const { preferences, update } = useWorkspacePreferences()
  const { usageAlerts, usageWarnAt, usageLowAt } = preferences
  const seenRef = useRef(preferences.usageAlertsSeen)
  seenRef.current = preferences.usageAlertsSeen
  const open = useRef(openUsage)
  open.current = openUsage
  const accounts = useSyncExternalStore(usage?.subscribe ?? noSubscribe, usage?.getSnapshot ?? noSnapshot)?.accounts

  useEffect(() => {
    if (!usageAlerts || !accounts) return
    const seen = { ...seenRef.current }
    let changed = false
    for (const agent of groupUsage(accounts)) for (const account of agent.accounts) {
      let worst: { limit: (typeof account.limits)[number]; level: "warning" | "low" } | undefined
      for (const limit of account.limits) {
        const key = `${account.accountKey ?? account.id}:${limit.id}:${limit.resetsAt ? Math.round(limit.resetsAt / hour) : account.resetDate ?? ""}`
        const level = usageLevel(limit.remaining, { warning: usageWarnAt, low: usageLowAt })
        const previous = seen[key] ?? 0
        if (rank[level] < previous) {
          if (rank[level]) seen[key] = rank[level] as 1 | 2
          else delete seen[key]
          changed = true
        } else if (rank[level] > previous) {
          seen[key] = rank[level] as 1 | 2
          changed = true
          if (level !== "ok" && (!worst || rank[level] > rank[worst.level] || (rank[level] === rank[worst.level] && limit.remaining < worst.limit.remaining))) worst = { limit, level }
        }
      }
      if (worst) {
        const { limit, level } = worst
        showToast({
          id: `usage:${account.accountKey ?? account.id}`, tone: level, persistent: level === "low",
          title: `${agent.name} ${limit.label.toLowerCase()}: ${Math.round(limit.remaining)}% left`,
          description: [account.name !== agent.name && account.name, resetLabel(limit.resetsAt, account.resetDate)].filter(Boolean).join(" · ") || undefined,
          actions: [{ label: "View usage", run: () => open.current() }],
        })
      }
    }
    if (changed) update({ usageAlertsSeen: Object.fromEntries(Object.entries(seen).slice(-200)) })
  }, [accounts, usageAlerts, usageWarnAt, usageLowAt, update])
}
