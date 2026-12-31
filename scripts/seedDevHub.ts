import { constants, existsSync } from "node:fs"
import { cp, lstat, mkdir, rename, rm, symlink } from "node:fs/promises"
import { join } from "node:path"
import { DatabaseSync, backup } from "node:sqlite"

const held = "Copied from the packaged app. Resume to send it."

/**
 * Gives Tauri dev its own hub data directory so it can run beside the packaged app, which owns `source`.
 * The first run copies the shared state; later runs leave the copy alone so the two apps then diverge.
 * Account homes and runtimes stay shared, so each sign-in and installed adapter has one copy.
 */
export async function seedDevHub(source: string, target: string) {
  await mkdir(target, { recursive: true, mode: 0o700 })
  await seedState(source, target)
  // Link even before the packaged app has installed anything, so an adapter installed by either app reaches both.
  for (const name of ["accounts", "runtimes"]) {
    await mkdir(join(source, name), { recursive: true, mode: 0o700 })
    if (!(await lstat(join(target, name)).catch(() => undefined))) await symlink(join(source, name), join(target, name))
  }
}

async function seedState(source: string, target: string) {
  const state = join(source, "state-v2.sqlite")
  const copy = join(target, "state-v2.sqlite")
  if (existsSync(copy) || !existsSync(state)) return
  const staged = `${copy}.seeding`
  await rm(staged, { force: true })
  // The SQLite online backup is consistent even while the packaged hub is writing.
  const database = new DatabaseSync(state, { readOnly: true })
  try { await backup(database, staged, { rate: 10_000 }) }
  finally { database.close() }
  // The packaged hub still owns any queued follow-up or delegation result, so the copy holds them until the user resumes them.
  const seeded = new DatabaseSync(staged)
  try {
    seeded.exec("PRAGMA journal_mode=DELETE")
    const tables = new Set(seeded.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => row.name))
    // A dev hub must opt in and pair independently of the packaged hub.
    if (tables.has("metadata")) seeded.exec("DELETE FROM metadata WHERE key='phone_address'")
    if (tables.has("phones")) seeded.exec("DELETE FROM phones")
    if (tables.has("phone_commands")) seeded.exec("DELETE FROM phone_commands")
    // A copied coordinator must never take back or resume messages that belong to the packaged hub's device.
    if (tables.has("queue_transfers")) seeded.exec(`DELETE FROM orchestration_queue WHERE state IN ('waiting','ready','held')
      AND id IN (SELECT id FROM queue_transfers WHERE phase<>'mac')`)
    if (tables.has("orchestration_queue")) seeded.prepare("UPDATE orchestration_queue SET state='held',reason=? WHERE state IN ('waiting','ready')").run(held)
    if (tables.has("delegations")) seeded.prepare("UPDATE delegations SET data=json_set(data,'$.continuation','held','$.continuationError',?) WHERE json_extract(data,'$.continuation')='ready'").run(held)
  } finally { seeded.close() }
  // Content-addressed files are cloned (copy-on-write on APFS) before publishing the DB copy so an interruption retries cleanly.
  for (const name of ["artifacts", "plugins", "app-logos"]) {
    if (existsSync(join(source, name))) await cp(join(source, name), join(target, name), { recursive: true, mode: constants.COPYFILE_FICLONE })
  }
  await rename(staged, copy)
}
