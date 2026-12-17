import { delegationWait, type DelegationView } from "../src/shared/delegation.ts"
import { activeRun, type HubRunView, type HubRuntimeView, type RunView, type RuntimeView } from "../src/shared/runtime.ts"
import { turnFileChanges } from "../src/shared/turnFileChanges.ts"
import { turnForFileSummary } from "./orchestrationStore.ts"

type LightFiles = NonNullable<RunView["fileChanges"]>
// Diffing a completed turn's edits is costly and its transcript is final, so reuse the result until the run's sequence advances.
// Keyed on the turn object (shared across runtime.view() calls) so entries are collected once a run is dropped.
const fileChangeCache = new WeakMap<HubRunView["turn"], { sequence: number; files: LightFiles }>()

function lightFileChanges(run: HubRunView): LightFiles {
  const cached = fileChangeCache.get(run.turn)
  if (cached?.sequence === run.sequence) return cached.files
  const files = turnFileChanges(turnForFileSummary(run.turn), run.executionDirectory ?? run.projectDirectory).map(({ patches: _patches, ...file }) => file)
  fileChangeCache.set(run.turn, { sequence: run.sequence, files })
  return files
}

/**
 * Shapes a runtime view for the desktop. Every run gets the few turn fields the desktop reads outside the transcript.
 * A full snapshot (`after` 0) leaves out the turn of settled runs, since their transcripts load with the chat history.
 * Deltas keep it, so a run that settles while the desktop is connected still reaches its open chat once.
 * The turn stays for unfinished runs, runs with an unanswered approval or question, and runs a delegation is still waiting on.
 */
export function wireRuntime<T>(value: T, delegations: () => DelegationView[], after = 0): T {
  const view = value as unknown as Partial<HubRuntimeView> | null
  if (!view || !Array.isArray(view.runs) || !Array.isArray(view.approvals)) return value
  const snapshot = after === 0
  const settled = (run: HubRunView) => !activeRun(run.state) && !view.approvals!.some(approval => approval.runId === run.id)
  const waiting = snapshot && view.runs.some(settled)
    ? new Set(delegations().filter(task => delegationWait(task)).flatMap(task => [task.id, task.parentRunId])) : new Set<string>()
  // Slash commands are read from the latest run of a native session, so only that run carries them.
  const commands = new Map<string, string>()
  for (const run of view.runs) if (run.turn.commands !== undefined) commands.set(`${run.threadId}|${run.participantId}|${run.nativeThreadId}`, run.id)
  const runs = view.runs.map((run): RunView => {
    const { turn, tokens: _tokens, modelTokens: _models, ...rest } = run
    const fileChanges = run.state === "completed" ? lightFileChanges(run) : []
    const meta = {
      replacesTurnId: turn.replacesTurnId, providerKind: turn.providerKind, continuationOf: turn.continuationOf, finishedAt: turn.finishedAt, reasoningEffort: turn.reasoningEffort,
      ...(fileChanges.length ? { fileChanges } : {}),
      ...(commands.get(`${run.threadId}|${run.participantId}|${run.nativeThreadId}`) === run.id ? { commands: turn.commands } : {}),
    }
    return snapshot && settled(run) && !waiting.has(run.id) ? { ...rest, ...meta } : { ...rest, turn, ...meta }
  })
  return { ...view, runs } as RuntimeView as T
}
