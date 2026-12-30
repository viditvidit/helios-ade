// Where a running hub can be found, and who owns its data directory.
// The hub writes these files; the CLI and the desktop only read them.
import { execFileSync } from "node:child_process"
import { randomBytes } from "node:crypto"
import { closeSync, openSync, readFileSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs"
import { join } from "node:path"

export type HubConnection = { token: string, port: number, pid: number, release: string, startedAt: number }
type HubLock = { pid: number, startedAt: number }

export const connectionPath = (dataDir: string) => join(dataDir, "connection.json")
export const lockPath = (dataDir: string) => join(dataDir, "hub.lock")

function readJson<T>(path: string): T | undefined {
  try { return JSON.parse(readFileSync(path, "utf8")) as T } catch { return undefined }
}

export function alive(pid: number) {
  try { process.kill(pid, 0); return true }
  catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM" }
}

/** Atomically replaces a 0600 JSON file, so readers never see a partial write. */
export function writePrivateJson(path: string, value: unknown) {
  writeFileSync(path + ".next", JSON.stringify(value), { mode: 0o600 })
  renameSync(path + ".next", path)
}

export function readConnection(dataDir: string) {
  const connection = readJson<HubConnection>(connectionPath(dataDir))
  return typeof connection?.token === "string" && Number.isInteger(connection.port) ? connection : undefined
}

/** Reuses the token of the last hub on this data directory, so clients keep working across restarts. */
export function hubToken(dataDir: string) {
  const token = readConnection(dataDir)?.token
  return token && token.length >= 32 ? token : randomBytes(32).toString("hex")
}

/** After a reboot, an unrelated process can have the pid saved in a lock. It started later than the lock was taken. */
function reusedPid(lock: HubLock) {
  try {
    const started = Date.parse(execFileSync("ps", ["-o", "lstart=", "-p", String(lock.pid)], { encoding: "utf8", env: { ...process.env, LC_ALL: "C" } }).trim())
    return started > lock.startedAt + 30_000
  } catch { return false }
}

/** The live hub holding this data directory, if any. */
export function lockOwner(dataDir: string) {
  const lock = readJson<HubLock>(lockPath(dataDir))
  return lock && Number.isInteger(lock.pid) && alive(lock.pid) && !reusedPid(lock) ? lock : undefined
}

/** Takes the data-directory lock for this process. A lock left by a dead process is taken over. */
export function acquireHubLock(dataDir: string, startedAt: number) {
  const path = lockPath(dataDir)
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(path, "wx", 0o600)
      writeSync(fd, JSON.stringify({ pid: process.pid, startedAt }))
      closeSync(fd)
      return
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
      const owner = lockOwner(dataDir)
      if (owner && owner.pid !== process.pid) throw new Error(`Another Helios hub (pid ${owner.pid}) is using ${dataDir}. Stop it before starting a new one.`)
      rmSync(path, { force: true })
    }
  }
  throw new Error(`Could not lock ${dataDir}.`)
}

/** Releases the lock only if this process still owns it. */
export function releaseHubLock(dataDir: string) {
  if (readJson<HubLock>(lockPath(dataDir))?.pid === process.pid) rmSync(lockPath(dataDir), { force: true })
}
