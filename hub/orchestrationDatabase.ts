import { createHash } from "node:crypto"
import { chmodSync, existsSync, mkdtempSync, renameSync, rmSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync, sqliteSnapshot } from "./database.ts"
import { OrchestrationStore } from "./orchestrationStore.ts"
import type { StoredRun } from "./orchestrationStore.ts"
import { itemParts } from "../src/shared/runtime.ts"
import type { SavedThread } from "../src/shared/hub.ts"
import { assertLegacyWorkspaceIdle, retireLegacyWorkspace } from "./legacyWorkspaceUpgrade.ts"

export function openOrchestrationDatabase(directory: string, artifact: (bytes: Buffer) => string) {
  const owner = new DatabaseSync(join(directory, "runtime-owner.sqlite"))
  try {
    owner.exec("CREATE TABLE IF NOT EXISTS owner(id INTEGER); BEGIN EXCLUSIVE;")
    const current = join(directory, "state-v2.sqlite")
    const existing = existsSync(current) || existsSync(join(directory, "state.sqlite"))
    if (!existsSync(current)) migrate(directory, current, artifact)
    const db = new DatabaseSync(current)
    try {
      retireLegacyWorkspace(db, current, existing)
      return { owner, db }
    } catch (error) { db.close(); throw error }
  } catch (error) { owner.close(); throw error }
}

function migrate(directory: string, current: string, artifact: (bytes: Buffer) => string) {
  const legacy = join(directory, "state.sqlite")
  const staging = mkdtempSync(join(directory, ".orchestration-"))
  const path = join(staging, "state.sqlite")
  try {
    if (existsSync(legacy)) sqliteSnapshot(legacy, path)
    const db = new DatabaseSync(path)
    try {
      if (existsSync(legacy)) assertLegacyWorkspaceIdle(db)
      db.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; BEGIN IMMEDIATE;")
      const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => String(row.name)))
      const preserved = ["projects", "threads", "runs", "participants", "imports", "device_admissions", "device_operations", "receipts"]
        .filter(table => tables.has(table))
      const counts = (names: string[]) => names.map(name => db.prepare(`SELECT count(*) AS rows FROM ${name}`).get()?.rows)
      const prior = JSON.stringify(counts(preserved))
      let legacyTurns = 0
      OrchestrationStore.schema(db)
      const projection = new OrchestrationStore(db, artifact)
      if (tables.has("run_events")) {
        const last = Number(db.prepare("SELECT COALESCE(MAX(sequence),0) AS sequence FROM run_events").get()?.sequence ?? 0)
        if (last) db.prepare("INSERT INTO orchestration_events VALUES (?,'legacy-cursor','',NULL,'migration.cursor',?,'{}')").run(last, Date.now())
      }
      const runs = tables.has("runs") ? db.prepare("SELECT data FROM runs ORDER BY rowid").all().map(row => JSON.parse(String(row.data)) as StoredRun) : []
      const runIds = new Set(runs.map(run => run.id))
      if (tables.has("threads")) for (const row of db.prepare("SELECT id,project_id,data FROM threads ORDER BY rowid").all()) {
        const thread = JSON.parse(String(row.data)) as SavedThread
        if (thread.id !== row.id || !Array.isArray(thread.turns)) throw new Error("Invalid legacy thread")
        const turns = thread.turns.filter(turn => !runIds.has(turn.id))
        legacyTurns += turns.length
        projection.writeThread({ ...thread, turns }, String(row.project_id))
      }
      if (tables.has("participants")) db.exec(`INSERT INTO orchestration_provider_threads
        SELECT id,thread_id,account_id,native_id FROM participants WHERE native_id IS NOT NULL`)
      for (const run of runs) {
        if (run.id !== run.turn.id) throw new Error("Invalid legacy run identity")
        run.items ??= []
        if (!run.runtimeHostId && !run.turn.parts.length && run.items.length) run.turn.parts = itemParts(run.items)
        projection.saveRun(run, { method: "migration.run" })
        projection.writeReceipt(run, createHash("sha256").update(JSON.stringify(run.request)).digest("hex"))
      }
      if (JSON.stringify(counts(preserved)) !== prior ||
        Number(db.prepare("SELECT count(*) AS rows FROM orchestration_turns WHERE run_id IS NOT NULL").get()?.rows) !== runs.length ||
        Number(db.prepare("SELECT count(*) AS rows FROM orchestration_turns WHERE run_id IS NULL").get()?.rows) !== legacyTurns) {
        throw new Error("SQLite migration record counts differ")
      }
      if (db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok" || db.prepare("PRAGMA foreign_key_check").all().length) {
        throw new Error("SQLite migration failed integrity checks")
      }
      db.exec("COMMIT")
    } finally { db.close() }
    chmodSync(path, 0o600)
    renameSync(path, current)
  } finally { rmSync(staging, { recursive: true, force: true }) }
}
