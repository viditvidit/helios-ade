import { spawn, type ChildProcess } from "node:child_process"
import { createServer } from "node:net"
import type { Hosts } from "./hosts.ts"

class UnavailableLocalPort extends Error {}

export class PreviewForward {
  port?: number
  pending?: Promise<number>
  private child?: ChildProcess
  private closed = false
  private hosts: Hosts
  private hostId: string
  private remotePort: number
  private priorRelease?: Promise<void>
  readonly address: string

  constructor(hosts: Hosts, hostId: string, remotePort: number, address: string, priorRelease?: Promise<void>) {
    this.hosts = hosts
    this.hostId = hostId
    this.remotePort = remotePort
    this.address = address
    this.priorRelease = priorRelease
  }

  open() {
    if (this.port) return Promise.resolve(this.port)
    this.pending ??= this.start().finally(() => { this.pending = undefined })
    return this.pending
  }

  close() {
    this.closed = true
    this.port = undefined
    const child = this.child
    if (!child) return this.priorRelease
    const released = new Promise<void>(resolve => child.once("close", () => resolve()))
    child.kill()
    return released
  }

  private async start() {
    await this.priorRelease
    try { return await this.bind(this.remotePort) }
    catch (error) {
      if (!(error instanceof UnavailableLocalPort)) throw error
      const listener = createServer()
      await new Promise<void>((resolve, reject) => {
        listener.once("error", reject)
        listener.listen(0, "127.0.0.1", resolve)
      })
      const { port } = listener.address() as { port: number }
      await new Promise<void>(resolve => listener.close(() => resolve()))
      return this.bind(port)
    }
  }

  private async bind(port: number) {
    if (this.closed) throw new Error("Forward stopped.")
    const destination = this.address === "::1" ? "[::1]" : "127.0.0.1"
    const ssh = this.hosts.forward(this.hosts.host(this.hostId), ["-L", `127.0.0.1:${port}:${destination}:${this.remotePort}`])
    const child = spawn("ssh", ["-T", "-o", "ServerAliveInterval=5", "-o", "ServerAliveCountMax=2", ...ssh.args,
      "printf 'helios-preview-ready\\n'; cat >/dev/null"], { env: { ...ssh.env, LC_ALL: "C" } })
    child.once("close", ssh.release)
    this.child = child
    child.stdin.on("error", () => {})
    return new Promise<number>((resolve, reject) => {
      let stderr = "", stdout = ""
      const timer = setTimeout(() => { child.kill(); reject(new Error("SSH preview forwarding timed out.")) }, 10_000)
      const exited = () => {
        clearTimeout(timer)
        if (this.child === child) { this.child = undefined; this.port = undefined }
        const bindFailed = /bind .*: (Address already in use|Permission denied)/i.test(stderr) ||
          (ssh.shared && /Master refused forwarding request: Port forwarding failed/i.test(stderr))
        reject(bindFailed ? new UnavailableLocalPort() : new Error("Could not forward this port through SSH. Check the connection and retry."))
      }
      child.once("error", exited)
      child.once("close", exited)
      child.stderr.on("data", chunk => { stderr = (stderr + String(chunk)).slice(-2048) })
      child.stdout.on("data", chunk => {
        if (this.closed || this.port) return
        stdout = (stdout + String(chunk)).slice(-2048)
        if (!stdout.includes("helios-preview-ready\n")) return
        clearTimeout(timer)
        this.port = port
        resolve(port)
      })
    })
  }
}
