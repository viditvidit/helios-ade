import { constants, existsSync } from "node:fs"
import { cp, mkdir, symlink } from "node:fs/promises"
import { join } from "node:path"
import { DatabaseSync, backup } from "node:sqlite"

/**
 * Gives Tauri dev its own hub data directory so it can run beside the packaged app, which owns `source`.
 * The first run copies the shared state; later runs leave the copy alone so the two apps then diverge.
 * Account homes and runtimes stay shared, so each sign-in has one set of credentials.
 */
export async function seedDevHub(source: string, target: string) {
  const state = join(source, "state-v2.sqlite")
  if (existsSync(join(target, "state-v2.sqlite")) || !existsSync(state)) return
  await mkdir(target, { recursive: true, mode: 0o700 })
  // The SQLite online backup is consistent even while the packaged hub is writing.
  const database = new DatabaseSync(state, { readOnly: true })
  try { await backup(database, join(target, "state-v2.sqlite"), { rate: 10_000 }) }
  finally { database.close() }
  // Content-addressed files are cloned (copy-on-write on APFS), so the copy costs almost no disk.
  for (const name of ["artifacts", "plugins", "app-logos"]) {
    if (existsSync(join(source, name))) await cp(join(source, name), join(target, name), { recursive: true, mode: constants.COPYFILE_FICLONE })
  }
  for (const name of ["accounts", "runtimes"]) {
    if (existsSync(join(source, name)) && !existsSync(join(target, name))) await symlink(join(source, name), join(target, name))
  }
}
