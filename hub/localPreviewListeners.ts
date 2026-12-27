import { execFile } from "node:child_process"
import { lstat, readdir } from "node:fs/promises"
import { promisify } from "node:util"
import type { PreviewSnapshot } from "./previewDiscovery.ts"

const exec = promisify(execFile)
const options = { timeout: 4500, maxBuffer: 4 * 1024 * 1024, env: { LC_ALL: "C" } }
const cwdTtlMs = 60_000
const workerRetryMs = 5_000

const cwdCache = new Map<string, { cwd: string; expiresAt: number }>()
const workerCache = new Map<string, { signature: string; pending: boolean; terminals: Map<number, string> }>()

async function lsof(args: string[]) {
  try { return (await exec("/usr/sbin/lsof", args, options)).stdout }
  catch (error) {
    if ((error as { code?: unknown }).code === 1) return (error as { stdout: string }).stdout
    throw error
  }
}

async function workerDirectoryState(dir: string) {
  const names = await readdir(dir).catch(() => undefined)
  if (!names?.length) return { signature: "", count: 0, recent: false }
  names.sort()
  const now = Date.now()
  let recent = false
  const parts: string[] = []
  for (const name of names) {
    const info = await lstat(`${dir}/${name}`).catch(() => undefined)
    if (!info) continue
    if (now - info.ctimeMs < workerRetryMs) recent = true
    parts.push(`${name}:${info.dev}:${info.ino}`)
  }
  return { signature: parts.join("\n"), count: parts.length, recent }
}

export async function localPreviewListeners(profile?: "a" | "d"): Promise<PreviewSnapshot & { terminals: number[] }> {
  const uid = String(process.getuid!())
  const workerDir = profile ? `/tmp/ht-${uid}-${profile}` : ""
  const workerState = workerDir ? await workerDirectoryState(workerDir) : undefined
  const cachedWorkers = profile ? workerCache.get(profile) : undefined
  const scanWorkers = Boolean(
    profile && workerState?.signature &&
    (!cachedWorkers || cachedWorkers.signature !== workerState.signature || (cachedWorkers.pending && workerState.recent)),
  )
  const [{ stdout: processList }, sockets, workers] = await Promise.all([
    exec("/bin/ps", ["-axo", "pid=,ppid=,lstart="], options),
    lsof(["-nP", "-a", "-u", uid, "-iTCP", "-sTCP:LISTEN", "-F", "ptn"]),
    scanWorkers ? lsof(["-nP", "-a", "-u", uid, "-U", "-d", "0", "-F", "pn"]) : "",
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
  if (profile) {
    if (!workerState?.signature) {
      workerCache.delete(profile)
    } else if (scanWorkers) {
      const found = new Map<number, string>()
      for (const line of workers.split("\n")) {
        if (line.startsWith("p")) pid = Number(line.slice(1))
        if (line.startsWith(`n${workerDir}/`)) {
          const identity = identities.get(pid)
          if (identity) found.set(pid, identity)
        }
      }
      workerCache.set(profile, { signature: workerState.signature, pending: found.size < workerState.count, terminals: found })
      terminals.push(...found.keys())
    } else if (cachedWorkers) {
      for (const [workerPid, identity] of cachedWorkers.terminals) {
        if (identities.get(workerPid) === identity) terminals.push(workerPid)
        else cachedWorkers.terminals.delete(workerPid)
      }
    }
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
  const now = Date.now()
  for (const [key, entry] of cwdCache) {
    const split = key.indexOf("\0")
    const cachedPid = Number(key.slice(0, split))
    const cachedIdentity = key.slice(split + 1)
    if (entry.expiresAt <= now || identities.get(cachedPid) !== cachedIdentity) cwdCache.delete(key)
  }
  const missing: number[] = []
  for (const listenerPid of listeners.keys()) {
    const identity = identities.get(listenerPid)
    if (identity && !cwdCache.has(`${listenerPid}\0${identity}`)) missing.push(listenerPid)
  }
  if (missing.length) {
    const folders = await lsof(["-a", "-u", uid, "-p", missing.join(","), "-d", "cwd", "-F", "pn"])
    pid = 0
    for (const line of folders.split("\n")) {
      if (line.startsWith("p")) pid = Number(line.slice(1))
      if (!line.startsWith("n")) continue
      const identity = identities.get(pid)
      if (identity) cwdCache.set(`${pid}\0${identity}`, { cwd: line.slice(1), expiresAt: now + cwdTtlMs })
    }
  }
  const ports: PreviewSnapshot["ports"] = []
  for (const [listenerPid, entries] of listeners) {
    const identity = identities.get(listenerPid)
    const cached = identity ? cwdCache.get(`${listenerPid}\0${identity}`) : undefined
    if (!identity || !cached) continue
    for (const listener of entries.values()) ports.push({ pid: listenerPid, cwd: cached.cwd, identity, ...listener })
  }
  return { processes, ports, terminals }
}
