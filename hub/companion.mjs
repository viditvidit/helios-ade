// Windows LAN companion: runs this release's device runtime for the current user, without SSH.
// Plain JavaScript, so the system Node runs it directly. Usage: node companion.mjs [run|install|uninstall]
import { execFileSync, spawn } from "node:child_process"
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { randomBytes } from "node:crypto"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

export const TASK_NAME = "Helios companion"
const MIN_NODE = [22, 13] // node:sqlite. The Python SQLite bridge is not used on Windows.
const DEFAULT_LAN = "0.0.0.0:7777"
const TASK_COMMAND_LIMIT = 261 // schtasks /TR limit
const SSH_ONLY_ENVIRONMENT = ["HELIOS_SSH_PASSWORD", "OPENAI_API_KEY", "CODEX_API_KEY", "CODEX_ACCESS_TOKEN"]

export const releaseRoot = dirname(dirname(fileURLToPath(import.meta.url)))

/** Data lives under the user profile, mirroring the SSH layout: `<home>/data`, `connection.json`, and `runtime.log`. */
export function companionPaths(env = process.env) {
  const home = env.HELIOS_COMPANION_HOME ?? join(homedir(), ".helios", "devices", "lan")
  return { home, data: join(home, "data"), connection: join(home, "connection.json"), log: join(home, "runtime.log") }
}

export function assertNode(version = process.versions.node) {
  const [major, minor] = version.split(".").map(Number)
  if (major < MIN_NODE[0] || (major === MIN_NODE[0] && minor < MIN_NODE[1])) throw new Error(`Helios companion needs Node ${MIN_NODE.join(".")} or later (node:sqlite). This computer has ${version}.`)
}

/** The loopback token and port the runtime listens on. The coordinator never uses them; LAN calls use the paired token. */
export function loadConnection(paths) {
  mkdirSync(paths.data, { recursive: true })
  if (existsSync(paths.connection)) return JSON.parse(readFileSync(paths.connection, "utf8"))
  const config = { token: randomBytes(32).toString("hex"), port: 0 }
  writeFileSync(paths.connection, JSON.stringify(config), { mode: 0o600 })
  return config
}

function releaseId(root = releaseRoot) {
  const file = join(root, "release.json")
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).release : undefined
}

export function serverEnvironment(paths, config, env = process.env, release = releaseId()) {
  const next = {
    ...env,
    HELIOS_DEVICE: "1",
    HELIOS_HUB_TOKEN: config.token,
    HELIOS_HUB_PORT: String(config.port),
    HELIOS_DEVICE_CONNECTION: paths.connection,
    HELIOS_DEVICE_LAN: env.HELIOS_COMPANION_LAN ?? DEFAULT_LAN,
  }
  if (release) next.HELIOS_DEVICE_RELEASE = release
  for (const key of SSH_ONLY_ENVIRONMENT) delete next[key]
  return next
}

/** Starts the runtime and resolves with its exit code. Its output goes to the console and `runtime.log`. */
export function runCompanion({ env = process.env, out = process.stdout, errOut = process.stderr } = {}) {
  assertNode()
  const paths = companionPaths(env)
  const server = join(releaseRoot, "hub", "server.js")
  if (!existsSync(server)) throw new Error(`This release is incomplete: ${server} is missing.`)
  const config = loadConnection(paths)
  const log = createWriteStream(paths.log, { flags: "a" })
  const child = spawn(process.execPath, [server, "--data-dir", paths.data], { env: serverEnvironment(paths, config, env), stdio: ["ignore", "pipe", "pipe"] })
  child.stdout.on("data", chunk => { out.write(chunk); log.write(chunk) })
  child.stderr.on("data", chunk => { errOut.write(chunk); log.write(chunk) })
  const stop = () => child.kill()
  process.once("SIGINT", stop)
  process.once("SIGTERM", stop)
  return new Promise(resolvePromise => child.once("exit", (code, signal) => {
    process.removeListener("SIGINT", stop)
    process.removeListener("SIGTERM", stop)
    log.end()
    resolvePromise(code ?? (signal ? 1 : 0))
  }))
}

/** The per-user logon task. Task Scheduler runs it at logon; it is not a Windows service. */
export function taskArguments(nodePath, companionPath) {
  const command = `"${nodePath}" "${companionPath}" run`
  if (command.length > TASK_COMMAND_LIMIT) throw new Error(`The task command is ${command.length} characters; Task Scheduler allows ${TASK_COMMAND_LIMIT}. Move the release to a shorter folder.`)
  return ["/Create", "/TN", TASK_NAME, "/SC", "ONLOGON", "/RL", "LIMITED", "/F", "/TR", command]
}

export function installTask({ nodePath = process.execPath, companionPath = fileURLToPath(import.meta.url), platform = process.platform } = {}) {
  if (platform !== "win32") throw new Error(`install registers a Windows Scheduled Task. On this computer, run: node ${companionPath} run`)
  assertNode()
  execFileSync("schtasks", taskArguments(nodePath, companionPath), { stdio: "inherit", windowsHide: true })
  execFileSync("schtasks", ["/Run", "/TN", TASK_NAME], { stdio: "inherit", windowsHide: true })
}

export function uninstallTask(platform = process.platform) {
  if (platform !== "win32") throw new Error("uninstall removes the Windows Scheduled Task. On this computer there is nothing to remove.")
  try { execFileSync("schtasks", ["/End", "/TN", TASK_NAME], { stdio: "ignore", windowsHide: true }) } catch { /* Not running. */ }
  execFileSync("schtasks", ["/Delete", "/TN", TASK_NAME, "/F"], { stdio: "inherit", windowsHide: true })
}

async function main(command = process.argv[2] ?? "run") {
  try {
    if (command === "run") process.exitCode = await runCompanion()
    else if (command === "install") installTask()
    else if (command === "uninstall") uninstallTask()
    else { console.error("Usage: node companion.mjs [run|install|uninstall]"); process.exitCode = 2 }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
