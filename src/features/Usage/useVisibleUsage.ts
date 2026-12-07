import { useEffect } from "react"
import type { UsageSnapshot, UsageSource } from "@/shared/usage"

export function useVisibleUsage(usage: UsageSource | undefined, visible: boolean, snapshot: UsageSnapshot | undefined) {
  useEffect(() => {
    if (visible) usage?.refreshStale()
  }, [usage, visible])

  useEffect(() => {
    if (!visible || !usage || snapshot?.refreshing) return
    const now = Date.now()
    const resets = snapshot?.accounts?.flatMap(account => account.limits
      .map(limit => limit.resetsAt)
      .filter((time): time is number => !!time && time > now && time > (account.checkedAt ?? 0))) ?? []
    if (!resets.length) return
    const delay = Math.min(...resets) - now
    if (delay > 2_147_483_647) return
    const timer = setTimeout(usage.refreshStale, delay + 100)
    return () => clearTimeout(timer)
  }, [usage, visible, snapshot])
}
