import { execFile } from "node:child_process"
import { constants } from "node:fs"
import { access, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { promisify } from "node:util"
import { npmInstallEnvironment } from "./releaseInstall.ts"
import type {
  PlatformCapability,
  SimulatorDevice,
  SimulatorDeviceState,
  SimulatorHostCapabilities,
  SimulatorToolStatus,
} from "../src/shared/simulator.ts"

const execute = promisify(execFile)

export const DEVICE_HUB_INPUT_KEY = "com.apple.coredevice.dtuhidd.active"
const MIN_NODE_MAJOR = 22
const MIN_NODE_MINOR = 12
const INSTALL_TIMEOUT_MS = 10 * 60_000

export type SimulatorToolName = "expo-device-hub" | "agent-device"

type ToolSpec = {
  name: SimulatorToolName
  version: string
  entry: readonly string[]
}

const versionsUrl = new URL("./simulatorVersions.json", import.meta.url)

export async function readPinnedVersions(): Promise<Record<SimulatorToolName, string>> {
  try {
    const raw = JSON.parse(await readFile(versionsUrl, "utf8")) as Record<string, string>
    return {
      "expo-device-hub": raw["expo-device-hub"] ?? "0.30.0",
      "agent-device": raw["agent-device"] ?? "0.22.21",
    }
  } catch {
    return {
      "expo-device-hub": "0.30.0",
      "agent-device": "0.22.21",
    }
  }
}

export function simulatorRuntimeDir(dataDirectory: string) {
  return join(dataDirectory, "runtime", "simulator")
}

export type SimulatorToolPaths = {
  installDir: string
  entryPath: string
  sentinelPath: string
}

export function toolPaths(dataDirectory: string, spec: ToolSpec): SimulatorToolPaths {
  const installDir = join(simulatorRuntimeDir(dataDirectory), spec.name, spec.version)
  return {
    installDir,
    entryPath: join(installDir, "node_modules", spec.name, ...spec.entry),
    sentinelPath: join(installDir, ".install-complete"),
  }
}

export async function toolSpecs(): Promise<Record<SimulatorToolName, ToolSpec>> {
  const versions = await readPinnedVersions()
  return {
    "expo-device-hub": {
      name: "expo-device-hub",
      version: versions["expo-device-hub"],
      entry: ["dist", "server", "cli.mjs"],
    },
    "agent-device": {
      name: "agent-device",
      version: versions["agent-device"],
      entry: ["bin", "agent-device.mjs"],
    },
  }
}

async function fileExists(path: string) {
  try {
    await access(path, constants.F_OK)
    return true
  } catch {
    return false
  }
}

async function isExecutable(path: string) {
  try {
    await access(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

export function parseNodeVersion(version = process.versions.node) {
  const [major = 0, minor = 0] = version.replace(/^v/, "").split(".").map(Number)
  return {
    version: version.replace(/^v/, ""),
    supported: major > MIN_NODE_MAJOR || (major === MIN_NODE_MAJOR && minor >= MIN_NODE_MINOR),
  }
}

export async function isToolInstalled(dataDirectory: string, spec: ToolSpec): Promise<boolean> {
  const paths = toolPaths(dataDirectory, spec)
  if (!(await fileExists(paths.entryPath))) return false
  try {
    const sentinel = (await readFile(paths.sentinelPath, "utf8")).trim()
    return sentinel === spec.version
  } catch {
    return false
  }
}

export async function inspectToolStatus(dataDirectory: string, name: SimulatorToolName, installing = false): Promise<SimulatorToolStatus> {
  const specs = await toolSpecs()
  const spec = specs[name]
  const installed = await isToolInstalled(dataDirectory, spec)
  return {
    name,
    pinnedVersion: spec.version,
    installedVersion: installed ? spec.version : undefined,
    installed,
    updateAvailable: false,
    ...(installing ? { installing: true } : {}),
  }
}

const installLocks = new Map<string, Promise<SimulatorToolPaths>>()

export async function ensureSimulatorTool(dataDirectory: string, name: SimulatorToolName): Promise<SimulatorToolPaths> {
  const specs = await toolSpecs()
  const spec = specs[name]
  const paths = toolPaths(dataDirectory, spec)
  if (await isToolInstalled(dataDirectory, spec)) return paths

  const key = `${dataDirectory}:${name}:${spec.version}`
  const existing = installLocks.get(key)
  if (existing) return existing

  const job = (async () => {
    const parentDir = dirname(paths.installDir)
    await mkdir(parentDir, { recursive: true, mode: 0o700 })
    const stagingDir = await mkdtemp(join(parentDir, ".staging-"))
    try {
      await execute(
        process.platform === "win32" ? "npm.cmd" : "npm",
        ["install", "--prefix", stagingDir, "--no-fund", "--no-audit", `${spec.name}@${spec.version}`],
        { timeout: INSTALL_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024, cwd: stagingDir, env: npmInstallEnvironment(process.env) },
      ).catch(error => {
        const err = error as NodeJS.ErrnoException & { stderr?: string }
        if (err.code === "ENOENT") {
          throw new Error("Simulator helpers require npm on PATH. Install Node.js 22.12+ and retry.")
        }
        const detail = err.stderr?.trim() || err.message || "unknown error"
        throw new Error(`Installing ${spec.name}@${spec.version} failed: ${detail.slice(0, 300)}`)
      })
      const stagedEntry = join(stagingDir, "node_modules", spec.name, ...spec.entry)
      if (!(await fileExists(stagedEntry))) {
        throw new Error(`Installed ${spec.name}@${spec.version} is missing ${spec.entry.join("/")}`)
      }
      await writeFile(join(stagingDir, ".install-complete"), `${spec.version}\n`, "utf8")
      await rm(paths.installDir, { recursive: true, force: true })
      await rename(stagingDir, paths.installDir)
      return paths
    } catch (error) {
      await rm(stagingDir, { recursive: true, force: true }).catch(() => {})
      throw error
    }
  })()

  installLocks.set(key, job)
  try {
    return await job
  } finally {
    if (installLocks.get(key) === job) installLocks.delete(key)
  }
}

export async function resolveAndroidSdk(env: NodeJS.ProcessEnv = process.env): Promise<{
  sdkDir?: string
  adb?: string
  emulator?: string
}> {
  const home = homedir()
  const candidates = [
    env.ANDROID_HOME,
    env.ANDROID_SDK_ROOT,
    join(home, "Library", "Android", "sdk"),
    join(home, "Android", "Sdk"),
  ].filter((value): value is string => Boolean(value))

  let sdkDir: string | undefined
  let adb: string | undefined
  let emulator: string | undefined

  for (const dir of candidates) {
    const adbPath = join(dir, "platform-tools", process.platform === "win32" ? "adb.exe" : "adb")
    const emuPath = join(dir, "emulator", process.platform === "win32" ? "emulator.exe" : "emulator")
    const hasAdb = await isExecutable(adbPath)
    const hasEmu = await isExecutable(emuPath)
    if (hasAdb || hasEmu) {
      sdkDir ??= dir
      adb ??= hasAdb ? adbPath : undefined
      emulator ??= hasEmu ? emuPath : undefined
    }
  }

  if (!adb) {
    try {
      const { stdout } = await execute("which", ["adb"], { timeout: 3000 })
      const resolved = stdout.trim()
      if (resolved) adb = resolved
    } catch { /* not on PATH */ }
  }
  if (!emulator) {
    try {
      const { stdout } = await execute("which", ["emulator"], { timeout: 3000 })
      const resolved = stdout.trim()
      if (resolved) emulator = resolved
    } catch { /* not on PATH */ }
  }

  return { sdkDir, adb, emulator }
}

export async function detectFfmpegLibx264(env: NodeJS.ProcessEnv = process.env): Promise<{ available: boolean; binary?: string }> {
  const binary = env.SERVE_EMU_FFMPEG || "ffmpeg"
  try {
    const { stdout } = await execute(binary, ["-hide_banner", "-encoders"], { timeout: 5000, maxBuffer: 4 * 1024 * 1024 })
    return { available: /\blibx264\b/.test(stdout), binary }
  } catch {
    return { available: false }
  }
}

function normalizeSimState(raw: string | undefined): SimulatorDeviceState {
  const lower = (raw ?? "").toLowerCase()
  if (lower === "booted") return "booted"
  if (lower === "shutdown") return "shutdown"
  if (lower === "booting") return "booting"
  if (lower === "shutting down" || lower === "shutting-down") return "shutting-down"
  return "unknown"
}

function formatRuntimeLabel(runtimeKey: string): string | undefined {
  const match = /SimRuntime\.([A-Za-z]+)-(\d+)-(\d+)(?:-(\d+))?/.exec(runtimeKey)
  if (!match) return undefined
  const [, os, major, minor, patch] = match
  return `${os} ${major}.${minor}${patch ? `.${patch}` : ""}`
}

/** Pure parser for `xcrun simctl list devices available -j` output. */
export function parseSimctlDevices(jsonText: string, computerId = "local", computerName = "This computer"): SimulatorDevice[] {
  const parsed = JSON.parse(jsonText) as { devices?: Record<string, Array<{ udid?: string; name?: string; state?: string; isAvailable?: boolean }>> }
  const out: SimulatorDevice[] = []
  for (const [runtimeKey, list] of Object.entries(parsed.devices ?? {})) {
    if (!/iOS|tvOS|watchOS|xrOS/i.test(runtimeKey)) continue
    const osVersion = formatRuntimeLabel(runtimeKey)
    for (const item of list) {
      if (!item?.udid || !item?.name || item.isAvailable === false) continue
      out.push({
        id: item.udid,
        name: item.name,
        platform: "ios",
        state: normalizeSimState(item.state),
        osVersion,
        computerId,
        computerName,
      })
    }
  }
  return out.sort((a, b) => Number(b.state === "booted") - Number(a.state === "booted") || a.name.localeCompare(b.name))
}

/** Pure parser for `adb devices -l` and `emulator -list-avds` outputs. */
export function parseAndroidDevices(
  adbOutput: string,
  avdListOutput: string,
  runningAvdNames: ReadonlyMap<string, string>,
  computerId = "local",
  computerName = "This computer",
): SimulatorDevice[] {
  const devices: SimulatorDevice[] = []
  const bootedAvds = new Set<string>()

  for (const line of adbOutput.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("List of devices") || trimmed.startsWith("*")) continue
    const parts = trimmed.split(/\s+/)
    const serial = parts[0]
    const adbState = parts[1]
    if (!serial || !serial.startsWith("emulator-")) continue
    const model = /model:([^\s]+)/.exec(trimmed)?.[1]?.replace(/_/g, " ")
    const avdName = runningAvdNames.get(serial)
    if (avdName) bootedAvds.add(avdName)
    devices.push({
      id: serial,
      name: avdName || model || serial,
      platform: "android",
      state: adbState === "device" ? "booted" : adbState === "offline" ? "booting" : "unknown",
      computerId,
      computerName,
    })
  }

  for (const raw of avdListOutput.split(/\r?\n/)) {
    const name = raw.trim()
    if (!name || name.startsWith("INFO") || bootedAvds.has(name)) continue
    devices.push({
      id: `avd:${name}`,
      name: name.replace(/_/g, " "),
      platform: "android",
      state: "shutdown",
      computerId,
      computerName,
    })
  }

  return devices.sort((a, b) => Number(b.state === "booted") - Number(a.state === "booted") || a.name.localeCompare(b.name))
}

export async function isIosInputBlockedByDeviceHub(udid: string): Promise<boolean> {
  if (process.platform !== "darwin") return false
  try {
    const { stdout } = await execute("xcrun", ["simctl", "spawn", udid, "notifyutil", "-g", DEVICE_HUB_INPUT_KEY], { timeout: 5000 })
    return stdout.trim() === `${DEVICE_HUB_INPUT_KEY} 1`
  } catch {
    return false
  }
}

export async function repairIosInputServices(udid: string): Promise<void> {
  if (process.platform !== "darwin") throw new Error("iOS Simulator repair is only available on macOS.")
  for (const command of [
    ["notifyutil", "-s", DEVICE_HUB_INPUT_KEY, "0"],
    ["launchctl", "kickstart", "-k", "system/com.apple.backboardd"],
  ]) {
    await execute("xcrun", ["simctl", "spawn", udid, ...command], { timeout: 20_000 })
  }
}

export async function detectLocalCapabilities(
  dataDirectory: string,
  options: { enabled: boolean; hubRunning: boolean; computerId?: string; computerName?: string; installing?: Set<SimulatorToolName> },
): Promise<SimulatorHostCapabilities> {
  const computerId = options.computerId ?? "local"
  const computerName = options.computerName ?? "This computer"
  const node = parseNodeVersion()
  const devices: SimulatorDevice[] = []

  // iOS capability
  let ios: PlatformCapability
  if (process.platform !== "darwin") {
    ios = { available: false, reason: "iOS Simulators require macOS with Xcode." }
  } else {
    try {
      const { stdout } = await execute("xcrun", ["simctl", "list", "devices", "available", "-j"], { timeout: 10_000, maxBuffer: 8 * 1024 * 1024 })
      const iosDevices = parseSimctlDevices(stdout, computerId, computerName)
      await Promise.all(iosDevices.filter(device => device.state === "booted").map(async device => {
        if (await isIosInputBlockedByDeviceHub(device.id)) device.inputBlocked = true
      }))
      devices.push(...iosDevices)
      ios = iosDevices.length
        ? { available: true, details: [`${iosDevices.length} simulator${iosDevices.length === 1 ? "" : "s"} available`] }
        : { available: false, reason: "No iOS Simulator runtimes found. Install one in Xcode → Settings → Components." }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      ios = {
        available: false,
        reason: /ENOENT|not found/i.test(message)
          ? "Xcode command line tools (xcrun) were not found."
          : `Could not query iOS Simulators: ${message.split("\n")[0]}`,
      }
    }
  }

  // Android capability
  let android: PlatformCapability
  const sdk = await resolveAndroidSdk()
  const ffmpeg = await detectFfmpegLibx264()
  const linuxKvmMissing = process.platform === "linux" && !(await fileExists("/dev/kvm"))
  if (linuxKvmMissing) {
    android = { available: false, reason: "Android emulator needs KVM (/dev/kvm is unavailable on this Linux host)." }
  } else if (!sdk.adb) {
    android = { available: false, reason: "Android SDK Platform-Tools (adb) not found. Install Android Studio or set ANDROID_HOME." }
  } else {
    let adbOut = ""
    let avdOut = ""
    const runningAvdNames = new Map<string, string>()
    try {
      adbOut = (await execute(sdk.adb, ["devices", "-l"], { timeout: 5000 })).stdout
    } catch { /* ignore */ }
    if (sdk.emulator) {
      try {
        avdOut = (await execute(sdk.emulator, ["-list-avds"], { timeout: 5000 })).stdout
      } catch { /* ignore */ }
    }
    const serials = adbOut.split(/\r?\n/).map(line => line.trim().split(/\s+/)[0]).filter(s => s?.startsWith("emulator-"))
    await Promise.all(serials.map(async serial => {
      try {
        const { stdout } = await execute(sdk.adb!, ["-s", serial, "emu", "avd", "name"], { timeout: 3000 })
        const name = stdout.split(/\r?\n/)[0]?.trim()
        if (name && name !== "OK") runningAvdNames.set(serial, name)
      } catch { /* ignore */ }
    }))
    const androidDevices = parseAndroidDevices(adbOut, avdOut, runningAvdNames, computerId, computerName)
    await Promise.all(androidDevices.map(async device => {
      if (device.state !== "booted") return
      const ready = await execute(sdk.adb!, ["-s", device.id, "shell", "getprop", "sys.boot_completed"], { timeout: 3000 }).catch(() => undefined)
      if (ready?.stdout.trim() !== "1") device.state = "booting"
    }))
    devices.push(...androidDevices)

    if (!sdk.emulator && androidDevices.length === 0) {
      android = { available: false, reason: "Android Emulator binary not found. Install Android Emulator in Android Studio SDK Manager." }
    } else if (androidDevices.length === 0) {
      android = { available: false, reason: "No Android Virtual Devices (AVDs) found. Create one in Android Studio → Device Manager." }
    } else {
      const details = [`${androidDevices.length} emulator${androidDevices.length === 1 ? "" : "s"} available`]
      if (!ffmpeg.available) details.push("ffmpeg with libx264 not found (live video stream unavailable; PNG fallback works)")
      android = { available: true, details }
    }
  }

  const [deviceHub, agentDevice] = await Promise.all([
    inspectToolStatus(dataDirectory, "expo-device-hub", options.installing?.has("expo-device-hub")),
    inspectToolStatus(dataDirectory, "agent-device", options.installing?.has("agent-device")),
  ])

  return {
    computerId,
    computerName,
    online: true,
    enabled: options.enabled,
    platform: process.platform,
    nodeVersion: node.version,
    nodeSupported: node.supported,
    ios,
    android,
    tools: { deviceHub, agentDevice },
    hubRunning: options.hubRunning,
    devices,
  }
}
