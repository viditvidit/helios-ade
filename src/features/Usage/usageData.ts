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
