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

function listening(port: number, address: string) {
  return new Promise<boolean>(resolve => {
    const socket = connect(port, address)
    const done = (ready: boolean) => { socket.destroy(); resolve(ready) }
    socket.once("connect", () => done(true)).once("error", () => done(false))
    socket.setTimeout(1000, () => done(false))
  })
}

export type AutomaticPreview = { projectId: string; hostId: string; port: number; address: "127.0.0.1" | "::1" }
type Entry = {
  share: PreviewShare
  controller: AbortController
  finished: Promise<void>
  address: AutomaticPreview["address"]
  projects?: Set<string>
  retryAt?: number
}
export class PreviewShares {
  private entries = new Map<string, Entry>()
  private hosts: Hosts
  private store: Store
  constructor(hosts: Hosts, store: Store) { this.hosts = hosts; this.store = store }

  list(projectId: string) {
    return [...this.entries.values()].flatMap(({ share, projects }) => projects ?
      projects.has(projectId) ? [{ ...share, projectId }] : [] : share.projectId === projectId ? [share] : [])
  }

  start(input: Pick<PreviewShare, "hostId" | "source" | "port" | "receiverPort"> & { projectId?: string; directory?: string }) {
    const { hostId, source, port, receiverPort } = input
    const projectId = this.store.registeredProjectId(input.projectId, input.directory)
    if (!projectId || typeof hostId !== "string" || !this.store.projectFolders(projectId, hostId).length) throw new Error("Link this project to the device first")
    if (!["local", "device"].includes(source) || ![port, receiverPort].every(p => Number.isInteger(p) && p >= 1024 && p <= 65535)) throw new Error("Choose a source and ports between 1024 and 65535")
    const existing = this.list(projectId).find(s => !s.automatic && s.hostId === hostId && s.source === source && s.port === port && s.receiverPort === receiverPort)
    if (existing) return this.list(projectId)
    const share: PreviewShare = { id: randomUUID(), projectId, hostId, source, port, receiverPort, state: "waiting" }
    const released: Promise<void>[] = []
    let address: Entry["address"] = "127.0.0.1"
    for (const [key, entry] of this.entries) if (entry.projects && this.overrides(share, entry.share)) {
      if (entry.share.port === port) address = entry.address
      released.push(this.remove(key, entry))
    }
    this.launch(share.id, share, address, undefined, released)
    return this.list(projectId)
  }

  private overrides(manual: PreviewShare, automatic: PreviewShare) {
    return !manual.automatic && manual.source === "local" && manual.hostId === automatic.hostId &&
      (manual.port === automatic.port || manual.receiverPort === automatic.receiverPort || manual.receiverPort === automatic.port)
  }

  syncAutomatic(routes: AutomaticPreview[]) {
    const desired = new Map<string, { route: AutomaticPreview; projects: Set<string> }>()
    for (const route of routes) {
      const key = JSON.stringify([route.hostId, route.port, route.address])
      const existing = desired.get(key)
      if (existing) existing.projects.add(route.projectId)
      else desired.set(key, { route, projects: new Set([route.projectId]) })
    }

    const manual = [...this.entries.values()].filter(entry => !entry.projects).map(entry => entry.share)
    for (const [key, entry] of this.entries) if (entry.projects && !desired.has(key)) this.remove(key, entry)
    for (const [key, { route, projects }] of desired) {
      const old = this.entries.get(key)
      const share: PreviewShare = { id: randomUUID(), projectId: route.projectId, hostId: route.hostId, source: "local",
        port: route.port, receiverPort: route.port, state: "waiting", automatic: true }
      if (manual.some(watch => this.overrides(watch, old?.share ?? share))) {
        if (old) this.remove(key, old)
        continue
      }
      if (old && old.address === route.address && (old.retryAt ?? Infinity) > Date.now()) {
        old.projects = projects
        continue
      }
      const released = old ? [this.remove(key, old)] : []
      this.launch(key, share, route.address, projects, released)
    }
  }

  private launch(key: string, share: PreviewShare, address: Entry["address"], projects: Entry["projects"], released: Promise<void>[]) {
    const controller = new AbortController()
    const finished = Promise.all(released).then(() => this.open(share, address, controller.signal)).catch(error => {
      if (controller.signal.aborted) return
      share.state = "failed"
      share.error = error instanceof Error ? error.message : String(error)
      if (share.automatic) entry.retryAt = Date.now() + 15_000
    })
    const entry: Entry = { share, controller, finished, address, projects }
    this.entries.set(key, entry)
  }

  private async open(share: PreviewShare, address: Entry["address"], signal: AbortSignal) {
    const { port, receiverPort, source } = share
    if (source === "local") {
      while (!await listening(port, address)) await delay(2000, undefined, { signal })
    }
    signal.throwIfAborted()
    const host = this.hosts.host(share.hostId)
    const ssh = this.hosts.ssh(host)
    const socket = `/tmp/helios-preview-${share.id}.sock`
    // A remote Unix socket lets the device helper own the loopback TCP bind even under GatewayPorts=yes.
    const target = address === "::1" ? "[::1]" : address
    const forward = source === "local" ? ["-R", `${socket}:${target}:${port}`] : ["-L", `127.0.0.1:${receiverPort}:127.0.0.1:${port}`]
    const command = remoteRuntime(host.node, ["--input-type=module", "-e", helper, source, String(port), String(receiverPort), socket, String(Boolean(share.automatic))])
    const keepAlive = share.automatic ? ["-o", "ServerAliveInterval=5", "-o", "ServerAliveCountMax=2", "-o", "ConnectTimeout=10"] : []
    const child = spawn("ssh", ["-T", "-o", "ControlMaster=no", "-o", "ControlPath=none", "-o", "ExitOnForwardFailure=yes", ...keepAlive, ...forward, ...ssh.args, command], { env: ssh.env, signal })
    let detail = ""
    const startup = share.automatic ? setTimeout(() => {
      detail = "Preview forwarding timed out."
      child.kill()
    }, 15_000) : undefined
    child.stderr.on("data", chunk => { detail = (detail + String(chunk)).slice(-512) })
    createInterface({ input: child.stdout }).on("line", line => {
      const ready = /^helios-preview-ready(?: (\d+))?$/.exec(line)
      if (!ready || signal.aborted) return
      clearTimeout(startup)
      if (ready[1]) share.receiverPort = Number(ready[1])
      share.state = "ready"
    })
    await new Promise<void>((_, reject) => {
      child.once("error", error => { if (!signal.aborted) detail = error.message })
      child.once("close", () => {
        clearTimeout(startup)
        reject(new Error(detail.trim() || (share.automatic ? "Preview connection closed." : "Preview connection closed. Stop and enable the tunnel again.")))
      })
    })
  }

  private remove(key: string, entry: Entry) {
    entry.controller.abort()
    this.entries.delete(key)
    return entry.finished
  }

  stop(projectId: string, id: string) {
    const entry = this.entries.get(id)
    if (entry?.share.projectId === projectId && !entry.projects) this.remove(id, entry)
    return this.list(projectId)
  }

  close() { for (const { controller } of this.entries.values()) controller.abort() }
}
