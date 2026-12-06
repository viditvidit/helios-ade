import { spawn } from "node:child_process"
import { spawnCommand } from "./executable.ts"
import { createInterface } from "node:readline"

import type { Approval, ApprovalAnswer } from "../src/shared/runtime.ts"

export type AcpApproval = Pick<Approval, "method" | "details" | "questions" | "options"> & {
  respond: (input: ApprovalAnswer) => unknown
}

export type AcpId = number | string
export type AcpMessage = { method: string; params?: unknown; id?: AcpId }
export const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}
export const records = (value: unknown) => Array.isArray(value) ? value.map(record) : []
export const string = (value: unknown) => typeof value === "string" ? value : undefined

export const acpSecrets = new WeakMap<NodeJS.ProcessEnv, string[]>()

export class Acp {
  private child
  private requests = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()
  private nextId = 0
  private disconnected = false
  private disconnectHandlers = new Set<() => void>()
  private exited: Promise<void>
  private closing?: Promise<void>

  constructor(binary: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, receive: (message: AcpMessage) => void, handleLine?: (line: string) => boolean, handleStderr?: (line: string) => void) {
    const secrets = [env.CURSOR_API_KEY, env.GEMINI_API_KEY, env.GOOGLE_API_KEY, ...(acpSecrets.get(env) ?? [])].filter(
      (key): key is string => Boolean(key),
    )
    const redact = (value: string) => secrets.reduce((result, key) => result.replaceAll(key, "[redacted]"), value)
    const safePayload = (value: unknown): unknown => !secrets.length || value === undefined ? value :
      JSON.parse(JSON.stringify(value, (_key, entry: unknown) => typeof entry === "string" ? redact(entry) : entry))
    const command = spawnCommand(binary, args)
    this.child = spawn(command.file, command.args, { cwd, env, stdio: "pipe", detached: process.platform !== "win32", windowsVerbatimArguments: command.windowsVerbatimArguments })
    if (handleStderr) createInterface({ input: this.child.stderr, crlfDelay: Infinity }).on("line", line => handleStderr(redact(line)))
    else this.child.stderr.resume()
    this.exited = new Promise(resolve => this.child.once("close", () => resolve()))
    const disconnect = () => {
      this.disconnected = true
      for (const waiter of this.requests.values()) waiter.reject(new Error("ACP agent disconnected"))
      this.requests.clear()
      for (const handler of this.disconnectHandlers) handler()
      this.disconnectHandlers.clear()
    }
    this.child.on("error", disconnect)
    this.child.on("exit", disconnect)
    this.child.stdin.on("error", disconnect)
    createInterface({ input: this.child.stdout, crlfDelay: Infinity }).on("line", line => {
      try {
        if (line.length > 16 * 1024 * 1024) throw new Error("ACP frame exceeds its size limit")
        if (handleLine?.(secrets.length ? redact(line) : line)) return
        const frame = record(JSON.parse(line))
        if (typeof frame.method === "string") {
          receive({ method: frame.method, params: safePayload(frame.params), id: typeof frame.id === "string" || typeof frame.id === "number" ? frame.id : undefined })
        } else if (typeof frame.id === "number") {
          const waiter = this.requests.get(frame.id)
          if (!waiter) return
          this.requests.delete(frame.id)
          if (frame.error) waiter.reject(Object.assign(new Error(redact(string(record(frame.error).message) ?? "ACP request failed")), { code: record(frame.error).code, data: safePayload(record(frame.error).data) }))
          else waiter.resolve(frame.result)
        }
      } catch {
        disconnect()
        this.signal("SIGTERM")
      }
    })
  }
  onDisconnect(handler: () => void) {
    if (this.disconnected) handler()
    else this.disconnectHandlers.add(handler)
    return () => this.disconnectHandlers.delete(handler)
  }
  get connected() { return !this.disconnected }
  get pid() { return this.child.pid }
  private write(message: object) {
    if (this.disconnected) throw new Error("ACP agent disconnected")
    this.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n")
  }
  request(method: string, params: object, timeout = 10000): Promise<unknown> {
    if (this.disconnected) return Promise.reject(new Error("ACP agent disconnected"))
    const id = ++this.nextId
    return new Promise((resolve, reject) => {
      const timer = timeout ? setTimeout(() => {
        this.requests.delete(id)
        reject(new Error(`ACP ${method} timed out`))
      }, timeout) : undefined
      this.requests.set(id, {
        resolve: value => { clearTimeout(timer); resolve(value) },
        reject: error => { clearTimeout(timer); reject(error) },
      })
      try { this.write({ id, method, params }) }
      catch (error) { this.requests.delete(id); clearTimeout(timer); reject(error) }
    })
  }
  notify(method: string, params: object) { this.write({ method, params }) }
  reply(id: AcpId, result: unknown) { this.write({ id, result }) }
  reject(id: AcpId) { this.write({ id, error: { code: -32601, message: "Unsupported ACP client request" } }) }
  private signal(signal: NodeJS.Signals | 0) {
    const pid = this.pid
    if (!pid) return false
    try { return process.platform === "win32" ? this.child.kill(signal) : process.kill(-pid, signal) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ESRCH") return false
      throw error
    }
  }
  close(graceful = false) {
    if (this.closing) return this.closing
    this.closing = new Promise<void>((resolve, reject) => {
      if (graceful) this.child.stdin.end()
      else this.signal("SIGTERM")
      const timer = setTimeout(() => {
        try { this.signal("SIGKILL") } catch (error) { reject(error) }
      }, 3000)
      void this.exited.then(() => {
        clearTimeout(timer)
        // The agent can exit before a helper in its detached process group.
        // A helper this user may not signal (EPERM) is not ours to stop and does not undo a clean exit.
        try { if (process.platform !== "win32" && this.signal(0)) this.signal("SIGKILL") }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EPERM") throw error
          console.warn("An agent helper process could not be stopped (permission denied)")
        }
      }).then(resolve, reject)
    })
    return this.closing
  }
}
