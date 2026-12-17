import type { StoredRun } from "./orchestrationStore.ts"
import type { TokenCounts } from "../src/shared/usage.ts"
import { record, records } from "./acp.ts"

function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
}

export function counts(raw: unknown, acp = false): TokenCounts | undefined {
  const { inputTokens, outputTokens: output, cachedInputTokens, cachedReadTokens, cachedWriteTokens, cacheWriteInputTokens, totalTokens } = record(raw)
  const cached = cachedReadTokens ?? cachedInputTokens ?? 0
  const written = cachedWriteTokens ?? cacheWriteInputTokens ?? 0
  if (!count(inputTokens) || !count(output) || !count(cached) || !count(written)) return
  // Claude reports cache traffic separately. Other adapters can include it in input.
  const input = acp && totalTokens === inputTokens + cached + written + output ? inputTokens + cached + written : inputTokens
  if (cached + written > input || !count(input + output) || (totalTokens != null && totalTokens !== input + output)) return
  return { input, output, cached, written }
}

export function addTokens(a: TokenCounts, b: TokenCounts): TokenCounts {
  return { input: a.input + b.input, output: a.output + b.output, cached: a.cached + b.cached, written: a.written + b.written }
}

// Codex repeats native-thread totals. Subtract the last reading, including across
// resumed turns. A newly linked thread's first report can include years of work.
export function recordCodexUsage(run: Pick<StoredRun, "codexTotal" | "dispatched" | "tokens">, usage: Record<string, unknown>) {
  const total = counts(usage.total)
  if (!total) return
  const prior = run.codexTotal
  run.codexTotal = total
  if (!run.dispatched) return
  let delta = counts(usage.last)
  if (prior) {
    const { input, output, cached, written } = total
    const diff = { input: input - prior.input, output: output - prior.output, cached: cached - prior.cached, written: written - prior.written }
    if (diff.output >= 0 && diff.cached >= 0 && diff.written >= 0 && diff.input >= diff.cached + diff.written) delta = diff
  }
  if (delta && delta.input + delta.output) run.tokens = run.tokens ? addTokens(run.tokens, delta) : delta
}

export function recordAcpUsage(run: StoredRun, result: Record<string, unknown>) {
  const tokens = counts(result.usage, true)
  if (!tokens || !tokens.input && !tokens.output) return
  run.tokens = run.tokens ? addTokens(run.tokens, tokens) : tokens
  if (run.turn.providerKind === "claude") {
    const models = records(record(record(result._meta).quota).model_usage)
    // The selected model may be an alias like "default". Use actual model counts when available.
    if (models.length) run.modelTokens = models.flatMap(({ model, token_count }) => {
      const tokens = counts(token_count, true)
      return typeof model === "string" && tokens ? [{ model, tokens }] : []
    })
  }
}

// Standard short-context USD per million input, output, cache read and short cache write tokens.
// https://developers.openai.com/api/docs/pricing.md and https://platform.claude.com/docs/en/about-claude/pricing
const rates = new Map<string, [number, number, number, number?]>([
  ["gpt-6.3-astra", [8, 40, .4, 10]], ["gpt-6.2-astra", [8, 40, .4, 10]],
  ["gpt-6.2-sol", [2, 10, .1, 2.5]], ["gpt-6.1-sol", [2, 10, .1, 2.5]],
  ["gpt-6.1-terra", [1, 5, .05, 1.25]], ["gpt-6-luna", [.1, .5, .01, .125]],
  ["gpt-6-astra", [10, 50, 1, 12.5]], ["gpt-6-sol", [2, 10, .2, 2.5]],
  ["gpt-5.6-sol", [5, 30, .5, 6.25]], ["gpt-5.6-terra", [2, 12, .2, 2.5]], ["gpt-5.6-luna", [.2, 1.2, .02, .25]],
  ["gpt-5.5", [5, 30, .5]], ["gpt-5.4", [2.5, 15, .25]], ["gpt-5.4-mini", [.75, 4.5, .075]],
  ["gpt-5.4-nano", [.2, 1.25, .02]], ["gpt-5.3-codex", [1.75, 14, .175]], ["gpt-5.2", [1.75, 14, .175]],
  ["claude-opus-5-5", [4, 20, .2, 5]], ["claude-sonnet-5-5", [2, 10, .1, 2.5]],
  ["claude-haiku-5-5", [.1, .5, .01, .125]],
  ["claude-fable-5-2", [8, 40, .2, 10]], ["claude-opus-5", [5, 25, .5, 6.25]],
  ["claude-sonnet-5", [2, 10, .2, 2.5]], ["claude-opus-4-8", [5, 25, .5, 6.25]],
  ["claude-opus-4-7", [5, 25, .5, 6.25]], ["claude-opus-4-6", [5, 25, .5, 6.25]],
  ["claude-sonnet-4-6", [3, 15, .3, 3.75]],
])

export function estimatedUsd(run: StoredRun, usage: Pick<StoredRun, "tokens" | "modelTokens"> = run) {
  if (!usage.tokens) return
  let cost = 0, total = 0
  for (const { model, tokens } of usage.modelTokens ?? [{ model: run.request.modelId.slice(run.accountId.length + 1), tokens: usage.tokens }]) {
    const rate = rates.get(model.replace(/\[1m\]$/, ""))
    const { input, output, cached, written } = tokens
    if (!rate || (written && !rate[3])) return
    cost += (input - cached - written) * rate[0] + output * rate[1] + cached * rate[2] + written * (rate[3] ?? 0)
    total += input + output
  }
  if (total === usage.tokens.input + usage.tokens.output) return cost / 1_000_000
}
