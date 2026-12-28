import assert from "node:assert/strict"
import test from "node:test"
import {
  DEVICE_READING_STALE_MS,
  DEVICE_WARNING_SUSTAINED_MS,
  evaluateDeviceHealth,
  evaluateHealthSnapshot,
  isWarningHidden,
  hiddenWarningKey,
  recordDeviceReading,
} from "./deviceWarnings.ts"
import {
  parseCgroupPaths,
  parseCgroupStat,
  parseLoadavg,
  parseMeminfo,
  parseMountPoints,
  parseProcStat,
  parseProcStatusRss,
  sumProcessTreeMemory,
} from "../../hub/deviceResources.ts"

const GIB = 1024 ** 3
const MIB = 1024 ** 2

function healthyReading(sampledAt) {
  return {
    sampledAt,
    memory: { availableBytes: 6 * GIB, totalBytes: 16 * GIB },
    disks: [{ mount: "/", paths: ["/home/dev/repo"], includesHeliosData: true, freeBytes: 40 * GIB, totalBytes: 100 * GIB }],
    load: { load1: 1.2, load5: 1.0, load15: 0.8, cpus: 4 },
  }
}

test("sustained low memory, full disk, and overload each trigger after 3 readings spanning 60s", () => {
  const t0 = 1_700_000_000_000
  const lowReading = t => ({
    sampledAt: t,
    memory: { availableBytes: 300 * MIB, totalBytes: 8 * GIB, cgroupLimited: true },
    disks: [{ mount: "/work", paths: ["/work/app"], freeBytes: 1 * GIB, totalBytes: 50 * GIB }],
    load: { load1: 8.5, load5: 7.0, load15: 5.0, cpus: 4 },
  })

  let tracker = recordDeviceReading(undefined, lowReading(t0), t0)
  assert.deepEqual(evaluateDeviceHealth(tracker, t0).warnings, [])

  tracker = recordDeviceReading(tracker, lowReading(t0 + 30_000), t0 + 30_000)
  assert.deepEqual(evaluateDeviceHealth(tracker, t0 + 30_000).warnings, [])

  const t2 = t0 + DEVICE_WARNING_SUSTAINED_MS
  tracker = recordDeviceReading(tracker, lowReading(t2), t2)
  const evaluated = evaluateDeviceHealth(tracker, t2 + 1_000)
  assert.equal(evaluated.freshness, "current")
  assert.deepEqual(
    evaluated.warnings.map(w => [w.kind, w.label, w.stale, w.since]),
    [
      ["memory", "Low on memory", false, t0],
      ["disk", "Disk almost full", false, t0],
      ["load", "Overloaded", false, t0],
    ],
  )
})

test("brief busy spell stays silent: short spike, rapid checks under 60s, and recovery", () => {
  const t0 = 1_700_000_000_000
  const overloaded = t => ({
    ...healthyReading(t),
    load: { load1: 10, load5: 4, load15: 2, cpus: 4 },
  })

  // 3 rapid checks inside 20s (< 60s sustained threshold) must not warn.
  let tracker = recordDeviceReading(undefined, overloaded(t0), t0)
  tracker = recordDeviceReading(tracker, overloaded(t0 + 10_000), t0 + 10_000)
  tracker = recordDeviceReading(tracker, overloaded(t0 + 20_000), t0 + 20_000)
  assert.deepEqual(evaluateDeviceHealth(tracker, t0 + 20_000).warnings, [])

  // Recovery clears the streak so a later spike starts fresh.
  tracker = recordDeviceReading(tracker, healthyReading(t0 + 50_000), t0 + 50_000)
  tracker = recordDeviceReading(tracker, overloaded(t0 + 80_000), t0 + 80_000)
  assert.deepEqual(evaluateDeviceHealth(tracker, t0 + 80_000).warnings, [])
})

test("stale readings are marked stale and stale gaps never combine into a sustained warning", () => {
  const t0 = 1_700_000_000_000
  const lowMem = t => ({
    ...healthyReading(t),
    memory: { availableBytes: 200 * MIB, totalBytes: 8 * GIB },
  })

  // Gap larger than DEVICE_READING_STALE_MS breaks the streak.
  let tracker = recordDeviceReading(undefined, lowMem(t0), t0)
  tracker = recordDeviceReading(tracker, lowMem(t0 + 30_000), t0 + 30_000)
  const afterGap = t0 + 30_000 + DEVICE_READING_STALE_MS + 1_000
  tracker = recordDeviceReading(tracker, lowMem(afterGap), afterGap)
  assert.deepEqual(evaluateDeviceHealth(tracker, afterGap).warnings, [])

  // Once sustained, aging past DEVICE_READING_STALE_MS marks reading and warnings stale (never current).
  tracker = recordDeviceReading(tracker, lowMem(afterGap + 30_000), afterGap + 30_000)
  tracker = recordDeviceReading(tracker, lowMem(afterGap + 60_000), afterGap + 60_000)
  const fresh = evaluateDeviceHealth(tracker, afterGap + 65_000)
  assert.equal(fresh.freshness, "current")
  assert.equal(fresh.warnings[0].stale, false)

  const staleNow = afterGap + 60_000 + DEVICE_READING_STALE_MS + 1
  const stale = evaluateDeviceHealth(tracker, staleNow)
  assert.equal(stale.freshness, "stale")
  assert.equal(stale.warnings[0].stale, true)

  const clientReeval = evaluateHealthSnapshot(fresh, staleNow)
  assert.equal(clientReeval.freshness, "stale")
  assert.equal(clientReeval.warnings[0].stale, true)
})

test("missing readings report missing/unknown and never trigger warnings", () => {
  const t0 = 1_700_000_000_000
  assert.deepEqual(evaluateDeviceHealth(undefined, t0), { freshness: "missing", receivedAt: undefined, warnings: [] })

  // Older device sends no resources field.
  let tracker = recordDeviceReading(undefined, undefined, t0)
  assert.equal(evaluateDeviceHealth(tracker, t0).freshness, "missing")
  assert.deepEqual(evaluateDeviceHealth(tracker, t0).warnings, [])

  // Partial missing metrics do not trigger warnings or carry over stale streaks.
  const partial = t => ({ sampledAt: t, disks: [], load: { load1: 5, load5: 5, load15: 5, cpus: 0 } })
  tracker = recordDeviceReading(tracker, partial(t0 + 30_000), t0 + 30_000)
  tracker = recordDeviceReading(tracker, partial(t0 + 60_000), t0 + 60_000)
  tracker = recordDeviceReading(tracker, partial(t0 + 90_000), t0 + 90_000)
  assert.deepEqual(evaluateDeviceHealth(tracker, t0 + 90_000).warnings, [])
})

test("hiding a warning lasts until the condition clears and returns", () => {
  const t0 = 1_700_000_000_000
  const lowMem = t => ({ ...healthyReading(t), memory: { availableBytes: 256 * MIB, totalBytes: 8 * GIB } })

  let tracker = recordDeviceReading(undefined, lowMem(t0), t0)
  tracker = recordDeviceReading(tracker, lowMem(t0 + 30_000), t0 + 30_000)
  tracker = recordDeviceReading(tracker, lowMem(t0 + 60_000), t0 + 60_000)
  const first = evaluateDeviceHealth(tracker, t0 + 60_000).warnings[0]
  assert.equal(first.kind, "memory")

  const hidden = { [hiddenWarningKey("dev-1", first.kind)]: first.since }
  assert.equal(isWarningHidden(hidden, "dev-1", first), true)

  // Still breaching in the same episode stays hidden.
  tracker = recordDeviceReading(tracker, lowMem(t0 + 90_000), t0 + 90_000)
  const still = evaluateDeviceHealth(tracker, t0 + 90_000).warnings[0]
  assert.equal(isWarningHidden(hidden, "dev-1", still), true)

  // Clears on healthy reading, then returns as a new episode -> visible again.
  tracker = recordDeviceReading(tracker, healthyReading(t0 + 120_000), t0 + 120_000)
  assert.deepEqual(evaluateDeviceHealth(tracker, t0 + 120_000).warnings, [])

  const tReturn = t0 + 150_000
  tracker = recordDeviceReading(tracker, lowMem(tReturn), tReturn)
  tracker = recordDeviceReading(tracker, lowMem(tReturn + 30_000), tReturn + 30_000)
  tracker = recordDeviceReading(tracker, lowMem(tReturn + 60_000), tReturn + 60_000)
  const returned = evaluateDeviceHealth(tracker, tReturn + 60_000).warnings[0]
  assert.equal(isWarningHidden(hidden, "dev-1", returned), false)
})

test("Linux /proc, cgroup, mountinfo, and process-tree memory parsers", () => {
  assert.deepEqual(
    parseMeminfo("MemTotal:       16000000 kB\nMemFree:         1000000 kB\nMemAvailable:    4000000 kB\n"),
    { totalBytes: 16000000 * 1024, availableBytes: 4000000 * 1024 },
  )
  assert.deepEqual(
    parseMeminfo("MemTotal:        8000000 kB\nMemFree:          500000 kB\nBuffers:          200000 kB\nCached:           300000 kB\n"),
    { totalBytes: 8000000 * 1024, availableBytes: 1000000 * 1024 },
  )
  assert.deepEqual(parseCgroupPaths("0::/user.slice/helios.service\n"), { v2: "/user.slice/helios.service", v1Memory: undefined })
  assert.deepEqual(parseCgroupPaths("4:memory:/docker/abc\n2:cpu:/docker/abc\n"), { v2: undefined, v1Memory: "/docker/abc" })
  assert.equal(parseCgroupStat("anon 100\ninactive_file 4096\n", ["inactive_file"]), 4096)
  assert.deepEqual(parseLoadavg("3.25 2.10 1.50 2/312 9999"), [3.25, 2.1, 1.5])
  assert.deepEqual(parseMountPoints("22 1 8:1 / / rw - ext4 /dev/sda1 rw\n23 22 8:2 / /mnt/my\\040work rw - ext4 /dev/sdb1 rw\n"), ["/mnt/my work", "/"])
  assert.deepEqual(parseProcStat("42 (node (worker)) S 10 42 42 0 -1"), { state: "S", ppid: 10, sid: 42 })
  assert.equal(parseProcStatusRss("Name:\tnode\nVmRSS:\t  51200 kB\n"), 51200 * 1024)

  const entries = [
    { pid: 100, ppid: 1, sid: 100, rssBytes: 50 * MIB },   // hub service
    { pid: 200, ppid: 100, sid: 100, rssBytes: 20 * MIB }, // terminal bridge
    { pid: 201, ppid: 200, sid: 201, rssBytes: 10 * MIB }, // shell (setsid)
    { pid: 202, ppid: 1, sid: 201, rssBytes: 400 * MIB },  // reparented build job in shell's session
    { pid: 300, ppid: 100, sid: 300, rssBytes: 150 * MIB }, // shared Codex app-server
    { pid: 301, ppid: 300, sid: 300, rssBytes: 100 * MIB }, // tool child
    { pid: 400, ppid: 100, sid: 400, rssBytes: 600 * MIB }, // ACP agent
  ]
  const summed = sumProcessTreeMemory(entries, [
    { kind: "terminal", id: "term-1", pid: 200, directory: "/work/a" },
    { kind: "run", id: "run-a", pid: 300, directory: "/work/a" },
    { kind: "run", id: "run-b", pid: 300, directory: "/work/b" },
    { kind: "run", id: "run-acp", pid: 400, directory: "/work/c" },
  ], 100)

  assert.deepEqual(summed, [
    { kind: "run", id: "run-acp", directory: "/work/c", rssBytes: 600 * MIB },
    { kind: "terminal", id: "term-1", directory: "/work/a", rssBytes: 430 * MIB },
    { kind: "run", id: "run-a", directory: "/work/a", rssBytes: 250 * MIB, shared: true },
    { kind: "run", id: "run-b", directory: "/work/b", rssBytes: 250 * MIB, shared: true },
  ])
})
