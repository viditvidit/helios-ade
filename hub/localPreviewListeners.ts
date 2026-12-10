import { execFile } from "node:child_process"
import { promisify } from "node:util"
import type { PreviewSnapshot } from "./previewDiscovery.ts"

const exec = promisify(execFile)
const options = { timeout: 4500, maxBuffer: 4 * 1024 * 1024, env: { LC_ALL: "C" } }

async function lsof(args: string[]) {
  try { return (await exec("/usr/sbin/lsof", args, options)).stdout }
  catch (error) {
    if ((error as { code?: unknown }).code === 1) return (error as { stdout: string }).stdout
    throw error
  }
}

export async function localPreviewListeners(profile?: "a" | "d"): Promise<PreviewSnapshot & { terminals: number[] }> {
  const uid = String(process.getuid!())
  const [{ stdout: processList }, sockets, workers] = await Promise.all([
    exec("/bin/ps", ["-axo", "pid=,ppid=,lstart="], options),
    lsof(["-nP", "-a", "-u", uid, "-iTCP", "-sTCP:LISTEN", "-F", "ptn"]),
    profile ? lsof(["-nP", "-a", "-u", uid, "-U", "-d", "0", "-F", "pn"]) : "",
  ])
  const processes: PreviewSnapshot["processes"] = []
  const identities = new Map<number, string>()
  for (const line of processList.split("\n")) {
    const [, pidField, parentField, identity] = /^\s*(\d+)\s+(\d+)\s+(\S.*)$/.exec(line) ?? []
    if (!identity) continue
    const pid = Number(pidField), parent = Number(parentField)
    identities.set(pid, identity)
    processes.push([pid, parent, 0, identity])
  }

  const listeners = new Map<number, Map<number, { port: number; address: "127.0.0.1" | "::1" }>>()
  let pid = 0, family = ""
  // The desktop passes the profile's private terminal worker socket on fd 0.
  const terminals: number[] = []
  for (const line of workers.split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1))
    if (line.startsWith(`n/tmp/ht-${uid}-${profile}/`) && identities.has(pid)) terminals.push(pid)
  }
  pid = 0
  for (const line of sockets.split("\n")) {
    const tag = line[0], value = line.slice(1)
    if (tag === "p") pid = Number(value)
    if (tag === "f" || tag === "p") family = ""
    if (tag === "t") family = value
    if (tag !== "n" || !identities.has(pid)) continue
    const match = /^(\*|127\.0\.0\.1|\[::1?\]):(\d+)$/.exec(value)
    if (!match || (family !== "IPv4" && family !== "IPv6")) continue
    const port = Number(match[2]), address = family === "IPv6" ? "::1" : "127.0.0.1"
    const entries = listeners.get(pid) ?? new Map()
    if (!entries.has(port) || address === "127.0.0.1") entries.set(port, { port, address })
    listeners.set(pid, entries)
  }
  const ports: PreviewSnapshot["ports"] = []
  if (listeners.size) {
    const folders = await lsof(["-a", "-u", uid, "-p", [...listeners.keys()].join(","), "-d", "cwd", "-F", "pn"])
    for (const line of folders.split("\n")) {
      if (line.startsWith("p")) pid = Number(line.slice(1))
      if (!line.startsWith("n")) continue
      const cwd = line.slice(1), identity = identities.get(pid)
      if (!identity) continue
      for (const listener of listeners.get(pid)?.values() ?? []) ports.push({ pid, cwd, identity, ...listener })
    }
  }
  return { processes, ports, terminals }
}
