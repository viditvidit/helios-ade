import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { promisify } from "node:util"
import { fileURLToPath } from "node:url"
import { record, records, string } from "./acp.ts"
import type { CodexAccountRead } from "./codex.ts"
import type { UsageAccount, UsageLimit } from "../src/shared/usage.ts"

export function codexUsageAccountKey(auth: CodexAccountRead, workspaceId = auth.workspaceRouting?.chatgptAccountId) {
  const user = auth.userId?.trim() || auth.account?.email?.trim().toLowerCase()
  const workspace = workspaceId?.trim()
  if (auth.account?.type !== "chatgpt" || !user || !workspace) return undefined
  return createHash("sha256").update(JSON.stringify([user, workspace])).digest("hex")
}

function positiveTime(value: number) {
  return Number.isFinite(value) && value > 0 && value <= 8.64e15 ? value : undefined
}

function windowLabel(minutes: unknown) {
  if (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes <= 0) return "Usage limit"
  if (minutes === 10_080) return "Weekly limit"
  if (minutes % 1_440 === 0) return `${minutes / 1_440}-day limit`
  if (minutes % 60 === 0) return `${minutes / 60}-hour limit`
  return `${minutes}-minute limit`
}

export function codexUsageLimits(value: unknown): UsageLimit[] {
  const reply = record(value)
  const defaultBucket = record(reply.rateLimits)
  const buckets = Object.entries(record(reply.rateLimitsByLimitId))
  if (!buckets.some(([id]) => id === (defaultBucket.limitId ?? "codex")) && Object.keys(defaultBucket).length) {
    buckets.unshift([string(defaultBucket.limitId) ?? "codex", defaultBucket])
  }
  return buckets.flatMap(([id, value]) => {
    const bucket = record(value)
    const group = string(bucket.limitName)?.trim() || (id === "codex" ? undefined : id)
    return (["primary", "secondary"] as const).flatMap(key => {
      const window = record(bucket[key])
      const used = window.usedPercent
      if (typeof used !== "number" || !Number.isFinite(used) || used < 0) return []
      return [{
        id: `${id}:${key}`, group,
        label: window.windowDurationMins == null && key === "secondary" ? "Secondary limit" : windowLabel(window.windowDurationMins),
        remaining: Math.max(0, 100 - used),
        resetsAt: typeof window.resetsAt === "number" ? positiveTime(window.resetsAt * 1000) : undefined,
      }]
    })
  })
}

export function supportsAntigravityUsage(version: string) {
  const match = /(?:^|\s)v?(\d+)\.(\d+)\.(\d+)\b/.exec(version)
  if (!match) return false
  const [, major, minor, patch] = match.map(Number)
  return major > 1 || (major === 1 && (minor > 1 || (minor === 1 && patch >= 11)))
}

export async function antigravityUsageLimits({ binary, cwd, env }: { binary: string; cwd: string; env: NodeJS.ProcessEnv }): Promise<UsageLimit[]> {
  const { stdout } = await promisify(execFile)(binary, ["--print", "/usage", "--output-format", "json", "--print-timeout", "12s"], {
    cwd, env, timeout: 14_000, killSignal: "SIGKILL", maxBuffer: 256_000,
  })
  const reply = record(JSON.parse(stdout))
  if (reply.status !== "SUCCESS" || reply.num_turns !== 0) throw new Error("Antigravity did not return a quota report")
  return records(record(record(reply.command).data).groups).flatMap((group, groupIndex) => {
    const name = string(group.name)?.trim()
    return records(group.buckets).flatMap((bucket, index) => {
      const fraction = bucket.remaining_fraction
      if (bucket.disabled === true || typeof fraction !== "number" || !Number.isFinite(fraction) || fraction < 0 || fraction > 1) return []
      const id = string(bucket.id) ?? string(bucket.bucket_id) ?? String(index)
      const window = string(bucket.window) ?? id
      const label = /5[-_ ]?(?:hour|h)(?:\b|_)/i.test(window) ? "5-hour limit" : /week/i.test(window) ? "Weekly limit" : string(bucket.window) ?? "Usage limit"
      const reset = string(bucket.reset_time)
      return [{ id: `${groupIndex}:${id}`, group: name, label, remaining: fraction * 100, resetsAt: reset ? positiveTime(Date.parse(reset)) : undefined }]
    })
  })
}

export async function cursorUsage({ binary, cwd, env }: { binary: string; cwd: string; env: NodeJS.ProcessEnv }) {
  const script = fileURLToPath(new URL("./cursor_usage.py", import.meta.url))
  const { stdout } = await promisify(execFile)("python3", [script, binary], { cwd, env, timeout: 18_000, maxBuffer: 16_384 })
  return JSON.parse(stdout) as Pick<UsageAccount, "status" | "limits" | "resetDate" | "details">
}
