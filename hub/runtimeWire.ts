import { delegationWait, type DelegationView } from "../src/shared/delegation.ts"
import { activeRun, type HubRunView, type HubRuntimeView, type RunView, type RuntimeSnapshot, type RuntimeView } from "../src/shared/runtime.ts"
import type { Fields, RunDelta } from "../src/shared/runDelta.ts"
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
export function wireRuntime<T>(value: T, delegations: () => DelegationView[], after: number | "live" = 0): T {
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
    const { turn, ...rest } = run
    const fileChanges = run.state === "completed" ? lightFileChanges(run) : []
    const meta = {
      replacesTurnId: turn.replacesTurnId, providerKind: turn.providerKind, continuationOf: turn.continuationOf, finishedAt: turn.finishedAt, reasoningEffort: turn.reasoningEffort,
      ...(fileChanges.length ? { fileChanges } : {}),
      ...(commands.get(`${run.threadId}|${run.participantId}|${run.nativeThreadId}`) === run.id ? { commands: turn.commands } : {}),
    }
    return snapshot && settled(run) && !waiting.has(run.id) ? { ...rest, ...meta } : { ...run, ...meta }
  })
  return { ...view, runs } as RuntimeView as T
}

/** Intern advertisements on both the run and any included turn without modifying shared turns. */
export function compactCommands(view: RuntimeView): RuntimeSnapshot {
  const commandSets: NonNullable<RuntimeSnapshot["commandSets"]> = []
  const indexes = new Map<string, number>()
  function compact<T extends Pick<RunView, "commands">>(value: T) {
    if (!value.commands) return value
    const { commands, ...rest } = value
    const key = JSON.stringify(commands)
    let commandSet = indexes.get(key)
    if (commandSet === undefined) {
      commandSet = commandSets.push(commands) - 1
      indexes.set(key, commandSet)
    }
    return { ...rest, commandSet }
  }
  const runs = view.runs.map(run => compact(run.turn?.commands ? { ...run, turn: compact(run.turn) } : run))
  return { ...view, runs, commandSets }
}

// Turn metadata (including steers) and tool details can mutate in place. Remember their
// wire values, keeping long text and output strings directly so unchanged output isn't re-encoded.
type Values = Record<string, unknown>
function remember(value: Values): Values {
  const result: Values = {}
  for (const [key, field] of Object.entries(value)) {
    if (field !== undefined) result[key] = typeof field === "object" ? JSON.stringify(field) : field
  }
  return result
}

function changes(old: Values, next: Values, source: Values): Fields {
  const fields: Fields = {}
  for (const key in next) if (next[key] !== old[key]) (fields.set ??= {})[key] = source[key]
  for (const key in old) if (!(key in next)) (fields.unset ??= []).push(key)
  return fields
}

type Sent = { sequence: number; fields: Values; parts: Values[] }

export class RunDeltas {
  private sent = new Map<string, Sent>()
  frame = 0

  encode(run: RunView): RunView | RunDelta {
    const prior = this.sent.get(run.id)
    if (!run.turn || (!prior && !activeRun(run.state))) return run
    const { turn, commands, ...header } = run
    const { parts, ...metadata } = turn
    const next = { sequence: run.sequence, fields: remember(metadata), parts: parts.map(remember) }
    if (activeRun(run.state)) this.sent.set(run.id, next)
    else this.sent.delete(run.id)
    if (!prior || prior.fields.id !== turn.id) return run

    const turnDelta: RunDelta["turnDelta"] = { ...changes(prior.fields, next.fields, metadata), length: parts.length, parts: [] }
    parts.forEach((part, index) => {
      const old = prior.parts[index]
      if (!old || old.type !== part.type) {
        turnDelta.parts.push({ index, part })
        return
      }
      const fields = changes(old, next.parts[index], part)
      if (!fields.set && !fields.unset) return
      const key = part.type === "text" ? "text" : "output"
      const before = old[key], after = fields.set?.[key]
      if (typeof before === "string" && typeof after === "string" && after.startsWith(before)) {
        delete fields.set![key]
        turnDelta.parts.push({ index, ...fields, append: after.slice(before.length) })
      } else turnDelta.parts.push({ index, ...fields })
    })
    // The desktop's latest-session commands always come from this turn.
    return { ...header, base: prior.sequence, turnId: turn.id, turnDelta, ...(commands && { advertised: true }) }
  }
}
