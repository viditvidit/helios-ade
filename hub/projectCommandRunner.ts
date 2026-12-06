import { devicePlatform, isAbsoluteDevicePath, isDeviceRoot } from "../src/shared/devicePaths.ts"
import { processTarget } from "./executable.ts"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { basename, delimiter, dirname, isAbsolute, join, resolve } from "node:path"
import { Codex, CodexRequestError, CODEX_VERSION, codexAtLeast } from "./codex.ts"
import { codexBinary } from "./detection.ts"
import { containsDirectory, overlappingDirectories, projectRelativePath } from "../src/shared/projectReference.ts"
import type { Store } from "./store.ts"
import type { Runtime } from "./runtime.ts"

export type ProjectCommand = { requestingRunId?: string; id: string; directory: string; cwd: string; command: string[] }
export type CommandResult = { state: "completed"; exitCode: number; stdout: string; stderr: string } |
  { state: "failed" | "cancelled" | "uncertain"; error: string }

export const projectCommandId = (id: unknown): id is string => typeof id === "string" && /^project-[a-f0-9]{64}$/.test(id)
export { containsDirectory, overlappingDirectories }
export const validCommand = (value: unknown): value is string[] => Array.isArray(value) && value.length > 0 && value.length <= 128 &&
  value.every(arg => typeof arg === "string" && arg.length <= 12_000 && !arg.includes("\0")) &&
  Boolean(value[0]) && JSON.stringify(value).length <= 14_000

type Running = { stop: boolean; rpc?: Codex; result: Promise<CommandResult> }

function linuxCodexExecutable(binary: string) {
  const launcher = realpathSync(binary)
  if (!launcher.endsWith("/@openai/codex/bin/codex.js")) return launcher
  const target = process.arch === "arm64" ? "aarch64-unknown-linux-musl" : "x86_64-unknown-linux-musl"
  let vendor = resolve(dirname(launcher), "../vendor")
  try {
    const platformPackage = createRequire(launcher).resolve(`@openai/codex-linux-${process.arch}/package.json`)
    vendor = join(dirname(platformPackage), "vendor")
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "MODULE_NOT_FOUND") throw error
  }
  return realpathSync(join(vendor, target, "bin", "codex"))
}

export class ProjectCommandRunner {
  private store: Store
  private runtime: Runtime
  private stateDirectory: string
  private running = new Map<string, Running>()
  constructor(store: Store, runtime: Runtime, stateDirectory: string) {
    this.store = store
    this.runtime = runtime
    this.stateDirectory = stateDirectory
    store.db.exec("CREATE TABLE IF NOT EXISTS project_command_runs(id TEXT PRIMARY KEY,directory TEXT,digest TEXT,pid INTEGER,result TEXT)")
    const inherited = runtime.workspaceLockState
    runtime.workspaceLockState = folder => {
      const prior = inherited(folder)
      if (prior === "uncertain") return prior
      const operation = this.pending().find(row => overlappingDirectories(String(row.directory), folder))
      return operation ? this.running.has(String(operation.id)) ? "busy" : "uncertain" : prior
    }
  }

  private pending() { return this.store.db.prepare("SELECT id,directory FROM project_command_runs WHERE result IS NULL").all() }
  busy() { return this.pending().length > 0 }
  private row(id: string) { return this.store.db.prepare("SELECT directory,digest,pid,result FROM project_command_runs WHERE id=?").get(id) }
  private save(id: string, result: CommandResult) {
    this.store.db.prepare("UPDATE project_command_runs SET result=? WHERE id=?").run(JSON.stringify(result), id)
    return result
  }

  start(input: ProjectCommand, local = false): Promise<CommandResult> {
    const { id, directory, cwd, command } = input
    if (!projectCommandId(id) || !validCommand(command) || !projectRelativePath(cwd) ||
      typeof directory !== "string" || isDeviceRoot(directory, devicePlatform(process.platform)) || !isAbsoluteDevicePath(directory, devicePlatform(process.platform)) || /[\0\r\n]/.test(directory)) throw new Error("Invalid scoped project command")
    const digest = createHash("sha256").update(JSON.stringify([directory, cwd, command])).digest("hex")
    const previous = this.row(id)
    if (previous) {
      if (previous.digest !== null && previous.digest !== digest) throw new Error("Project command identity reused")
      return this.running.get(id)?.result ?? Promise.resolve(previous.result ?
        JSON.parse(String(previous.result)) : { state: "uncertain", error: "Inspect the command outcome before reconciling." })
    }
    const actual = realpathSync(resolve(directory, cwd))
    if (realpathSync(directory) !== directory || !containsDirectory(directory, actual) || !statSync(actual).isDirectory()) throw new Error("The working directory is outside its registered folder or has moved")
    if (!local && (this.runtime.workspaceActive(directory, false, "local", input.requestingRunId) ||
      this.runtime.workspaceLocked(directory))) throw new Error("Resolve active or uncertain work in the target checkout")
    this.store.db.prepare("INSERT INTO project_command_runs VALUES (?,?,?,NULL,NULL)").run(id, directory, digest)
    const running: Running = { stop: false, result: this.execute(id, directory, actual, command) }
    this.running.set(id, running)
    void running.result.finally(() => this.running.delete(id)).catch(() => {})
    return running.result
  }

  private async execute(id: string, directory: string, cwd: string, command: string[]): Promise<CommandResult> {
    let home: string | undefined
    let submitted = false
    let result: CommandResult
    try {
      const found = await codexBinary()
      const running = this.running.get(id)!
      if (running.stop) return this.save(id, { state: "cancelled", error: "Stopped before dispatch." })
      if (!codexAtLeast(found.version, CODEX_VERSION)) throw new Error(`Update Codex to ${CODEX_VERSION} or later on the target computer`)
      const device = process.env.HELIOS_DEVICE === "1"
      const linuxDevice = device && process.platform === "linux"
      const binary = linuxDevice && !isAbsolute(found.binary)
        ? resolve(execFileSync("/bin/sh", ["-c", 'command -v "$1"', "sh", found.binary], { encoding: "utf8" }).trim())
        : found.binary
      // Bubblewrap re-enters the native Codex executable inside the sandbox.
      const executable = linuxDevice ? linuxCodexExecutable(binary) : undefined
      home = mkdtempSync(join(this.stateDirectory, "project-sandbox-"))
      // Git status can run the LFS clean filter even when it skips refreshing the index.
      const lfsStorage = linuxDevice && basename(command[0]) === "git" && command[1] === "status" ? join(home, "lfs") : undefined
      if (lfsStorage) mkdirSync(lfsStorage, { mode: 0o700 })
      writeFileSync(join(home, "config.toml"), [
        'default_permissions = "helios-project"',
        '[permissions.helios-project.filesystem]',
        '":minimal" = "read"',
        '":workspace_roots" = "write"',
        ...(executable ? [`${JSON.stringify(executable)} = "read"`] : []),
        ...(lfsStorage ? [`${JSON.stringify(lfsStorage)} = "write"`] : []),
        '[permissions.helios-project.workspace_roots]',
        `${JSON.stringify(directory)} = true`,
        '[permissions.helios-project.network]',
        'enabled = false',
      ].join("\n"), { mode: 0o600 })
      const systemPath = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
      // The npm Codex launcher on a device needs the same Node as the device service.
      const path = device ? `${dirname(process.execPath)}${delimiter}${systemPath}` : systemPath
      const rpc = running.rpc = new Codex(found.version, binary, home, () => {}, () => {},
        { cwd: home, env: { HOME: home, PATH: path, LANG: "C" } })
      this.store.db.prepare("UPDATE project_command_runs SET pid=? WHERE id=?").run(rpc.pid ?? null, id)
      try {
        await rpc.request("config/read", { cwd })
        if (running.stop) return this.save(id, { state: "cancelled", error: "Stopped before dispatch." })
        submitted = true
        const args = lfsStorage ? [command[0], "--no-optional-locks", "-c", `lfs.storage=${lfsStorage}`, ...command.slice(1)] : command
        const response = await rpc.request<{ exitCode: number; stdout: string; stderr: string }>("command/exec", {
          processId: id, cwd, command: args, permissionProfile: "helios-project", timeoutMs: 40_000, outputBytesCap: 32_768,
        })
        result = running.stop ? { state: "cancelled", error: "Stopped. Inspect any changes made before cancellation." } :
          { ...response, state: "completed" }
      } finally { await rpc.close() }
    } catch (error) {
      result = { state: submitted && !(error instanceof CodexRequestError) ? "uncertain" : "failed",
        error: error instanceof Error ? error.message : String(error) }
    } finally {
      if (home) {
        try { rmSync(home, { recursive: true, force: true }) }
        catch { /* A private sandbox config can be cleaned up after the operation settles. */ }
      }
    }
    return result.state === "uncertain" ? result : this.save(id, result)
  }

  async stop(id: string) {
    if (!projectCommandId(id)) throw new Error("Invalid project command identity")
    const running = this.running.get(id)
    if (running && !running.stop) {
      running.stop = true
      await running.rpc?.request("command/exec/terminate", { processId: id }).catch(() => {})
    }
    if (running) return running.result
    const row = this.row(id)
    if (row) return row.result ? JSON.parse(String(row.result)) as CommandResult : { state: "uncertain", error: "Inspect the command outcome before reconciling." } as const
    const result = { state: "cancelled", error: "Stopped before dispatch." } as const
    // A late request carrying this identity cannot start after Stop.
    this.store.db.prepare("INSERT INTO project_command_runs(id,result) VALUES (?,?)").run(id, JSON.stringify(result))
    return result
  }

  reconcile(id: string) {
    if (!projectCommandId(id) || this.running.has(id)) throw new Error("Wait for the project command to finish or stop it before reconciling")
    const row = this.row(id)
    if (row && !row.result && typeof row.pid === "number") {
      try { process.kill(processTarget(row.pid), 0); throw new Error("The previous sandbox process group is still active") }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error }
    }
    return this.stop(id).then(result => result.state === "uncertain" ?
      this.save(id, { state: "cancelled", error: "Outcome inspected. Command was not replayed." }) : result)
  }

  async close() { await Promise.allSettled([...this.running.keys()].map(id => this.stop(id))) }
}
