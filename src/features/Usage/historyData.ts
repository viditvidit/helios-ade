import type { ProviderKind } from "@/shared/runtime"
import type { UsageRun } from "@/shared/usage"

export const ranges = ["24h", "7d", "30d", "90d"] as const
export type Range = typeof ranges[number]

function totals() {
  return { runs: 0, measured: 0, priced: 0, tokens: 0, cost: 0 }
}
export type Totals = ReturnType<typeof totals>

function add(sum: Totals, run: UsageRun) {
  sum.runs++
  if (run.tokens) {
    sum.measured++
    sum.tokens += run.tokens.input + run.tokens.output
  }
  if (run.estimatedUsd !== undefined) {
    sum.priced++
    sum.cost += run.estimatedUsd
  }
}

type Account = Totals & { key: string; name: string; provider: ProviderKind; computers: Map<string, string> }

export function summarizeUsage(runs: UsageRun[], range: Range, now: number, showRuns = false) {
  const hourly = range === "24h"
  const start = new Date(now)
  if (hourly) start.setTime(now - 86400_000)
  else {
    start.setHours(0, 0, 0, 0)
    start.setDate(start.getDate() + 1 - parseInt(range))
  }
  const selected = runs.filter(run => run.finishedAt >= start.getTime() && run.finishedAt <= now)
  const metric = showRuns || !selected.some(run => run.tokens) ? "runs" as const : "tokens" as const
  // Local calendar days can be 23 or 25 hours long.
  const buckets = Array.from({ length: parseInt(range) }, (_, i) => {
    const date = new Date(start)
    const time = hourly ? date.getTime() + i * 3600_000 : date.setDate(date.getDate() + i)
    return { time, value: 0, series: new Map<ProviderKind, number>() }
  })
  const latestFirst = [...buckets].reverse()
  const overall = totals()
  const accounts = new Map<string, Account>(), chats = new Set<string>()
  const providers = new Map<ProviderKind, Totals>()
  let input = 0
  for (const run of selected) {
    const { provider, threadId, tokens } = run
    chats.add(threadId)
    const key = provider + "/" + run.accountKey
    const account = accounts.get(key) ?? { ...totals(), key, provider, name: run.account, computers: new Map() }
    account.computers.set(run.computerId, run.computer)
    accounts.set(key, account)
    const agent = providers.get(provider) ?? totals()
    providers.set(provider, agent)
    for (const group of [overall, account, agent]) add(group, run)
    input += tokens?.input ?? 0
    const count = metric === "runs" ? 1 : tokens ? tokens.input + tokens.output : 0
    if (!count) continue
    const bucket = latestFirst.find(b => b.time <= run.finishedAt)!
    bucket.value += count
    bucket.series.set(provider, (bucket.series.get(provider) ?? 0) + count)
  }
  const busiest = buckets.reduce((best, b) => b.value > best.value ? b : best)
  return { ...overall, input, hourly, start, now, buckets, busiest, providers, metric, chatCount: chats.size,
    accounts: [...accounts.values()].sort((a, b) => b[metric] - a[metric] || b.runs - a.runs ||
      a.name.localeCompare(b.name) || a.key.localeCompare(b.key)),
  }
}

export type History = ReturnType<typeof summarizeUsage>
