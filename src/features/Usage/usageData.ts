import { accountDevice } from "@/shared/devices"
import type { UsageAccount } from "@/shared/usage"

const agents = [
  { id: "codex", name: "Codex" },
  { id: "claude", name: "Claude Code" },
  { id: "cursor", name: "Cursor" },
  { id: "antigravity", name: "Antigravity" },
] as const

const statusPreference = ["usage-auth", "read-error", "included-unavailable", "not-reported", "update-required", "dashboard", "checking", "ready"] as const
type VisibleUsageAccount = UsageAccount & { status: typeof statusPreference[number] }
export type AccountUsage = VisibleUsageAccount & { devices: Map<string, string> }

function isVisible(account: UsageAccount): account is VisibleUsageAccount {
  return account.status !== "sign-in" && account.status !== "unavailable"
}

export function groupUsage(accounts: UsageAccount[]) {
  return agents.flatMap(agent => {
    const matching = new Map<string, AccountUsage>()
    for (const account of accounts) {
      if (account.provider !== agent.id || !isVisible(account)) continue
      const key = account.accountKey ?? account.id
      const existing = matching.get(key)
      const devices = existing?.devices ?? new Map<string, string>()
      devices.set(accountDevice(account.id)?.hostId ?? "local", account.computer)
      if (!existing) matching.set(key, { ...account, devices })
      else if (statusPreference.indexOf(account.status) > statusPreference.indexOf(existing.status) ||
        (account.status === "ready" && existing.status === "ready" && (account.checkedAt ?? 0) > (existing.checkedAt ?? 0))) {
        matching.set(key, { ...account, devices })
      }
    }
    return matching.size ? [{ ...agent, accounts: [...matching.values()] }] : []
  })
}
export type AgentUsage = ReturnType<typeof groupUsage>[number]

export type UsageLevel = "ok" | "warning" | "low"
export const usageThresholds = { warning: 30, low: 15 }

/** Remaining allowance at or below `low` is low, and at or below `warning` is a warning. */
export function usageLevel(remaining: number, { warning, low } = usageThresholds): UsageLevel {
  return remaining <= low ? "low" : remaining <= warning ? "warning" : "ok"
}

/** Text and icon colors for each level; neutral until the allowance runs short. */
export const usageTone: Record<UsageLevel, string> = {
  ok: "text-muted-foreground",
  warning: "text-amber-700 dark:text-amber-500",
  low: "text-destructive",
}

/** Limits that apply to the selected model. Per-model groups, as Antigravity reports, narrow to the matching one. */
export function limitsForModel(account: UsageAccount, modelName = "") {
  const name = modelName.toLowerCase()
  const matching = account.limits.filter(limit => !limit.group || name.includes(limit.group.toLowerCase()))
  return matching.length ? matching : account.limits
}

const sameDay = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" })
const sameWeek = new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })
const later = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })

/** "Resets at 2:10 PM" today, "Resets Mon 11:30 AM" this week, otherwise the date. */
export function resetLabel(resetsAt?: number, resetDate?: string, now = Date.now()) {
  if (!resetsAt) return resetDate ? `Resets ${resetDate}` : undefined
  const today = new Date(now).setHours(0, 0, 0, 0), days = Math.floor((new Date(resetsAt).setHours(0, 0, 0, 0) - today) / 864e5)
  return days <= 0 ? `Resets at ${sameDay.format(resetsAt)}` : days < 7 ? `Resets ${sameWeek.format(resetsAt)}` : `Resets ${later.format(resetsAt)}`
}
