import { realpath } from "node:fs/promises"
import type { AccountView } from "../src/shared/runtime.ts"
import { record, string } from "./acp.ts"
import { claudeMessages } from "./claudeHistory.ts"
import { readCodexHistory } from "./codexHistory.ts"
import { codexIndex } from "./codexIndex.ts"
import type { StoredRun } from "./orchestrationStore.ts"
import { addTokens, counts, recordCodexUsage } from "./runUsage.ts"

type Usage = Pick<StoredRun, "tokens" | "modelTokens">

function codexCounts(value: unknown) {
  const raw = record(value)
  return { inputTokens: raw.input_tokens, outputTokens: raw.output_tokens, totalTokens: raw.total_tokens,
    cachedInputTokens: raw.cached_input_tokens, cacheWriteInputTokens: raw.cache_write_input_tokens }
}

async function codexUsage(home: string, path: string, runs: StoredRun[]) {
  const byTurn = new Map(runs.filter(r => r.nativeTurnId).map(r => [r.nativeTurnId, r]))
  const result = new Map<StoredRun, Usage>()
  const reading: Pick<StoredRun, "codexTotal" | "dispatched" | "tokens"> = {}
  let run: StoredRun | undefined
  const { lines } = await readCodexHistory(home, path)
  for await (const line of lines) {
    if (!/"(?:task_started|turn_context|token_count|task_complete|turn_aborted)"/.test(line)) continue
    const { type, payload } = JSON.parse(line)
    if (type === "turn_context" || (type === "event_msg" && payload.type === "task_started")) {
      run = byTurn.get(payload.turn_id)
    } else if (type === "event_msg" && payload.type === "token_count" && payload.info) {
      // Keep the baseline even for turns outside Helios and turns already counted live.
      reading.dispatched = !!run
      reading.tokens = run && result.get(run)?.tokens
      recordCodexUsage(reading, { total: codexCounts(payload.info.total_token_usage), last: codexCounts(payload.info.last_token_usage) })
      if (run && reading.tokens) result.set(run, { tokens: reading.tokens })
    } else if (type === "event_msg" && (payload.type === "task_complete" || payload.type === "turn_aborted")) {
      run = undefined
    }
  }
  return result
}

async function claudeUsage(home: string, nativeId: string, runs: StoredRun[]) {
  const result = new Map<StoredRun, Usage>()
  const seen = new Set<string>()
  const directory = runs[0].executionDirectory ?? runs[0].request.directory
  for await (const { row, message, modelId } of claudeMessages(home, directory, nativeId)) {
    const id = string(message.id)
    if (!id || seen.has(id)) continue
    const at = Date.parse(string(row.timestamp) ?? "")
    const run = runs.find(({ turn }) => turn.startedAt != null && turn.startedAt <= at && at <= turn.finishedAt!)
    if (!run) continue
    const raw = record(message.usage)
    const cached = raw.cache_read_input_tokens ?? 0, written = raw.cache_creation_input_tokens ?? 0
    if (typeof raw.input_tokens !== "number" || typeof cached !== "number" || typeof written !== "number") continue
    const tokens = counts({ inputTokens: raw.input_tokens + cached + written, outputTokens: raw.output_tokens,
      cachedReadTokens: cached, cachedWriteTokens: written })
    if (!tokens || !tokens.input && !tokens.output) continue
    seen.add(id)
    const usage = result.get(run) ?? {}
    usage.tokens = usage.tokens ? addTokens(usage.tokens, tokens) : tokens
    const models = usage.modelTokens ??= []
    const model = models.find(m => m.model === modelId)
    if (model) model.tokens = addTokens(model.tokens, tokens)
    else models.push({ model: modelId, tokens })
    result.set(run, usage)
  }
  return result
}

// Read each linked local session once per batch. Keep only counts in memory,
// separate from live run receipts and the native transcripts.
export async function recoverUsage(runs: StoredRun[], accounts: AccountView[], cache: WeakMap<StoredRun, Usage>) {
  for (const account of accounts) {
    const provider = account.providerKind
    if (provider !== "codex" && provider !== "claude") continue
    const sessions = new Map<string, StoredRun[]>()
    for (const run of runs) {
      if (run.accountId !== account.id || !run.nativeThreadId || run.tokens || cache.has(run) ||
          (run.runtimeHostId ?? run.hostId ?? "local") !== "local" || (run.turn.providerKind ?? "codex") !== provider) continue
      const group = sessions.get(run.nativeThreadId) ?? []
      group.push(run)
      sessions.set(run.nativeThreadId, group)
    }
    if (!sessions.size) continue
    const home = await realpath(account.home).catch(() => undefined)
    if (!home) continue
    const index = provider === "codex" ? await codexIndex(home).catch(() => undefined) : undefined
    const paths = new Map(index?.map(entry => [entry.candidate.nativeId, entry.path]))
    for (const [nativeId, group] of sessions) {
      const path = paths.get(nativeId)
      try {
        const usage = provider === "claude" ? await claudeUsage(home, nativeId, group)
          : path ? await codexUsage(home, path, group) : undefined
        for (const run of group) cache.set(run, usage?.get(run) ?? {})
      } catch { /* Missing or incomplete native history leaves the run unmeasured. */ }
    }
  }
}
