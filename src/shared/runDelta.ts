import type { SavedTurn } from "./hub.ts"
import type { TranscriptPart } from "./runner.ts"
import { activeRun, type RunView } from "./runtime.ts"

export type Fields = { set?: Record<string, unknown>; unset?: string[] }
type PartChange = { index: number; part: TranscriptPart } | { index: number; append?: string } & Fields
export type RunDelta = Omit<RunView, "turn" | "commands"> & {
  base: number
  turnId: string
  turnDelta: Fields & { length: number; parts: PartChange[] }
  advertised?: true
}
export type WireRuntime = Omit<import("./runtime.ts").RuntimeView, "runs"> & { runs: (RunView | RunDelta)[] }

function applyFields<T extends object>(original: T, change: Fields): T {
  const result = { ...original, ...change.set }
  for (const key of change.unset ?? []) delete result[key as keyof T]
  return result
}

function expand({ base, turnId, turnDelta, advertised, ...run }: RunDelta, prior?: RunView): RunView {
  if (!prior?.turn || prior.sequence !== base || prior.turn.id !== turnId || run.sequence <= base) throw new Error("Missing turn base")
  const turn: SavedTurn = applyFields(prior.turn, turnDelta)
  const parts = prior.turn.parts
  if (turnDelta.parts.length || turnDelta.length !== parts.length) {
    turn.parts = parts.slice(0, turnDelta.length)
    for (const change of turnDelta.parts) {
      const { index } = change
      if (index < 0 || index > turn.parts.length || index >= turnDelta.length) throw new Error("Invalid part index")
      if ("part" in change) turn.parts[index] = change.part
      else {
        if (!parts[index]) throw new Error("Missing part base")
        const part = applyFields(parts[index], change)
        if (change.append) {
          if (part.type === "text") part.text += change.append
          else part.output += change.append
        }
        turn.parts[index] = part
      }
    }
    if (turn.parts.length !== turnDelta.length) throw new Error("Incomplete turn")
  }
  return advertised ? { ...run, commands: turn.commands, turn } : { ...run, turn }
}

// Each socket owns its bases. HTTP refreshes and action replies may advance the displayed run independently.
export class RunStream {
  private frame = 0
  private active = new Map<string, RunView>()

  read(runs: WireRuntime["runs"], frame?: number): RunView[] {
    if (frame !== undefined && frame !== ++this.frame) throw new Error("Missed runtime update")
    return runs.map(item => {
      if (frame === undefined && "base" in item) throw new Error("Unnumbered delta")
      const run = "base" in item ? expand(item, this.active.get(item.id)) : item
      if (frame !== undefined && activeRun(run.state)) this.active.set(run.id, run)
      else this.active.delete(run.id)
      return run
    })
  }
}
