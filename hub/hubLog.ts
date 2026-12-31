import { copyFileSync, statSync, truncateSync } from "node:fs"

const limit = 5 * 1024 * 1024

/** Keeps one previous log. launchd holds the file open for appending, so it is emptied in place rather than renamed. */
export function rotateLog(log: string) {
  if ((statSync(log, { throwIfNoEntry: false })?.size ?? 0) <= limit) return
  copyFileSync(log, log + ".1")
  truncateSync(log)
}
