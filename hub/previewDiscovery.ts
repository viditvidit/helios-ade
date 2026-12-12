import { execFile } from "node:child_process"
import { realpath } from "node:fs/promises"
import { relative, isAbsolute } from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"
import type { Runtime } from "./runtime.ts"
import type { HostTerminals } from "./hostTerminals.ts"
import { localPreviewListeners } from "./localPreviewListeners.ts"

type Process = [pid: number, parent: number, session: number, identity: string]
type Socket = { pid: number; port: number; address: "127.0.0.1" | "::1"; cwd: string; identity: string }
export type PreviewSnapshot = { processes: Process[]; ports: Socket[] }
export type DiscoveredPort = Omit<Socket, "pid" | "cwd" | "identity"> & { directory: string; runId?: string }
type Owner = { pid: number; directory: string; terminal?: boolean; runId?: string }
const exec = promisify(execFile)

function previewWithin(root: string, child: string) {
  const path = relative(root, child)
  return child.startsWith("/") && !isAbsolute(path) && path !== ".." && !path.startsWith("../")
}

export class PreviewDiscovery {
  private known = new Map<string, DiscoveredPort>()
  private scan?: Promise<DiscoveredPort[]>
  private runtime: Runtime
  private terminals: HostTerminals
  private desktopProfile?: "a" | "d"

  constructor(runtime: Runtime, terminals: HostTerminals, desktopProfile?: "a" | "d") {
    this.runtime = runtime
    this.terminals = terminals
    this.desktopProfile = desktopProfile
  }
  list(localDirectories?: readonly string[]) {
    this.scan ??= this.refresh(localDirectories).finally(() => { this.scan = undefined })
    return this.scan
  }
  private async refresh(localDirectories?: readonly string[]) {
    const owners: Owner[] = [...this.terminals.previewProcesses(), ...this.runtime.previewProcesses()]
    let snapshot: PreviewSnapshot
    if (process.platform === "darwin" && localDirectories?.length) {
      const local = await localPreviewListeners(this.desktopProfile)
      snapshot = local
      for (const pid of local.terminals) for (const directory of localDirectories) owners.push({ pid, directory, terminal: true })
    } else if (process.platform === "linux") {
      // Nothing can match a listener without an owner or a remembered port, so skip the Python scan.
      if (!owners.length && !this.known.size) return []
      const script = fileURLToPath(new URL("./preview_listeners.py", import.meta.url))
      const { stdout } = await exec("python3", [script], { timeout: 4500, maxBuffer: 4 * 1024 * 1024 })
      snapshot = JSON.parse(stdout) as PreviewSnapshot
    } else return []
    const byPid = new Map(snapshot.processes.map(row => [row[0], row]))
    const canonical = new Map(await Promise.all([...new Set([...owners, ...this.known.values()].map(owner => owner.directory))].map(async directory =>
      [directory, await realpath(directory).catch(() => directory)] as const)))
    const next = new Map<string, DiscoveredPort>()
    for (const socket of snapshot.ports) {
      const key = JSON.stringify([socket.pid, socket.identity, socket.address, socket.port])
      const ancestors = new Set<number>()
      for (let pid = socket.pid; pid > 1 && !ancestors.has(pid); pid = byPid.get(pid)?.[1] ?? 0) ancestors.add(pid)
      const matching = owners.filter(owner => (ancestors.has(owner.pid) || owner.terminal &&
        byPid.get(socket.pid)?.[2] === owner.pid) && previewWithin(canonical.get(owner.directory)!, socket.cwd))
        .sort((left, right) => right.directory.length - left.directory.length)
      const owner = matching[0]
      const previous = this.known.get(key)
      if (owner) {
        const runIds = new Set(matching.filter(match => match.directory === owner.directory && match.runId).map(match => match.runId))
        next.set(key, { directory: owner.directory, port: socket.port, address: socket.address,
          runId: runIds.size === 1 ? [...runIds][0] : previous?.directory === owner.directory ? previous.runId : undefined })
      } else if (previous && previewWithin(canonical.get(previous.directory)!, socket.cwd)) next.set(key, previous)
    }
    this.known = next
    return [...next.values()]
  }
}
