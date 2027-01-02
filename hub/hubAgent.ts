import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { commandDir, linkCommand } from "./hubCommand.ts"
import { alive, lockOwner, readConnection } from "./hubConnection.ts"
import { rotateLog } from "./hubLog.ts"

/** The bundled Node executable. Activity Monitor and Login Items show this file name. */
export const serviceName = "helios background service"
export const launcher = `#!/bin/sh
runtime="$HOME/.helios/runtime/hub/current"
exec "$runtime/${serviceName}" "$runtime/service/hub/cli.js" "$@"
`

const releasePattern = /^[a-f0-9]{64}$/
export function releaseOf(source: string) {
  const release = readFileSync(join(source, "RELEASE"), "utf8").trim()
  if (!releasePattern.test(release)) throw new Error("Invalid hub release.")
  return release
}

export function hubAgent({
  label = "dev.helios.hub", port = 1422,
  dataDir = join(homedir(), ".helios/hub"),
  runtimeRoot = join(homedir(), ".helios/runtime/hub"),
  agentsDir = join(homedir(), "Library/LaunchAgents"),
  binDir = commandDir(),
} = {}) {
  dataDir = resolve(dataDir)
  runtimeRoot = resolve(runtimeRoot)
  const current = join(runtimeRoot, "current")
  // KeepAlive.SuccessfulExit implies RunAtLoad, so launchd always starts a plist in LaunchAgents at login.
  // Without Start at login, the plist lives beside the runtime and is bootstrapped only on demand.
  const loginPlist = resolve(agentsDir, label + ".plist")
  const manualPlist = join(runtimeRoot, label + ".plist")
  const plistFor = (runAtLoad: boolean) => runAtLoad ? loginPlist : manualPlist
  const installedPlist = () => [loginPlist, manualPlist].find(path => existsSync(path))
  const log = join(dataDir, "logs/hub.log")
  const domain = "gui/" + process.getuid!()
  const job = domain + "/" + label
  const loaded = () => spawnSync("/bin/launchctl", ["print", job]).status === 0
  const launch = (...args: string[]) => execFileSync("/bin/launchctl", args, { stdio: "pipe" })
  const bootstrap = () => {
    const plist = installedPlist()
    if (!plist) throw new Error("Install the hub first.")
    launch("bootstrap", domain, plist)
  }

  function rotate() {
    mkdirSync(join(dataDir, "logs"), { recursive: true, mode: 0o700 })
    rotateLog(log)
  }

  /** Makes `helios` available in the terminal. A file or link someone else put there stays. */
  function linkByDefault() {
    try { linkCommand(binDir, join(current, "helios"), false) } catch { /* Settings offers Install. */ }
  }

  function complete(release: string, root = runtimeRoot) {
    return [serviceName, "helios", "service/RELEASE", "service/hub/server.js", "service/hub/cli.js"]
      .every(path => statSync(join(root, release, path), { throwIfNoEntry: false })?.isFile())
  }

  function install({ source, node, runAtLoad }: { source: string, node: string, runAtLoad?: boolean }) {
    const release = releaseOf(source)
    const dir = join(runtimeRoot, release)
    mkdirSync(runtimeRoot, { recursive: true, mode: 0o700 })
    const temp = mkdtempSync(join(runtimeRoot, ".install-"))
    try {
      if (!complete(release)) {
        const staged = join(temp, release)
        mkdirSync(staged)
        execFileSync("/usr/bin/ditto", [resolve(node), join(staged, serviceName)])
        execFileSync("/usr/bin/ditto", [resolve(source), join(staged, "service")])
        writeFileSync(join(staged, "helios"), launcher, { mode: 0o755 })
        if (!complete(release, temp)) throw new Error("Incomplete hub release.")
        if (existsSync(dir) && !complete(release)) renameSync(dir, join(temp, "incomplete"))
        renameSync(staged, dir)
      }
      symlinkSync(dir, join(temp, "current"))
      renameSync(join(temp, "current"), current)
    } finally {
      rmSync(temp, { recursive: true, force: true })
    }

    rotate()
    runAtLoad ??= installedPlist() !== manualPlist
    const plist = plistFor(runAtLoad)
    mkdirSync(agentsDir, { recursive: true })
    const config = {
      Label: label, ProgramArguments: [join(dir, serviceName), "--import", join(dir, "service/hub/loginPath.js"), join(dir, "service/hub/server.js"), "--data-dir", dataDir],
      EnvironmentVariables: { HELIOS_HUB_PORT: String(port), HELIOS_HUB_SUPERVISOR: "launchd", HELIOS_HUB_RELEASE: release },
      StandardOutPath: log, StandardErrorPath: log, ProcessType: "Interactive",
      KeepAlive: { SuccessfulExit: false }, ThrottleInterval: 10, RunAtLoad: true,
    }
    // launchd rereads the plist at login or on reload, so writing it never stops a running hub.
    execFileSync("/usr/bin/plutil", ["-convert", "xml1", "-o", plist, "-"], { input: JSON.stringify(config) })
    rmSync(plistFor(!runAtLoad), { force: true })
    return release
  }

  /** Applies a rewritten plist. Only call when the hub is stopped or allowed to stop. */
  function reload() {
    if (loaded()) launch("bootout", job)
    bootstrap()
  }

  function start(restart = false) {
    rotate()
    if (!loaded()) bootstrap()
    if (restart) launch("kickstart", "-k", job)
    else launch("kickstart", job)
  }

  async function stop() {
    const owner = lockOwner(dataDir)
    if (!owner) return
    launch("kill", "SIGTERM", job)
    const deadline = Date.now() + 30_000
    while (alive(owner.pid)) {
      if (Date.now() >= deadline) throw new Error("The hub did not stop within 30 seconds.")
      await delay(100)
    }
  }

  function uninstall() {
    if (loaded()) launch("bootout", job)
    rmSync(loginPlist, { force: true })
    rmSync(manualPlist, { force: true })
  }

  function prune() {
    // A foreground web hub may still be serving assets from the previous desktop release.
    if (lockOwner(join(homedir(), ".helios/hub-web"))) return
    const keep = realpathSync(current)
    const running = readConnection(dataDir)?.release
    for (const name of readdirSync(runtimeRoot)) {
      const path = join(runtimeRoot, name)
      if (releasePattern.test(name) && name !== running && path !== keep && realpathSync(path) !== keep) {
        rmSync(path, { recursive: true })
      }
    }
  }

  return { dataDir, port, current, binDir, installedPlist, log, complete, linkByDefault, install, reload, rotate, start, restart: () => start(true), stop, uninstall, prune }
}
