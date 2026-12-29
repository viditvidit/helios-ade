import { execFileSync, spawn, type ChildProcess } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer, type Server, type Socket } from "node:net"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import type { Host, HostAttention, SshSignInState } from "../src/shared/hosts.ts"
import { quote } from "./remoteRuntime.ts"

type Session = { state: SshSignInState; child: ChildProcess; server: Server; directory: string; waiting?: Socket }
const address = (host: Host) => `${host.id} ${host.target} ${host.sshPort ?? ""}`
/** Leaves room for the suffix ssh adds inside the 104-byte socket path limit on macOS. */
const controlPath = (directory: string) => join(directory, "m")

/** Why a background connection was refused, when the user can fix it. */
export function sshAttention(message: string): HostAttention | undefined {
  if (/host key for .* has changed|REMOTE HOST IDENTIFICATION HAS CHANGED/i.test(message)) return "keyChanged"
  if (/no .*host key is known for|Host key verification failed/i.test(message)) return "hostKey"
  if (/Permission denied \([\w,-]+\)|Too many authentication failures/i.test(message)) return "signIn"
}

function changedKey(stderr: string) {
  const sent = /key sent by the remote host is\s+(\S+?)\.?\s/.exec(stderr)?.[1] ?? "unknown"
  const [, file, line] = /^Offending .*key in (.+):(\d+)\s*$/m.exec(stderr) ?? []
  let trusted = "unknown"
  try {
    const entry = readFileSync(file, "utf8").split("\n")[Number(line) - 1]
    trusted = execFileSync("ssh-keygen", ["-lf", "-"], { input: entry + "\n", encoding: "utf8", timeout: 5000 }).split(" ")[1]
  } catch { /* The refusal still stands without the older fingerprint. */ }
  return `This computer’s host key has changed, so Helios did not connect. Trusted: ${trusted}. Received: ${sent}.` +
    (file ? ` If you expected this, check the new fingerprint on the computer itself, then remove line ${line} of ${file}.` : "")
}

/**
 * Interactive SSH connections, started only by the user. ssh asks for host keys, passwords and codes through askpass.
 * When it needed a secret, the connection stays open and later commands share it, so a code is asked for once.
 */
export class SshSignIns {
  private sessions = new Map<string, Session>()
  private shared = new Map<string, { path: string; close: () => void }>()
  private lost: (host: Host) => void
  constructor(lost: (host: Host) => void) { this.lost = lost }

  control(host: Host) { return this.shared.get(address(host))?.path }
  state(id: string): SshSignInState { return this.sessions.get(id)?.state ?? { state: "failed", message: "Sign-in ended. Start it again." } }

  /** keep holds the connection open even if it needed no secret, so connected() talks to the machine the user just approved. */
  start(host: Host, password: string | undefined, keep: boolean, connected: (finishProbe: () => void, current: () => boolean) => Promise<void>) {
    this.cancel(host.id)
    const directory = mkdtempSync(join(tmpdir(), "helios-ssh-"))
    const askpass = join(directory, "askpass")
    writeFileSync(askpass, `#!/bin/sh\nexec ${quote(process.execPath)} ${quote(fileURLToPath(new URL("./askpass.mjs", import.meta.url)))} "$1"\n`, { mode: 0o700 })
    let secret = false, ready = false, stderr = "", stdout = ""
    const server = createServer({ allowHalfOpen: true }, socket => {
      let input = ""
      socket.on("error", () => {})
      socket.on("data", chunk => {
        input += chunk
        if (!input.endsWith("\n")) return
        const text = String(JSON.parse(input)).trim()
        const hostKey = /continue connecting|^Please type 'yes'/.test(text)
        // A saved password answers its own prompt once. Codes always go to the user.
        if (password && /password:$/i.test(text) && !/one[- ]?time|otp|code|token/i.test(text)) {
          socket.end(JSON.stringify(password)); password = undefined; return
        }
        secret ||= !hostKey
        session.waiting = socket
        session.state = { state: "prompt", id: randomUUID(), kind: hostKey ? "hostKey" : "secret", text: text.replace(/\n?Are you sure you want to continue connecting.*$/s, "") }
      })
    })
    const socketPath = join(directory, "a")
    server.listen(socketPath)
    const args = ["-T", "-o", "BatchMode=no", "-o", "StrictHostKeyChecking=ask", "-o", "NumberOfPasswordPrompts=3", "-o", "ConnectTimeout=15",
      "-o", "ServerAliveInterval=10", "-o", "ServerAliveCountMax=2", "-o", "ControlMaster=yes", "-o", `ControlPath=${controlPath(directory)}`, "-o", "ControlPersist=no",
      ...(host.sshPort ? ["-p", String(host.sshPort)] : []), host.target, "printf 'helios-ssh-ready\\n'; cat >/dev/null"]
    const child = spawn("ssh", args, { stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, LC_ALL: "C", SSH_ASKPASS: askpass, SSH_ASKPASS_REQUIRE: "force", DISPLAY: "helios", HELIOS_ASKPASS_SOCKET: socketPath } })
    const session: Session = { state: { state: "connecting" }, child, server, directory }
    this.sessions.set(host.id, session)
    // Servers drop an unanswered sign-in after about two minutes.
    const timer = setTimeout(() => child.kill(), 180_000)
    const stop = () => { child.stdin.end(); child.kill() }
    child.stdin.on("error", () => {})
    child.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-4096) })
    child.stdout.on("data", async chunk => {
      stdout = (stdout + chunk).slice(-1024)
      if (ready || this.sessions.get(host.id) !== session || !stdout.includes("helios-ssh-ready\n")) return
      ready = true
      server.close()
      password = undefined
      clearTimeout(timer)
      session.state = { state: "connecting" }
      this.drop(host)
      if (secret || keep) this.shared.set(address(host), { path: controlPath(directory), close: stop })
      else stop()
      try {
        await connected(() => {
          // A key-only probe can outlive the login process and even a cancelled sign-in.
          if (this.sessions.get(host.id) !== session) throw new Error("SSH sign-in was cancelled.")
          if (keep && !secret && this.control(host) === controlPath(directory)) this.drop(host)
        }, () => this.sessions.get(host.id) === session && this.control(host) === controlPath(directory))
        session.state = { state: "connected" }
      } catch (error) {
        session.state = { state: "failed", message: error instanceof Error ? error.message : String(error) }
        stop()
      }
    })
    const ended = () => {
      clearTimeout(timer)
      if (server.listening) server.close()
      session.waiting?.destroy()
      rmSync(directory, { recursive: true, force: true })
      const current = this.shared.get(address(host))?.path === controlPath(directory)
      if (current) this.shared.delete(address(host))
      if (!ready) session.state = { state: "failed", message: sshAttention(stderr) === "keyChanged" ? changedKey(stderr)
        : stderr.trim().split("\n").at(-1)?.trim() || "The SSH connection ended before sign-in finished." }
      else if (current && secret && !child.killed) this.lost(host)
    }
    child.once("error", ended)
    child.once("close", ended)
    return session.state
  }

  answer(id: string, prompt: unknown, value: unknown) {
    const session = this.sessions.get(id)
    if (session?.state.state !== "prompt" || session.state.id !== prompt) throw new Error("This sign-in request is no longer waiting.")
    if (typeof value !== "string" || value.length > 4096 || /[\r\n\0]/.test(value)) throw new Error("Enter a single line.")
    session.waiting?.end(JSON.stringify(value))
    session.waiting = undefined
    return session.state = { state: "connecting" }
  }

  /** Ends an unfinished sign-in. A finished one keeps its shared connection. */
  cancel(id: string) {
    const session = this.sessions.get(id)
    if (session && (session.state.state === "prompt" || session.state.state === "connecting")) session.child.kill()
    this.sessions.delete(id)
  }
  drop(host: Host) { this.shared.get(address(host))?.close(); this.shared.delete(address(host)) }
  close() {
    // The hub exits right after this, before the processes report that they ended.
    for (const { child, directory } of this.sessions.values()) { child.kill(); rmSync(directory, { recursive: true, force: true }) }
    for (const { close, path } of this.shared.values()) { close(); rmSync(dirname(path), { recursive: true, force: true }) }
  }
}
