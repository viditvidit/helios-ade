import { accountDevice } from "./devices.ts"
import type { UsageAccount, UsageLimit } from "./usage.ts"

const agents = [
  { id: "codex", name: "Codex" },
  { id: "claude", name: "Claude Code" },
  { id: "cursor", name: "Cursor" },
  { id: "antigravity", name: "Antigravity" },
] as const

const statusPreference = ["usage-auth", "read-error", "included-unavailable", "not-reported", "update-required", "dashboard", "checking", "ready"] as const
type VisibleUsageAccount = UsageAccount & { status: typeof statusPreference[number] }
export type AccountUsage = VisibleUsageAccount & { devices: Map<string, { computer: string; name: string }> }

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
      const hostId = accountDevice(account.id)?.hostId ?? "local"
      const devices = existing?.devices ?? new Map<string, { computer: string; name: string }>()
      devices.set(hostId, { computer: account.computer, name: account.name })
      const preferredName = hostId === "local" ? account.name : existing?.name ?? account.name
      if (!existing) matching.set(key, { ...account, name: preferredName, devices })
      else if (statusPreference.indexOf(account.status) > statusPreference.indexOf(existing.status) ||
        (account.status === "ready" && existing.status === "ready" && (account.checkedAt ?? 0) > (existing.checkedAt ?? 0))) {
        matching.set(key, { ...account, name: preferredName, devices })
      } else {
        matching.set(key, { ...existing, name: preferredName, devices })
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

/** Non-color status label for warning and low levels. */
export const usageLevelLabel: Record<UsageLevel, string | undefined> = {
  ok: undefined,
  warning: "Warning",
  low: "Low",
}

/** Compact window label for the composer dock (for example "5-hour limit" -> "5h", "Weekly limit" -> "Week"). */
export function shortLimitLabel(label: string) {
  const text = label.trim()
  const duration = /^(\d+)[- ]?(minute|hour|day)s?(?:\s+limit)?$/i.exec(text)
  if (duration) return `${duration[1]}${duration[2][0].toLowerCase()}`
  if (/^hourly(?:\s+limit)?$/i.test(text)) return "1h"
  if (/^daily(?:\s+limit)?$/i.test(text)) return "Day"
  if (/^weekly(?:\s+limit)?$/i.test(text)) return "Week"
  if (/^monthly(?:\s+limit)?$/i.test(text)) return "Month"
  const weeklyModel = /^weekly\s+(.+?)(?:\s+limit)?$/i.exec(text)
  if (weeklyModel) return `Week ${weeklyModel[1]}`
  if (/^cursor models$/i.test(text)) return "Cursor"
  if (/^other models$/i.test(text)) return "Other"
  if (/^(?:usage|primary)\s+limit$/i.test(text)) return "Usage"
  if (/^secondary\s+limit$/i.test(text)) return "Secondary"
  return text.replace(/\s+limit$/i, "") || text
}

/** Limits that apply to the selected model. Per-model groups, as Antigravity reports, narrow to the matching one. */
export function limitsForModel(account: UsageAccount, modelName = "") {
  const name = modelName.toLowerCase()
  const matching = account.limits.filter(limit => !limit.group || name.includes(limit.group.toLowerCase()))
  return matching.length ? matching : account.limits
}

/** The account with the latest reading for the subscription behind a model, which may be signed in on several computers. */
export function modelAccount(accounts: UsageAccount[] | undefined, modelId: string | undefined) {
  const id = modelId?.includes("/") ? modelId.split("/", 1)[0] : undefined
  const own = accounts?.find(account => account.id === id)
  const same = own?.accountKey ? accounts!.filter(account => account.accountKey === own.accountKey) : own ? [own] : []
  return same.filter(account => account.limits.length).sort((a, b) => (b.checkedAt ?? 0) - (a.checkedAt ?? 0))[0]
}

/** The limit that runs out first. */
export function tightestLimit(limits: UsageLimit[]): UsageLimit | undefined {
  return limits.length ? limits.reduce((least, limit) => limit.remaining < least.remaining ? limit : least) : undefined
}

export function percentLeft(remaining: number) {
  return Math.max(0, Math.min(100, Math.round(remaining)))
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
