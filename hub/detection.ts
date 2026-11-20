import { accessSync, constants, realpathSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { delimiter, join, resolve } from "node:path"

export function codexBinary() {
  // An explicit override must never silently fall back to another installation.
  if (process.env.HELIOS_CODEX_BIN) return process.env.HELIOS_CODEX_BIN
  const candidates = [
    ...(process.env.PATH ?? "").split(delimiter).filter(Boolean).map(directory => join(directory, "codex")),
    join(homedir(), ".local/bin/codex"), "/opt/homebrew/bin/codex", "/usr/local/bin/codex",
    "/Applications/Codex.app/Contents/Resources/codex",
  ]
  for (const candidate of candidates) {
    try { accessSync(candidate, constants.X_OK); if (statSync(candidate).isFile()) return candidate } catch { /* try the next location */ }
  }
  return "codex"
}

export function codexHome() {
  const home = resolve(process.env.CODEX_HOME || join(homedir(), ".codex"))
  try {
    if (!statSync(home).isDirectory()) throw new Error("Codex home is not a directory")
    return realpathSync(home)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined
    throw error
  }
}
