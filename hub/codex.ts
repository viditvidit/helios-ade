import { spawn, execFile } from "node:child_process"
import type { ChildProcessWithoutNullStreams } from "node:child_process"
import { createInterface } from "node:readline"
import { delimiter, dirname, isAbsolute } from "node:path"
import { promisify } from "node:util"
import { spawnCommand } from "./executable.ts"

export type Frame = { id?: number | string; method?: string; params?: Record<string, unknown>; result?: unknown; error?: { message: string; code?: number } }
export type CodexAccountRead = {
  account: { type: string; email?: string | null; planType?: string } | null
  userId?: string | null
  workspaceRouting?: { chatgptAccountId?: string } | null
}
export const CODEX_VERSION = "0.171.0"
export function codexAtLeast(version: string, minimum: string) {
  const parts = version.split(".").map(Number)
  const required = minimum.split(".").map(Number)
  return ((parts[0] - required[0]) || (parts[1] - required[1]) || (parts[2] - required[2])) >= 0
}
export const MIN_CODEX_TURN_VERSION = "0.160.0"
export class CodexRequestError extends Error {}

export class Codex {
  readonly version: string
  private process: ChildProcessWithoutNullStreams
  private pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>()
  private nextId = 0
  private ended = false
  private ready: Promise<unknown>
  private exited: Promise<void>
  constructor(version: string, binary: string, home: string, receive: (frame: Frame) => void, failed: (error: Error) => void, launch?: { env: NodeJS.ProcessEnv; cwd: string }) {
    this.version = version
    // Account identity comes only from this home, never from inherited API credentials.
    const environment = launch?.env ?? process.env
    const env: NodeJS.ProcessEnv = { ...environment, CODEX_HOME: home, PATH: [isAbsolute(binary) ? dirname(binary) : undefined, environment.PATH].filter(Boolean).join(delimiter) }
    for (const key of ["OPENAI_API_KEY", "CODEX_API_KEY", "CODEX_ACCESS_TOKEN", "HELIOS_HUB_TOKEN"]) delete env[key]
    const command = spawnCommand(binary, ["app-server", "--listen", "stdio://"])
    this.process = spawn(command.file, command.args, { env, cwd: launch?.cwd, stdio: "pipe", detached: process.platform !== "win32", windowsVerbatimArguments: command.windowsVerbatimArguments })
    this.exited = new Promise(resolve => { this.process.once("exit", () => resolve()); this.process.once("error", () => resolve()) })
    const fail = (error: Error) => {
      if (this.ended) return
      this.ended = true
      for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(error) }
      this.pending.clear(); failed(error)
    }
    this.process.on("error", fail)
    this.process.on("exit", (code, signal) => fail(new Error(`Codex exited (${code ?? signal}); execution outcome may be uncertain`)))
    this.process.stdin.on("error", fail)
    // Drain stderr without exposing provider diagnostics or credentials in HTTP responses.
    this.process.stderr.resume()
    createInterface({ input: this.process.stdout, crlfDelay: Infinity }).on("line", line => {
      try {
        const frame = JSON.parse(line) as Frame
        if (!frame || typeof frame !== "object") throw new Error("Malformed Codex frame")
        if (typeof frame.id === "number" && !frame.method) {
          const pending = this.pending.get(frame.id)
          if (!pending) return
          this.pending.delete(frame.id); clearTimeout(pending.timer)
          if (frame.error) pending.reject(new CodexRequestError(frame.error.message)); else pending.resolve(frame.result)
        } else receive(frame)
      } catch { fail(new Error("Codex protocol stream failed")); this.close() }
    })
    this.ready = this.call("initialize", { clientInfo: { name: "helios", version: "0.1.0" }, capabilities: { experimentalApi: true } }, 10_000).then(() => this.write({ method: "initialized" }))
    void this.ready.catch(() => {})
  }
  get pid() { return this.process.pid }
  static async verify(binary: string, timeout = 10_000) {
    const command = spawnCommand(binary, ["--version"])
    const { stdout } = await promisify(execFile)(command.file, command.args, { timeout, killSignal: "SIGKILL", windowsVerbatimArguments: command.windowsVerbatimArguments, env: { ...process.env, PATH: [isAbsolute(binary) ? dirname(binary) : undefined, process.env.PATH].filter(Boolean).join(delimiter) } })
    const version = /^codex-cli (\d+\.\d+\.\d+)(?:[-+][\w.+-]+)?$/.exec(stdout.trim())?.[1]
    if (!version) throw new Error("The executable did not report a Codex CLI version")
    return version
  }
  private write(frame: Frame) {
    if (this.ended) throw new Error("Codex is disconnected")
    this.process.stdin.write(`${JSON.stringify(frame)}\n`)
  }
  private call(method: string, params: Record<string, unknown>, timeout = 60_000, closeOnTimeout = true) {
    return new Promise<unknown>((resolve, reject) => {
      const id = ++this.nextId
      const timer = setTimeout(() => {
        this.pending.delete(id)
        if (closeOnTimeout) void this.close()
        reject(new Error(closeOnTimeout ? `${method} timed out; do not replay uncertain actions` : `${method} timed out. Choose Detect again to retry the account check.`))
      }, timeout)
      this.pending.set(id, { resolve, reject, timer })
      try { this.write({ id, method, params }) } catch (error) { clearTimeout(timer); this.pending.delete(id); reject(error) }
    })
  }
  async request<T>(method: string, params: Record<string, unknown> = {}): Promise<T> { await this.ready; return this.call(method, params) as Promise<T> }
  async inspect<T>(method: "account/read" | "model/list" | "thread/read" | "thread/goal/get" | "skills/list" | "account/rateLimits/read", params: Record<string, unknown>, deadline: number): Promise<T> {
    await this.ready
    const remaining = deadline - Date.now()
    if (remaining <= 0) throw new Error("Account check timed out. Choose Detect again to retry.")
    return this.call(method, params, Math.min(remaining, 5000), false) as Promise<T>
  }
  reply(id: number | string, result: unknown) { this.write({ id, result }) }
  reject(id: number | string) { this.write({ id, error: { code: -32601, message: "Unsupported Helios client request; no approval granted" } }) }
  async close() {
    if (this.process.pid && process.platform !== "win32") { try { process.kill(-this.process.pid, "SIGTERM") } catch { /* already exited */ } }
    else this.process.kill()
    const timer = setTimeout(() => {
      if (this.process.pid && process.platform !== "win32") { try { process.kill(-this.process.pid, "SIGKILL") } catch { /* already exited */ } }
      else this.process.kill("SIGKILL")
    }, 3000)
    await this.exited
    clearTimeout(timer)
  }
}
