import { execFile } from "node:child_process"
import { promisify } from "node:util"
import type { UsageAccount, UsageLimit } from "../src/shared/usage.ts"
import { record } from "./acp.ts"

export const cursorBackend = "https://api2.cursor.sh"
export type CursorCli = { binary: string; cwd: string; env: NodeJS.ProcessEnv }
type Identity = { email: string; team: number }
export type CursorReport = Pick<UsageAccount, "status" | "limits" | "details" | "resetDate">

function identity(value: unknown): Identity {
  const { email, teamId } = record(value)
  if (typeof email !== "string" || !email.trim()) throw new Error("Cursor did not report the signed-in email.")
  const team = Number(teamId ?? 0)
  if (!Number.isSafeInteger(team) || team < 0) throw new Error("Cursor returned an invalid team.")
  return { email: email.trim().toLowerCase(), team }
}

export async function cursorCliIdentity(cli: CursorCli) {
  const { stdout } = await promisify(execFile)(cli.binary, ["status", "--format", "json"], {
    cwd: cli.cwd, env: cli.env, timeout: 7000, maxBuffer: 16384,
  })
  const status = JSON.parse(stdout)
  if (status.status !== "authenticated") throw new Error("Sign in to the Cursor CLI on this computer.")
  return identity(status.userInfo)
}

export function sameCursorAccount(left: Identity, right: Identity) {
  return left.email === right.email && left.team === right.team
}

export class CursorAuthorizationExpired extends Error {}

async function cursorRequest(path: string, token: string, signal: AbortSignal, team?: number) {
  const response = await fetch(cursorBackend + path, {
    method: "POST", redirect: "error", signal,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Connect-Protocol-Version": "1",
      "x-cursor-client-type": "cli", ...(team ? { "x-cursor-team-id": String(team) } : {}) },
    body: "{}",
  })
  if (response.status === 401) throw new CursorAuthorizationExpired()
  if (!response.ok) throw new Error("Cursor could not read subscription usage.")
  return record(await response.json())
}

export async function cursorAccessToken(key: string, signal: AbortSignal) {
  const { accessToken } = await cursorRequest("/auth/exchange_user_api_key", key, signal)
  if (typeof accessToken !== "string" || !accessToken) throw new Error("Cursor did not authorize the usage request.")
  return accessToken
}

export async function cursorQuotaIdentity(token: string, signal: AbortSignal, team: number) {
  return identity(await cursorRequest("/aiserver.v1.DashboardService/GetMe", token, signal, team))
}

export async function readCursorQuota(token: string, signal: AbortSignal, team?: number): Promise<CursorReport> {
  const [result, subscription] = await Promise.all([
    cursorRequest("/aiserver.v1.DashboardService/GetCurrentPeriodUsage", token, signal, team),
    cursorRequest("/aiserver.v1.DashboardService/GetPlanInfo", token, signal, team),
  ])
  const info = record(subscription.planInfo)
  const weekly = info.includedUsagePeriod === 2 || info.includedUsagePeriod === "WEEKLY" || info.includedUsagePeriod === "INCLUDED_USAGE_PERIOD_WEEKLY"
  const singleLimit = weekly || subscription.isMerged === true
  const plan = record(result.planUsage)
  const reset = Number(weekly ? info.includedUsageResetsAt : result.billingCycleEnd ?? info.billingCycleEnd)
  const limits: UsageLimit[] = []
  const resetsAt = reset > 0 && Number.isFinite(new Date(reset).getTime()) ? reset : undefined
  for (const [id, label, spendField, limitField] of [
    ["totalPercentUsed", weekly ? "Weekly limit" : "Overall", "includedSpend", "limit"],
    ["autoPercentUsed", "Cursor Models", "autoSpend", "autoLimit"],
    ["apiPercentUsed", "Other Models", "apiSpend", "apiLimit"],
  ]) {
    if (singleLimit && id !== "totalPercentUsed") continue
    const spent = plan[spendField]
    const limit = plan[limitField]
    const used = plan[id] ?? (!singleLimit && typeof spent === "number" && typeof limit === "number" && limit > 0 ? 100 * spent / limit : undefined)
    if (typeof used === "number" && Number.isFinite(used) && used >= 0) {
      // Cursor shows positive sub-percent usage as 1% and rounds the other unified readings.
      const displayed = singleLimit && used > 0 ? Math.max(1, Math.round(used)) : used
      limits.push({ id, label, remaining: Math.max(0, 100 - displayed), resetsAt })
    }
  }
  const details: NonNullable<CursorReport["details"]> = []
  const spend = record(result.spendLimitUsage)
  const used = spend.individualUsed
  const cap = spend.individualLimit
  if (typeof used === "number" && Number.isSafeInteger(used) && used >= 0) {
    const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })
    const usedAmount = usd.format(used / 100)
    const value = typeof cap === "number" && Number.isSafeInteger(cap) && cap > 0
      ? `${usedAmount} / ${usd.format(cap / 100)}` : usedAmount
    details.push({ label: "On-demand spend", value })
  }
  const status = singleLimit && !limits.length ? "included-unavailable" : limits.length || details.length ? "ready" : "not-reported"
  if (typeof info.planName === "string" && info.planName) details.unshift({ label: "Plan", value: info.planName })
  return { status, limits, details }
}
