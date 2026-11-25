import type { DatabaseSync } from "./database.ts"
import type { TranscriptPart } from "../src/shared/runner.ts"
import { steerPosition, type RunSteer } from "../src/shared/runtime.ts"

type Projection = {
  artifact?: string
  cause?: string
  changes?: {
    metadata?: { steers?: RunSteer[] }
    parts: { position: number; part?: TranscriptPart | null; append?: string }[]
  }
}

type ReadArtifact = (hash: string) => Buffer

function* projections(db: DatabaseSync, runId: string, readArtifact: ReadArtifact) {
  const events = db.prepare(`SELECT sequence,payload FROM orchestration_events
    WHERE run_id=? AND event_type='run.projected' AND sequence>? ORDER BY sequence LIMIT 64`)
  let sequence = 0
  while (true) {
    const rows = events.all(runId, sequence)
    if (!rows.length) return
    for (const row of rows) {
      sequence = Number(row.sequence)
      let event: Projection = JSON.parse(String(row.payload))
      if (event.artifact) {
        try { event = JSON.parse(readArtifact(event.artifact).toString()) }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") return
          throw error
        }
      }
      yield event
    }
  }
}

// Older runs saved the steer and transcript deltas in the same ordered event log.
export function recoverSteerPositions(db: DatabaseSync, runId: string, steers: RunSteer[], readArtifact: ReadArtifact) {
  const missing = new Map(steers.filter(steer => !steer.position).map(steer => [steer.id, steer]))
  if (!missing.size) return false
  const parts: TranscriptPart[] = []
  let restored = false
  for (const event of projections(db, runId, readArtifact)) {
    for (const change of event.changes?.parts ?? []) {
      const previous = parts[change.position]
      if (change.part) parts[change.position] = change.part
      else if (change.part === null) parts.length = Math.min(parts.length, change.position)
      else if (previous?.type === "text" && change.append !== undefined) previous.text += change.append
    }
    for (const recorded of event.changes?.metadata?.steers ?? []) {
      const steer = missing.get(recorded.id)
      if (!steer) continue
      // An imported snapshot alone doesn't tell us when its steers arrived.
      if (recorded.position || event.cause !== "migration.run") {
        steer.position = recorded.position ?? steerPosition(parts)
        restored = true
      }
      missing.delete(steer.id)
    }
    if (!missing.size) break
  }
  return restored
}

export function restoreSteerPositions(db: DatabaseSync, readArtifact: ReadArtifact) {
  const turns = db.prepare(`SELECT run_id,data FROM orchestration_turns WHERE run_id IS NOT NULL
    AND EXISTS (SELECT 1 FROM json_each(data,'$.steers') WHERE json_extract(value,'$.position') IS NULL)`).all()
  const save = db.prepare("UPDATE orchestration_turns SET data=json_set(data,'$.steers',json(?)) WHERE run_id=?")
  for (const turn of turns) {
    const { steers } = JSON.parse(String(turn.data)) as { steers: RunSteer[] }
    if (recoverSteerPositions(db, String(turn.run_id), steers, readArtifact)) save.run(JSON.stringify(steers), turn.run_id)
  }
}
