// The `helios` command in the user's terminal: a link to the launcher of the current background release.
import { existsSync, lstatSync, mkdirSync, readlinkSync, rmSync, symlinkSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

export const commandDir = () => join(homedir(), ".local/bin")

const linkAt = (path: string) => {
  const entry = lstatSync(path, { throwIfNoEntry: false })
  return entry && { target: entry.isSymbolicLink() ? readlinkSync(path) : undefined }
}

/** Links `helios` in a folder. `replace` also takes over a link to something else, but never a real file. */
export function linkCommand(dir: string, launcher: string, replace: boolean) {
  const path = join(dir, "helios")
  if (!existsSync(launcher)) throw new Error("Install the hub first.")
  const existing = linkAt(path)
  if (existing?.target === launcher) return path
  if (existing && !existing.target) throw new Error(`${path} already exists and is not a symlink.`)
  if (existing && !replace) throw new Error(`${path} already links to another command.`)
  mkdirSync(dir, { recursive: true })
  if (existing) rmSync(path, { force: true })
  symlinkSync(launcher, path)
  return path
}

/** Where the command is linked, if it points at this launcher. */
export function linkedCommand(launcher: string, dir = commandDir()) {
  const path = join(dir, "helios")
  return linkAt(path)?.target === launcher ? path : undefined
}
