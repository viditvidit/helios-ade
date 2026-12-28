export type DeviceMemoryReading = {
  availableBytes: number
  totalBytes: number
  cgroupLimited?: boolean
}

export type DeviceDiskReading = {
  /** Mount point when known, otherwise a checked path on that filesystem. */
  mount: string
  /** Registered checkout paths on this filesystem. */
  paths: string[]
  includesHeliosData?: boolean
  freeBytes: number
  totalBytes: number
}

export type DeviceLoadReading = {
  load1: number
  load5: number
  load15: number
  cpus: number
}

export type DeviceProcessMemory = {
  kind: "run" | "terminal"
  /** Run ID for chats (`run`), terminal session ID for shells (`terminal`). */
  id: string
  /** Coordinator chat ID resolved from `id` for `run` entries. */
  threadId?: string
  /** Only interactive shells have a stop-capable owner. */
  owner?: number
  directory: string
  rssBytes: number
  /** True when multiple active runs share one provider process (e.g. Codex app-server). */
  shared?: boolean
}

export type DeviceResources = {
  sampledAt: number
  memory?: DeviceMemoryReading
  disks?: DeviceDiskReading[]
  load?: DeviceLoadReading
  processes?: DeviceProcessMemory[]
}

export type DeviceWarningKind = "memory" | "disk" | "load"

export const DEVICE_WARNING_LABELS: Record<DeviceWarningKind, string> = {
  memory: "Low on memory",
  disk: "Disk almost full",
  load: "Overloaded",
}

export const DEVICE_HEALTH_POLL_MS = 30_000
export const DEVICE_WARNING_MIN_SAMPLES = 3
export const DEVICE_WARNING_SUSTAINED_MS = 60_000
export const DEVICE_READING_STALE_MS = 120_000

const MIB = 1024 ** 2
const GIB = 1024 ** 3

export type WarningStreak = {
  since: number
  lastAt: number
  samples: number
  active: boolean
}

export type DeviceHealthTracker = {
  receivedAt?: number
  reading?: DeviceResources
  streaks: Partial<Record<DeviceWarningKind, WarningStreak>>
}

export type DeviceWarning = {
  kind: DeviceWarningKind
  label: string
  /** Timestamp when this sustained episode started; used to keep hiding scoped until it clears and returns. */
  since: number
  stale: boolean
}

export type DeviceHealthSnapshot = {
  freshness: "current" | "stale" | "missing"
  receivedAt?: number
  reading?: DeviceResources
  warnings: DeviceWarning[]
}

export function isMemoryLow(memory?: DeviceMemoryReading): boolean | undefined {
  if (!memory || !Number.isFinite(memory.availableBytes) || !Number.isFinite(memory.totalBytes) || memory.totalBytes <= 0) {
    return undefined
  }
  const available = Math.max(0, memory.availableBytes)
  const ratio = available / memory.totalBytes
  return (available < 512 * MIB && ratio < 0.25) || (ratio < 0.1 && available < 2 * GIB)
}

export function isDiskAlmostFull(disk: DeviceDiskReading): boolean {
  if (!Number.isFinite(disk.freeBytes) || !Number.isFinite(disk.totalBytes) || disk.totalBytes <= 0) return false
  const free = Math.max(0, disk.freeBytes)
  const ratio = free / disk.totalBytes
  return (free < 2 * GIB && ratio < 0.2) || (ratio < 0.05 && free < 10 * GIB)
}

export function areDisksAlmostFull(disks?: DeviceDiskReading[]): boolean | undefined {
  if (!disks?.length) return undefined
  const valid = disks.filter(disk => Number.isFinite(disk.freeBytes) && Number.isFinite(disk.totalBytes) && disk.totalBytes > 0)
  if (!valid.length) return undefined
  return valid.some(isDiskAlmostFull)
}

export function isLoadOverloaded(load?: DeviceLoadReading): boolean | undefined {
  if (!load || !Number.isFinite(load.load1) || !Number.isFinite(load.cpus) || load.cpus <= 0) return undefined
  return load.load1 / load.cpus >= 2
}

const checks: Record<DeviceWarningKind, (reading: DeviceResources) => boolean | undefined> = {
  memory: reading => isMemoryLow(reading.memory),
  disk: reading => areDisksAlmostFull(reading.disks),
  load: reading => isLoadOverloaded(reading.load),
}

export const DEVICE_WARNING_ORDER: readonly DeviceWarningKind[] = ["memory", "disk", "load"]

export function recordDeviceReading(
  previous: DeviceHealthTracker | undefined,
  reading: DeviceResources | undefined,
  receivedAt: number,
): DeviceHealthTracker {
  if (!reading) {
    return { receivedAt, reading: undefined, streaks: {} }
  }
  const streaks: Partial<Record<DeviceWarningKind, WarningStreak>> = {}
  for (const kind of DEVICE_WARNING_ORDER) {
    const breached = checks[kind](reading)
    if (breached !== true) continue
    const prior = previous?.streaks[kind]
    if (prior && receivedAt >= prior.lastAt && receivedAt - prior.lastAt <= DEVICE_READING_STALE_MS) {
      const samples = prior.samples + 1
      const active = prior.active || (samples >= DEVICE_WARNING_MIN_SAMPLES && receivedAt - prior.since >= DEVICE_WARNING_SUSTAINED_MS)
      streaks[kind] = { since: prior.since, lastAt: receivedAt, samples, active }
    } else {
      streaks[kind] = { since: receivedAt, lastAt: receivedAt, samples: 1, active: false }
    }
  }
  return { receivedAt, reading, streaks }
}

export function evaluateDeviceHealth(
  tracker: DeviceHealthTracker | undefined,
  now: number,
): DeviceHealthSnapshot {
  if (!tracker?.reading || tracker.receivedAt === undefined) {
    return { freshness: "missing", receivedAt: tracker?.receivedAt, warnings: [] }
  }
  const stale = now - tracker.receivedAt > DEVICE_READING_STALE_MS
  const warnings: DeviceWarning[] = []
  for (const kind of DEVICE_WARNING_ORDER) {
    const streak = tracker.streaks[kind]
    if (!streak?.active) continue
    warnings.push({ kind, label: DEVICE_WARNING_LABELS[kind], since: streak.since, stale })
  }
  return {
    freshness: stale ? "stale" : "current",
    receivedAt: tracker.receivedAt,
    reading: tracker.reading,
    warnings,
  }
}

/** Re-evaluates staleness against the client's current clock so an old reading is never shown as current. */
export function evaluateHealthSnapshot(
  snapshot: DeviceHealthSnapshot | undefined,
  now: number,
): DeviceHealthSnapshot {
  if (!snapshot?.reading || snapshot.receivedAt === undefined) {
    return { freshness: "missing", receivedAt: snapshot?.receivedAt, warnings: [] }
  }
  const stale = snapshot.freshness === "stale" || now - snapshot.receivedAt > DEVICE_READING_STALE_MS
  return {
    ...snapshot,
    freshness: stale ? "stale" : "current",
    warnings: snapshot.warnings.map(warning => ({ ...warning, stale })),
  }
}

export type HiddenDeviceWarnings = Record<string, number>

export const hiddenWarningKey = (hostId: string, kind: DeviceWarningKind) => `${hostId}:${kind}`

export function isWarningHidden(
  hidden: HiddenDeviceWarnings,
  hostId: string,
  warning: Pick<DeviceWarning, "kind" | "since">,
) {
  return hidden[hiddenWarningKey(hostId, warning.kind)] === warning.since
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "Unknown"
  if (bytes >= GIB) return `${(bytes / GIB).toFixed(bytes >= 10 * GIB ? 0 : 1)} GiB`
  if (bytes >= MIB) return `${Math.round(bytes / MIB)} MiB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KiB`
  return `${Math.round(bytes)} B`
}

export function formatReadingAge(receivedAt: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - receivedAt) / 1000))
  if (seconds < 5) return "just now"
  if (seconds < 60) return `${seconds}s ago`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}
