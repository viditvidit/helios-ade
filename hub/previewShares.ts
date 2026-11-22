import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { connect } from "node:net"
import { setTimeout as delay } from "node:timers/promises"
import { createInterface } from "node:readline"
import { remoteRuntime } from "./remoteRuntime.ts"
import type { Store } from "./store.ts"
import type { Hosts } from "./hosts.ts"
import type { PreviewShare } from "../src/shared/hosts.ts"

const helper = readFileSync(new URL("./remotePreview.mjs", import.meta.url), "utf8")

function listening(port: number) {
  return new Promise<boolean>(resolve => {
    const socket = connect(port, "127.0.0.1")
    const done = (ready: boolean) => { socket.destroy(); resolve(ready) }
    socket.once("connect", () => done(true)).once("error", () => done(false))
    socket.setTimeout(1000, () => done(false))
  })
}

type Entry = { share: PreviewShare; controller: AbortController }
export class PreviewShares {
  private entries = new Map<string, Entry>()
  private hosts: Hosts
  private store: Store
  constructor(hosts: Hosts, store: Store) { this.hosts = hosts; this.store = store }

  list(directory: string) {
    return [...this.entries.values()].map(entry => entry.share).filter(share => share.directory === directory)
  }

  start(input: Pick<PreviewShare, "directory" | "hostId" | "source" | "port" | "receiverPort">) {
    const { directory, hostId, source, port, receiverPort } = input
    if (typeof directory !== "string" || typeof hostId !== "string" || !this.store.projectFolders(String(this.store.db.prepare("SELECT id FROM projects WHERE directory=? AND host_id='local'").get(directory)?.id ?? ""), hostId).length) throw new Error("Link this project to the device first")
    if (!["local", "device"].includes(source) || ![port, receiverPort].every(p => Number.isInteger(p) && p >= 1024 && p <= 65535)) throw new Error("Choose a source and ports between 1024 and 65535")
    const existing = this.list(directory).find(s => s.hostId === hostId && s.source === source && s.port === port && s.receiverPort === receiverPort)
    if (existing) return this.list(directory)
    const share: PreviewShare = { id: randomUUID(), directory, hostId, source, port, receiverPort, state: "waiting" }
    const controller = new AbortController()
    this.entries.set(share.id, { share, controller })
    void this.open(share, controller.signal).catch(error => {
      share.state = "failed"
      share.error = error instanceof Error ? error.message : String(error)
    })
    return this.list(directory)
  }

  private async open(share: PreviewShare, signal: AbortSignal) {
    const { port, receiverPort, source } = share
    if (source === "local") {
      while (!await listening(port)) await delay(2000, undefined, { signal })
    }
    signal.throwIfAborted()
    const host = this.hosts.host(share.hostId)
    const ssh = this.hosts.ssh(host)
    const socket = `/tmp/helios-preview-${share.id}.sock`
    // A remote Unix socket lets the device helper own the loopback TCP bind even under GatewayPorts=yes.
    const forward = source === "local" ? ["-R", `${socket}:127.0.0.1:${port}`] : ["-L", `127.0.0.1:${receiverPort}:127.0.0.1:${port}`]
    const command = remoteRuntime(host.node, ["--input-type=module", "-e", helper, source, String(port), String(receiverPort), socket])
    const child = spawn("ssh", ["-T", "-o", "ControlMaster=no", "-o", "ControlPath=none", "-o", "ExitOnForwardFailure=yes", ...forward, ...ssh.args, command], { env: ssh.env, signal })
    let detail = ""
    child.stderr.on("data", chunk => { detail = (detail + String(chunk)).slice(-512) })
    createInterface({ input: child.stdout }).on("line", line => { if (line === "helios-preview-ready") share.state = "ready" })
    await new Promise<void>((_, reject) => {
      child.once("error", reject)
      child.once("close", () => reject(new Error(detail.trim() || "Preview connection closed. Stop and enable the tunnel again.")))
    })
  }

  stop(directory: string, id: string) {
    const entry = this.entries.get(id)
    if (entry?.share.directory === directory) {
      entry.controller.abort()
      this.entries.delete(id)
    }
    return this.list(directory)
  }

  close() { for (const { controller } of this.entries.values()) controller.abort() }
}
