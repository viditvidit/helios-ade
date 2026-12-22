import { accessSync, constants, globSync, readFileSync, realpathSync, statSync } from "node:fs"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { homedir } from "node:os"
import { basename, delimiter, dirname, isAbsolute, join, resolve } from "node:path"
import { Codex, codexAtLeast } from "./codex.ts"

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
  const managed = join(home, ".helios/tools/codex-current")
  try { candidates.push(join(realpathSync(managed), "node_modules/.bin/codex")) } catch { /* no managed installation */ }
  const checks: Promise<{ binary: string; version: string } | undefined>[] = []
  let failure = "Codex was not found. Install Codex, then choose Detect again."
  for (const candidate of candidates) {
    try {
      accessSync(candidate, constants.X_OK)
      if (!statSync(candidate).isFile()) continue
      const canonical = realpathSync(candidate)
      if (seen.has(canonical)) continue
      seen.add(canonical)
    } catch { continue }
    checks.push(Codex.verify(candidate, 4000).then(version => ({ binary: candidate, version }), error => {
      failure = error instanceof Error ? error.message : String(error)
      return undefined
    }))
  }
  // Keep PATH precedence for ties, regardless of which verification finished first.
  let newest: { binary: string; version: string } | undefined
  for (const found of await Promise.all(checks)) {
    if (found && (!newest || !codexAtLeast(newest.version, found.version))) newest = found
  }
  if (newest) return newest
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

/**
 * A hub launched from Finder starts with a minimal PATH, so CLIs that run through `env node` or call other installed tools
 * fail. Adds the login shell's and the usual install folders to this process's PATH, after the folders it already has.
 */
export async function adoptLoginPath() {
  const paths = await executableDirectories()
  // Finder may have no node or npm for the managed Codex launcher.
  try { paths.push(...globSync(join(homedir(), ".nvm/versions/node/*/bin")).sort().reverse()) } catch { /* no nvm installation */ }
  process.env.PATH = [...new Set(paths)].join(delimiter)
}

/** An installed command on PATH, the usual install folders, or the login shell's PATH, for a hub launched from Finder. */
export async function findCommand(name: string) {
  return (await executableDirectories()).map(directory => join(directory, name)).find(candidate => {
    try { accessSync(candidate, constants.X_OK); return statSync(candidate).isFile() } catch { return false }
  })
}

/** The version of a Claude Code install, read from its package or its versioned file name; undefined when neither shows it. */
export function claudeVersion(path: string) {
  try {
    const real = realpathSync(path)
    for (let directory = dirname(real), depth = 0; depth < 4; directory = dirname(directory), depth++) {
      try {
        const info = JSON.parse(readFileSync(join(directory, "package.json"), "utf8"))
        if (info.name === "@anthropic-ai/claude-code" && typeof info.version === "string") return info.version
      } catch { /* keep looking upward */ }
    }
    return /\d+\.\d+\.\d+/.exec(basename(real))?.[0]
  } catch { return undefined }
}

/**
 * The user's newest installed Claude Code CLI, used to read its login without the adapter. Several installs can coexist,
 * and releases before 2.0 have no `auth status`, so an older one earlier on PATH must not win.
 */
export async function claudeCli() {
  const home = homedir()
  const candidates = [...(await executableDirectories()).map(directory => join(directory, "claude")), join(home, ".claude/local/claude")]
  try { candidates.push(...globSync(join(home, ".nvm/versions/node/*/bin/claude")).sort().reverse()) } catch { /* no nvm installation */ }
  const installed = [...new Set(candidates)].filter(candidate => {
    try { accessSync(candidate, constants.X_OK); return statSync(candidate).isFile() } catch { return false }
  }).map(path => ({ path, version: claudeVersion(path) })).filter(({ version }) => !version || Number.parseInt(version, 10) >= 2)
  // An install whose version isn't visible, such as the self-updating native one, keeps its place ahead of known versions.
  return installed.sort((a, b) => claudeRank(b.version) - claudeRank(a.version))[0]?.path
}

const claudeRank = (version?: string) => version ? version.split(".").reduce((total, part) => total * 1000 + (Number.parseInt(part, 10) || 0), 0) : Infinity
const bundledClaude = new Map<string, Promise<string | undefined>>()

/**
 * The user's Claude Code CLI when it is newer than the one bundled beside the adapter. Claude Code lists the models it
 * knows, so a newer CLI shows models released after the pinned adapter. Only a known, newer version wins, since the
 * adapter refuses a CLI older than it supports.
 */
export async function newerClaudeCli(adapter: string) {
  const cli = await claudeCli()
  const installed = cli && claudeVersion(cli)
  if (!installed) return undefined
  let bundledPath: string
  try { bundledPath = join(dirname(realpathSync(adapter)), "claude") } catch { return undefined }
  if (!bundledClaude.has(bundledPath)) bundledClaude.set(bundledPath, promisify(execFile)(bundledPath, ["--version"], { timeout: 10_000 })
    .then(({ stdout }) => /\d+\.\d+\.\d+/.exec(stdout)?.[0], () => undefined))
  const bundled = await bundledClaude.get(bundledPath)
  if (!bundled) bundledClaude.delete(bundledPath)
  return bundled && claudeRank(installed) > claudeRank(bundled) ? cli : undefined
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
