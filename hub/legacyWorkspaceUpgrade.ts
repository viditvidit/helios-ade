import { chmodSync, existsSync, mkdtempSync, renameSync, rmSync } from "node:fs"
import { dirname, join } from "node:path"
import { DatabaseSync, sqliteSnapshot } from "./database.ts"
import { accountDevice } from "../src/shared/devices.ts"
import { activeRun, participantLabel, type ProviderKind, type RunRequest } from "../src/shared/runtime.ts"
import type { StoredRun } from "./orchestrationStore.ts"

const migration = "legacy_workspace_retired"
export class LegacyWorkspaceBlocked extends Error {}

function hasTable(db: DatabaseSync, table: string) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table))
}

export function assertLegacyWorkspaceIdle(db: DatabaseSync) {
  const has = (table: string) => hasTable(db, table)
  const rows = (table: "assignments" | "runs") => has(table) ? db.prepare(`SELECT id,data FROM ${table}`).all() : []
  const assignments = rows("assignments").map(row => JSON.parse(String(row.data)) as {
    id: string; state: string; workerId: string; workspace?: string; senderId?: string
  })
  const blocked = assignments.filter(row => ["preparing", "running", "cancelling", "integrating", "uncertain"].includes(row.state))
    .map(row => `Team assignment ${row.id}`)
  for (const row of rows("runs")) {
    const run = JSON.parse(String(row.data)) as StoredRun
    if ((run.assignmentId || (run.hostId && !run.runtimeHostId && run.hostId !== "local")) && activeRun(run.state)) blocked.push(`run ${row.id}`)
  }
  if (has("host_commands")) {
    for (const row of db.prepare("SELECT id FROM host_commands WHERE state='pending' AND json_extract(result,'$.hostId') IS NULL").all()) {
      blocked.push(`workspace operation ${row.id}`)
    }
  }
  if (has("host_terminals")) {
    for (const row of db.prepare("SELECT id FROM host_terminals WHERE state='active' AND host_id<>'local'").all()) {
      blocked.push(`SSH terminal ${row.id}`)
    }
  }
  if (blocked.length) throw new LegacyWorkspaceBlocked(`Finish, close, or reconcile these records in the previous Helios release before upgrading: ${blocked.join(", ")}`)
  return assignments
}

export function retireLegacyWorkspace(db: DatabaseSync, path: string, existing: boolean) {
  const has = (table: string) => hasTable(db, table)
  if (has("metadata") && db.prepare("SELECT 1 FROM metadata WHERE key=?").get(migration)) return
  const assignments = assertLegacyWorkspaceIdle(db)
  if (existing) snapshot(path)
  db.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE")
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS participants (
        id TEXT PRIMARY KEY,thread_id TEXT NOT NULL,name TEXT NOT NULL,account_id TEXT NOT NULL,
        model_id TEXT NOT NULL,native_id TEXT,cursor INTEGER NOT NULL DEFAULT 0,UNIQUE(account_id,native_id));
      ALTER TABLE participants ADD COLUMN retired INTEGER NOT NULL DEFAULT 0;
      CREATE TABLE IF NOT EXISTS device_workspaces (project_id TEXT NOT NULL,host_id TEXT NOT NULL,directory TEXT NOT NULL,PRIMARY KEY(project_id,host_id));`)
    if (has("workspace_locations")) db.exec("INSERT OR IGNORE INTO device_workspaces SELECT project_id,host_id,directory FROM workspace_locations")
    if (has("hosts")) db.exec(`UPDATE hosts SET data=json_remove(data,'$.executorPort','$.tokenFile',
      '$.executorRestartRequired','$.accountSource','$.codexVersion','$.requiredCodexVersion','$.updateRequired')`)
    if (has("native_sessions")) migrateNativeBindings(db)
    if (has("agent_accounts")) normalizeParticipantNames(db)
    const retire = db.prepare("UPDATE participants SET retired=1 WHERE id=?")
    for (const assignment of assignments) if (assignment.workspace && !assignment.senderId) retire.run(assignment.workerId)
    if (has("orchestration_queue")) {
      const hold = db.prepare("UPDATE orchestration_queue SET state='held',reason=? WHERE id=?")
      for (const row of db.prepare("SELECT id,request FROM orchestration_queue WHERE state IN ('waiting','ready','held')").all()) {
        const { request } = JSON.parse(String(row.request)) as { request: RunRequest }
        if (request.computerId && request.computerId !== "local" && !accountDevice(request.modelId.split("/")[0])) {
          hold.run("This follow-up used a retired executor. Send a new message with an account on the destination computer.", row.id)
        }
      }
    }
    if (db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok" || db.prepare("PRAGMA foreign_key_check").get()) {
      throw new Error("Legacy workspace upgrade failed SQLite integrity checks")
    }
    db.prepare("INSERT INTO metadata VALUES (?, 'complete')").run(migration)
    db.exec("COMMIT")
  } catch (error) { db.exec("ROLLBACK"); throw error }
}

function migrateNativeBindings(db: DatabaseSync) {
  for (const row of db.prepare(`SELECT n.* FROM native_sessions n JOIN threads t ON t.id=n.thread_id
    WHERE NOT EXISTS (SELECT 1 FROM participants p WHERE p.thread_id=n.thread_id)`).all()) {
    const run = db.prepare("SELECT data FROM runs WHERE thread_id=? ORDER BY rowid DESC LIMIT 1").get(row.thread_id)
    const model = run ? (JSON.parse(String(run.data)) as StoredRun).request.modelId : ""
    const id = `participant-${row.thread_id}`
    db.prepare("INSERT INTO participants(id,thread_id,name,account_id,model_id) VALUES (?,?,'Codex',?,?)")
      .run(id, row.thread_id, row.account_id, model)
    db.prepare("INSERT INTO orchestration_provider_threads VALUES (?,?,?,?)").run(id, row.thread_id, row.account_id, row.native_id)
  }
}

function normalizeParticipantNames(db: DatabaseSync) {
  const groups = new Map<string, { id: string; name: string; kind?: ProviderKind }[]>()
  for (const row of db.prepare("SELECT p.thread_id,p.id,p.name,a.kind FROM participants p LEFT JOIN agent_accounts a ON p.account_id=a.account_id").all()) {
    const threadId = String(row.thread_id)
    const members = groups.get(threadId) ?? []
    members.push({ id: String(row.id), name: String(row.name), kind: row.kind as ProviderKind | undefined })
    groups.set(threadId, members)
  }
  const rename = db.prepare("UPDATE participants SET name=? WHERE id=?")
  for (const members of groups.values()) {
    const usesAcp = (member: (typeof members)[number]) => member.kind === "cursor" || member.kind === "antigravity"
    const legacyCodex = members.some(member => member.name === "Codex" && usesAcp(member))
    const realCodex = members.some(member => member.name === "Codex" && !usesAcp(member))
    for (const member of members) {
      const name = legacyCodex && !realCodex && !usesAcp(member) && member.name === "Codex 2"
        ? "Codex" : participantLabel(member.name, member.kind)
      if (name !== member.name) rename.run(name, member.id)
    }
  }
}

function snapshot(path: string) {
  const backup = join(dirname(path), "state-before-legacy-workspace-upgrade.sqlite")
  if (existsSync(backup)) return
  const staging = mkdtempSync(join(dirname(path), ".legacy-upgrade-"))
  try {
    const copy = join(staging, "state.sqlite")
    sqliteSnapshot(path, copy)
    chmodSync(copy, 0o600)
    renameSync(copy, backup)
  } finally { rmSync(staging, { recursive: true, force: true }) }
}
