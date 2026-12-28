import { readdir, readFile, realpath, stat, statfs } from "node:fs/promises"
import { availableParallelism, cpus, loadavg } from "node:os"
import { posix } from "node:path"
import { isMemoryLow, areDisksAlmostFull, isLoadOverloaded } from "../src/shared/deviceWarnings.ts"
import type {
  DeviceDiskReading,
  DeviceLoadReading,
  DeviceMemoryReading,
  DeviceProcessMemory,
  DeviceResources,
} from "../src/shared/deviceWarnings.ts"

export type ProcessOwner = {
  kind: "run" | "terminal"
  id: string
  pid: number
  directory: string
}

export type ProcEntry = {
  pid: number
  ppid: number
  sid: number
  rssBytes: number
}

const PROC_BATCH = 32
const MAX_CHECKED_PATHS = 64
const MAX_PROCESS_CONSUMERS = 10

function readText(path: string) {
  return readFile(path, "utf8").catch(() => undefined)
}

export function parseMeminfo(text: string): { totalBytes: number; availableBytes: number } | undefined {
  const values = new Map<string, number>()
  for (const line of text.split("\n")) {
    const match = /^(\w+):\s+(\d+)\s*kB/i.exec(line)
    if (match) values.set(match[1], Number(match[2]) * 1024)
  }
  const totalBytes = values.get("MemTotal")
  if (!totalBytes || totalBytes <= 0) return undefined
  const direct = values.get("MemAvailable")
  if (direct !== undefined) return { totalBytes, availableBytes: Math.min(direct, totalBytes) }
  const free = values.get("MemFree")
  if (free === undefined) return undefined
  const fallback = free + (values.get("Buffers") ?? 0) + (values.get("Cached") ?? 0)
  return { totalBytes, availableBytes: Math.min(fallback, totalBytes) }
}

export function parseCgroupPaths(text: string): { v2?: string; v1Memory?: string } {
  let v2: string | undefined
  let v1Memory: string | undefined
  for (const raw of text.split("\n")) {
    const line = raw.trim()
    if (!line) continue
    const first = line.indexOf(":")
    const second = first >= 0 ? line.indexOf(":", first + 1) : -1
    if (first < 0 || second < 0) continue
    const hierarchy = line.slice(0, first)
    const controllers = line.slice(first + 1, second)
    const path = line.slice(second + 1)
    if (hierarchy === "0" && controllers === "") v2 = path
    else if (controllers.split(",").includes("memory")) v1Memory = path
  }
  return { v2, v1Memory }
}

function parseInteger(text: string | undefined): number | undefined {
  if (!text) return undefined
  const trimmed = text.trim()
  if (!/^\d+$/.test(trimmed)) return undefined
  const value = Number(trimmed)
  return Number.isSafeInteger(value) ? value : undefined
}

export function parseCgroupStat(text: string | undefined, keys: readonly string[]): number {
  if (!text) return 0
  const map = new Map<string, number>()
  for (const line of text.split("\n")) {
    const match = /^(\S+)\s+(\d+)$/.exec(line.trim())
    if (match) map.set(match[1], Number(match[2]))
  }
  for (const key of keys) {
    const value = map.get(key)
    if (value !== undefined && Number.isFinite(value)) return value
  }
  return 0
}

function cgroupHierarchyDirs(root: string, relativePath: string): string[] {
  const normalized = posix.normalize("/" + relativePath)
  const dirs: string[] = []
  let current = normalized
  while (true) {
    dirs.push(current === "/" ? root : posix.join(root, current))
    if (current === "/") break
    current = posix.dirname(current)
  }
  return [...new Set(dirs)]
}

async function readMemory(): Promise<DeviceMemoryReading | undefined> {
  if (process.platform !== "linux") return undefined
  const meminfo = await readText("/proc/meminfo")
  if (!meminfo) return undefined
  const host = parseMeminfo(meminfo)
  if (!host) return undefined

  let totalBytes = host.totalBytes
  let availableBytes = host.availableBytes
  let cgroupLimited = false

  const cgroupText = await readText("/proc/self/cgroup")
  if (cgroupText) {
    const { v2, v1Memory } = parseCgroupPaths(cgroupText)
    if (v2 !== undefined) {
      for (const dir of cgroupHierarchyDirs("/sys/fs/cgroup", v2)) {
        const limit = parseInteger(await readText(`${dir}/memory.max`))
        if (!limit || limit <= 0 || limit >= host.totalBytes) continue
        const current = parseInteger(await readText(`${dir}/memory.current`))
        if (current === undefined) continue
        const inactiveFile = parseCgroupStat(await readText(`${dir}/memory.stat`), ["inactive_file"])
        const used = Math.max(0, current - Math.min(current, inactiveFile))
        const cgroupAvail = Math.max(0, limit - used)
        totalBytes = Math.min(totalBytes, limit)
        availableBytes = Math.min(availableBytes, cgroupAvail)
        cgroupLimited = true
      }
    } else if (v1Memory !== undefined) {
      for (const dir of cgroupHierarchyDirs("/sys/fs/cgroup/memory", v1Memory)) {
        const limit = parseInteger(await readText(`${dir}/memory.limit_in_bytes`))
        if (!limit || limit <= 0 || limit >= host.totalBytes) continue
        const usage = parseInteger(await readText(`${dir}/memory.usage_in_bytes`))
        if (usage === undefined) continue
        const inactiveFile = parseCgroupStat(await readText(`${dir}/memory.stat`), ["total_inactive_file", "inactive_file"])
        const used = Math.max(0, usage - Math.min(usage, inactiveFile))
        const cgroupAvail = Math.max(0, limit - used)
        totalBytes = Math.min(totalBytes, limit)
        availableBytes = Math.min(availableBytes, cgroupAvail)
        cgroupLimited = true
      }
    }
  }

  return {
    availableBytes: Math.min(availableBytes, totalBytes),
    totalBytes,
    ...(cgroupLimited ? { cgroupLimited: true } : {}),
  }
}

function unescapeMountPath(value: string) {
  return value.replace(/\\([0-7]{3})/g, (_, oct: string) => String.fromCharCode(parseInt(oct, 8)))
}

export function parseMountPoints(text: string): string[] {
  const mounts: string[] = []
  for (const line of text.split("\n")) {
    if (!line) continue
    const fields = line.split(" ")
    if (fields.length >= 5) mounts.push(unescapeMountPath(fields[4]))
  }
  return [...new Set(mounts)].sort((a, b) => b.length - a.length)
}

function mountForPath(target: string, mounts: readonly string[]): string {
  for (const mount of mounts) {
    if (mount === "/" || target === mount || target.startsWith(mount + "/")) return mount
  }
  return target
}

async function readDisks(checkoutPaths: readonly string[], dataDirectory: string): Promise<DeviceDiskReading[] | undefined> {
  const clean = [dataDirectory, ...checkoutPaths]
    .filter(path => typeof path === "string" && path.startsWith("/") && !path.includes("\0"))
  const unique = [...new Set(clean)].slice(0, MAX_CHECKED_PATHS)
  if (!unique.length) return undefined

  const mountinfo = process.platform === "linux" ? await readText("/proc/self/mountinfo") : undefined
  const mounts = mountinfo ? parseMountPoints(mountinfo) : []
  const byDev = new Map<string, DeviceDiskReading>()

  for (const target of unique) {
    try {
      const resolved = await realpath(target).catch(() => target)
      const [info, fs] = await Promise.all([stat(resolved), statfs(resolved)])
      const totalBytes = fs.blocks * fs.bsize
      const freeBytes = fs.bavail * fs.bsize
      if (!Number.isFinite(totalBytes) || !Number.isFinite(freeBytes) || totalBytes <= 0) continue
      const key = String(info.dev)
      const isData = target === dataDirectory
      const existing = byDev.get(key)
      if (existing) {
        if (isData) existing.includesHeliosData = true
        else if (!existing.paths.includes(target)) existing.paths.push(target)
      } else {
        byDev.set(key, {
          mount: mounts.length ? mountForPath(resolved, mounts) : resolved,
          paths: isData ? [] : [target],
          ...(isData ? { includesHeliosData: true } : {}),
          freeBytes,
          totalBytes,
        })
      }
    } catch {
      // Skip paths that no longer exist or cannot be inspected.
    }
  }
  return byDev.size ? [...byDev.values()] : undefined
}

function readLoad(): DeviceLoadReading | undefined {
  if (process.platform !== "linux") return undefined
  const parsed = loadavg()
  const count = typeof availableParallelism === "function" ? availableParallelism() : cpus().length
  if (!count || count <= 0 || !parsed.every(Number.isFinite)) return undefined
  return { load1: parsed[0], load5: parsed[1], load15: parsed[2], cpus: count }
}

export function parseProcStat(text: string): { state: string; ppid: number; sid: number } | undefined {
  const end = text.lastIndexOf(")")
  if (end < 0) return undefined
  const fields = text.slice(end + 1).trim().split(/\s+/)
  if (fields.length < 4) return undefined
  const ppid = Number(fields[1])
  const sid = Number(fields[3])
  if (!Number.isInteger(ppid) || !Number.isInteger(sid)) return undefined
  return { state: fields[0], ppid, sid }
}

export function parseProcStatusRss(text: string): number {
  const match = /^VmRSS:\s*(\d+)\s*kB/m.exec(text)
  return match ? Number(match[1]) * 1024 : 0
}

export function processTrees(
  entries: readonly ProcEntry[],
  owners: readonly ProcessOwner[],
  servicePid?: number,
) {
  const byPid = new Map<number, ProcEntry>()
  const children = new Map<number, number[]>()
  const bySession = new Map<number, number[]>()
  for (const entry of entries) {
    byPid.set(entry.pid, entry)
    const kids = children.get(entry.ppid)
    if (kids) kids.push(entry.pid)
    else children.set(entry.ppid, [entry.pid])
    const sess = bySession.get(entry.sid)
    if (sess) sess.push(entry.pid)
    else bySession.set(entry.sid, [entry.pid])
  }

  const runPidCounts = new Map<number, number>()
  for (const owner of owners) {
    if (owner.kind === "run") runPidCounts.set(owner.pid, (runPidCounts.get(owner.pid) ?? 0) + 1)
  }

  const serviceSid = servicePid !== undefined ? byPid.get(servicePid)?.sid : undefined
  const results = []
  for (const owner of owners) {
    if (!byPid.has(owner.pid)) continue
    const visited = new Set<number>([owner.pid])
    const queue = [owner.pid]
    while (queue.length) {
      const current = queue.pop()!
      const info = byPid.get(current)
      for (const child of children.get(current) ?? []) {
        if (!visited.has(child)) { visited.add(child); queue.push(child) }
      }
      // Terminal shells and detached subshells start their own session; include jobs reparented inside that session.
      if (info && info.sid === current && current !== serviceSid) {
        for (const member of bySession.get(current) ?? []) {
          if (!visited.has(member)) { visited.add(member); queue.push(member) }
        }
      }
    }
    results.push({
      kind: owner.kind,
      id: owner.id,
      directory: owner.directory,
      members: [...visited].map(pid => byPid.get(pid)!),
      ...(owner.kind === "run" && (runPidCounts.get(owner.pid) ?? 0) > 1 ? { shared: true } : {}),
    })
  }
  return results
}

export function sumProcessTreeMemory(trees: ReturnType<typeof processTrees>): DeviceProcessMemory[] {
  return trees.map(({ members, ...owner }) => ({
    ...owner, rssBytes: members.reduce((sum, entry) => sum + entry.rssBytes, 0),
  })).sort((a, b) => b.rssBytes - a.rssBytes).slice(0, MAX_PROCESS_CONSUMERS)
}

async function readProcessMemory(owners: readonly ProcessOwner[]): Promise<DeviceProcessMemory[] | undefined> {
  if (process.platform !== "linux") return undefined
  if (!owners.length) return []
  let names: string[]
  try { names = await readdir("/proc") }
  catch { return undefined }
  const pids = names.filter(name => /^\d+$/.test(name)).map(Number)
  const entries: ProcEntry[] = []
  for (let i = 0; i < pids.length; i += PROC_BATCH) {
    const batch = pids.slice(i, i + PROC_BATCH)
    const rows = await Promise.all(batch.map(async pid => {
      const statText = await readText(`/proc/${pid}/stat`)
      if (!statText) return undefined
      const parsed = parseProcStat(statText)
      if (!parsed || parsed.state === "Z") return undefined
      return { pid, ppid: parsed.ppid, sid: parsed.sid, rssBytes: 0 }
    }))
    for (const row of rows) if (row) entries.push(row)
  }
  const trees = processTrees(entries, owners, process.pid)
  const members = [...new Set(trees.flatMap(tree => tree.members))]
  for (let i = 0; i < members.length; i += PROC_BATCH) {
    await Promise.all(members.slice(i, i + PROC_BATCH).map(async entry => {
      entry.rssBytes = parseProcStatusRss(await readText(`/proc/${entry.pid}/status`) ?? "")
    }))
  }
  return sumProcessTreeMemory(trees)
}

export async function collectDeviceResources(options: {
  checkoutPaths: readonly string[]
  dataDirectory: string
  owners: readonly ProcessOwner[]
}): Promise<DeviceResources> {
  const [memory, disks, load] = await Promise.all([
    readMemory(),
    readDisks(options.checkoutPaths, options.dataDirectory),
    readLoad(),
  ])
  const processes = isMemoryLow(memory) || areDisksAlmostFull(disks) || isLoadOverloaded(load)
    ? await readProcessMemory(options.owners) : undefined
  return {
    sampledAt: Date.now(),
    ...(memory ? { memory } : {}),
    ...(disks ? { disks } : {}),
    ...(load ? { load } : {}),
    ...(processes ? { processes } : {}),
  }
}
