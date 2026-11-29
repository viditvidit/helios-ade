import { accessSync, constants, globSync, realpathSync, statSync } from "node:fs"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { homedir } from "node:os"
import { delimiter, isAbsolute, join, resolve } from "node:path"
import { Codex } from "./codex.ts"

export async function codexBinary() {
  // An explicit override must never silently fall back to another installation.
  if (process.env.HELIOS_CODEX_BIN) {
    const binary = process.env.HELIOS_CODEX_BIN
    return { binary, version: await Codex.verify(binary, 4000) }
  }
  const home = homedir()
  const candidates = (await executableDirectories()).map(directory => join(directory, "codex"))
  try { candidates.push(...globSync(join(home, ".nvm/versions/node/*/bin/codex")).sort().reverse()) } catch { /* no nvm installation */ }
  for (const applications of ["/Applications", join(home, "Applications")]) {
    for (const bundle of ["Codex.app/Contents/Resources/codex", "ChatGPT.app/Contents/Resources/codex", "ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex"]) candidates.push(join(applications, bundle))
  }
  const seen = new Set<string>()
  const deadline = Date.now() + 12_000
  let failure = "Codex was not found. Install Codex, then choose Detect again."
  for (const candidate of candidates) {
    try {
      accessSync(candidate, constants.X_OK)
      if (!statSync(candidate).isFile()) continue
      const canonical = realpathSync(candidate)
      if (seen.has(canonical)) continue
      seen.add(canonical)
    } catch { continue }
    const remaining = deadline - Date.now()
    if (remaining <= 0) break
    try { return { binary: candidate, version: await Codex.verify(candidate, Math.min(remaining, 4000)) } }
    catch (error) { failure = error instanceof Error ? error.message : String(error) }
  }
  throw new Error(failure)
}

let loginPath: Promise<string[]> | undefined
/** Directories that may hold user-installed CLIs, including the login shell's PATH. */
async function executableDirectories() {
  const home = homedir()
  // Desktop launches may not inherit paths installed by shell startup files. Read them once per hub.
  loginPath ??= (async () => {
    try {
      const shell = process.env.SHELL || "/bin/sh"
      const { stdout } = await promisify(execFile)(shell, ["-lc", 'printf "\\nHELIOS_PATH=%s\\n" "$PATH"'], { timeout: 3000, killSignal: "SIGKILL", maxBuffer: 65536 })
      return stdout.split("\n").find(line => line.startsWith("HELIOS_PATH="))?.slice(12).split(delimiter) ?? []
    } catch { return [] /* Known install locations still work when shell startup fails. */ }
  })()
  return [
    ...(process.env.PATH ?? "").split(delimiter),
    join(home, ".local/bin"), join(home, ".bun/bin"), join(home, ".volta/bin"),
    "/opt/homebrew/bin", "/usr/local/bin", ...await loginPath,
  ].filter(isAbsolute)
}

/** An installed command on PATH, the usual install folders, or the login shell's PATH, for a hub launched from Finder. */
export async function findCommand(name: string) {
  return (await executableDirectories()).map(directory => join(directory, name)).find(candidate => {
    try { accessSync(candidate, constants.X_OK); return statSync(candidate).isFile() } catch { return false }
  })
}

/** The user's installed Claude Code CLI, used to read its login without the adapter. */
export async function claudeCli() {
  const home = homedir()
  const candidates = [...(await executableDirectories()).map(directory => join(directory, "claude")), join(home, ".claude/local/claude")]
  try { candidates.push(...globSync(join(home, ".nvm/versions/node/*/bin/claude")).sort().reverse()) } catch { /* no nvm installation */ }
  return candidates.find(candidate => {
    try { accessSync(candidate, constants.X_OK); return statSync(candidate).isFile() } catch { return false }
  })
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
