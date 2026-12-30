import { execFile, spawn, type ChildProcess } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { createServer } from "node:net"
import { join } from "node:path"
import { promisify } from "node:util"
import type {
  SimulatorActionKind,
  SimulatorChatBinding,
  SimulatorDevice,
  SimulatorHostCapabilities,
  SimulatorInputAction,
  SimulatorPlatform,
  SimulatorStreamInfo,
} from "../src/shared/simulator.ts"
import type { Devices } from "./devices.ts"
import type { Hosts } from "./hosts.ts"
import type { StoredRun } from "./orchestrationStore.ts"
import { StreamTicketStore, type DeviceHubEndpoint } from "./simulatorProxy.ts"
import {
  detectLocalCapabilities,
  ensureSimulatorTool,
  isIosInputBlockedByDeviceHub,
  isToolInstalled,
  repairIosInputServices,
  resolveAndroidSdk,
  simulatorRuntimeDir,
  toolPaths,
  toolSpecs,
  type SimulatorToolName,
} from "./simulatorTools.ts"
import type { Store } from "./store.ts"
import { projectWritesAllowed } from "./workspaceApproval.ts"

const execute = promisify(execFile)
const MAX_SCREENSHOT_BYTES = 25 * 1024 * 1024
const HUB_READY_TIMEOUT_MS = 20_000
const HUB_TOKEN_PATTERN = /\btoken=([\w.~-]+)/
const HUB_PORT_PATTERN = /https?:\/\/(?:127\.0\.0\.1|localhost):(\d+)/

type SavedHubState = { pid: number; port: number; startedAt: number }

type ChatBindingRecord = SimulatorChatBinding & {
  epoch: number
  activeRunId?: string
}

async function allocateLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.unref()
    server.on("error", reject)
    server.listen(0, "127.0.0.1", () => {
      const address = server.address()
      const port = typeof address === "object" && address ? address.port : 0
      server.close(() => resolve(port))
    })
  })
}

function clamp01(value: unknown, label: string): number {
  const num = Number(value)
  if (!Number.isFinite(num)) throw new Error(`${label} must be a finite number`)
  return Math.max(0, Math.min(1, num))
}

// adb shell joins its arguments into a command on the emulator.
function quoteAdbArgument(value: string) {
  return "'" + value.replaceAll("'", "'\\''") + "'"
}

function validateDeviceId(deviceId: unknown): string {
  if (typeof deviceId !== "string" || !deviceId || deviceId.length > 160 || !/^[A-Za-z0-9._:-]+$/.test(deviceId)) {
    throw new Error("Choose a valid simulator or emulator ID.")
  }
  return deviceId
}

export class SimulatorManager {
  readonly tickets = new StreamTicketStore()
  private enabled = true
  private hubProcess?: ChildProcess
  private hubEndpoint?: DeviceHubEndpoint
  private hubStarting?: Promise<DeviceHubEndpoint | undefined>
  private installing = new Set<SimulatorToolName>()
  private bindings = new Map<string, ChatBindingRecord>()
  private activeStreams = new Map<string, Set<string>>()
  private statePath: string
  private readonly store: Store
  private readonly dataDirectory: string
  private readonly hosts?: Hosts
  private readonly devices?: Devices
  onChange?: () => void

  constructor(
    store: Store,
    dataDirectory: string,
    hosts?: Hosts,
    devices?: Devices,
  ) {
    this.store = store
    this.dataDirectory = dataDirectory
    this.hosts = hosts
    this.devices = devices
    this.statePath = join(simulatorRuntimeDir(dataDirectory), "device-hub.json")
    void this.cleanupOrphanedHub()
  }

  private notify() {
    this.onChange?.()
  }

  private async cleanupOrphanedHub() {
    try {
      const raw = JSON.parse(await readFile(this.statePath, "utf8")) as SavedHubState
      if (Number.isInteger(raw?.pid) && raw.pid > 1) {
        try { process.kill(raw.pid, "SIGTERM") } catch { /* already gone */ }
      }
      await rm(this.statePath, { force: true })
    } catch { /* no state file */ }
  }

  isEnabled() {
    return this.enabled
  }

  endpoint(): DeviceHubEndpoint | undefined {
    return this.hubEndpoint
  }

  /** Returns active per-chat simulator bindings for RuntimeView snapshots. */
  views(): SimulatorChatBinding[] {
    return [...this.bindings.values()].map(({ epoch: _epoch, activeRunId: _runId, ...binding }) => binding)
  }

  binding(threadId: string): SimulatorChatBinding | undefined {
    const entry = this.bindings.get(threadId)
    if (!entry) return undefined
    const { epoch: _epoch, activeRunId: _runId, ...view } = entry
    return view
  }

  private ensureBinding(
    threadId: string,
    device: { computerId: string; platform: SimulatorPlatform; deviceId: string; deviceName?: string },
  ): ChatBindingRecord {
    const existing = this.bindings.get(threadId)
    if (existing) {
      existing.computerId = device.computerId
      existing.platform = device.platform
      existing.deviceId = device.deviceId
      if (device.deviceName) existing.deviceName = device.deviceName
      return existing
    }
    const created: ChatBindingRecord = {
      threadId,
      computerId: device.computerId,
      platform: device.platform,
      deviceId: device.deviceId,
      deviceName: device.deviceName,
      agentControlAllowed: false,
      agentDriving: false,
      epoch: 1,
    }
    this.bindings.set(threadId, created)
    return created
  }

  setAgentControl(
    threadId: string,
    allowed: boolean,
    device?: { computerId: string; platform: SimulatorPlatform; deviceId: string; deviceName?: string },
  ): SimulatorChatBinding {
    const existing = this.bindings.get(threadId)
    if (!existing && !device) throw new Error("Select a simulator before changing agent control.")
    const record = device ? this.ensureBinding(threadId, device) : existing!
    record.agentControlAllowed = allowed
    if (!allowed) {
      record.agentDriving = false
      record.activeRunId = undefined
      record.epoch++
    }
    this.notify()
    return this.binding(threadId)!
  }

  takeControl(threadId: string): SimulatorChatBinding {
    const record = this.bindings.get(threadId)
    if (!record) throw new Error("No simulator is open in this chat.")
    record.agentControlAllowed = false
    record.agentDriving = false
    record.activeRunId = undefined
    record.epoch++
    this.notify()
    return this.binding(threadId)!
  }

  /** Releases any agent driving claim when a run finishes, stops, or fails. Leaves the simulator booted. */
  releaseRun(runId: string) {
    let changed = false
    for (const record of this.bindings.values()) {
      if (record.activeRunId === runId) {
        record.agentDriving = false
        record.activeRunId = undefined
        changed = true
      }
    }
    if (changed) this.notify()
  }

  async setEnabled(enabled: boolean, computerId = "local"): Promise<SimulatorHostCapabilities> {
    if (computerId !== "local") {
      if (!this.devices) throw new Error("Remote devices are unavailable.")
      return this.devices.call<SimulatorHostCapabilities>(computerId, "/device/simulator/enabled", { enabled })
    }
    this.enabled = enabled
    if (!enabled) await this.stopDeviceHub()
    this.notify()
    return this.localCapabilities()
  }

  async localCapabilities(): Promise<SimulatorHostCapabilities> {
    return detectLocalCapabilities(this.dataDirectory, {
      enabled: this.enabled,
      hubRunning: Boolean(this.hubEndpoint),
      installing: this.installing,
    })
  }

  async list(computerId?: string): Promise<SimulatorHostCapabilities[]> {
    const results: SimulatorHostCapabilities[] = []
    if (!computerId || computerId === "local") {
      results.push(await this.localCapabilities())
    }
    if (this.hosts && this.devices) {
      const targetHosts = this.hosts.hosts().filter(host => !computerId || host.id === computerId)
      const remoteCapabilities = await Promise.all(targetHosts.map(async host => {
        const connected = this.devices!.connection(host.id).status === "connected"
        if (!connected) {
          return {
            computerId: host.id,
            computerName: host.name,
            online: false,
            enabled: false,
            platform: "linux",
            nodeSupported: false,
            ios: { available: false, reason: "iOS Simulators require macOS with Xcode." },
            android: { available: false, reason: "This computer is offline. Reconnect it in Settings → Devices." },
            tools: {
              deviceHub: { name: "expo-device-hub", pinnedVersion: "0.30.0", installed: false, updateAvailable: false },
              agentDevice: { name: "agent-device", pinnedVersion: "0.22.21", installed: false, updateAvailable: false },
            },
            hubRunning: false,
            devices: [],
            error: "Computer is offline.",
          } satisfies SimulatorHostCapabilities
        }
        try {
          const remote = await this.devices!.call<SimulatorHostCapabilities>(host.id, "/device/simulator/capabilities")
          return {
            ...remote,
            computerId: host.id,
            computerName: host.name,
            online: true,
            devices: remote.devices.map(device => ({ ...device, computerId: host.id, computerName: host.name })),
          }
        } catch (error) {
          return {
            computerId: host.id,
            computerName: host.name,
            online: true,
            enabled: false,
            platform: "linux",
            nodeSupported: false,
            ios: { available: false, reason: "iOS Simulators require macOS with Xcode." },
            android: { available: false, reason: error instanceof Error ? error.message : "Update the device runtime in Settings → Updates to use simulators." },
            tools: {
              deviceHub: { name: "expo-device-hub", pinnedVersion: "0.30.0", installed: false, updateAvailable: false },
              agentDevice: { name: "agent-device", pinnedVersion: "0.22.21", installed: false, updateAvailable: false },
            },
            hubRunning: false,
            devices: [],
          } satisfies SimulatorHostCapabilities
        }
      }))
      results.push(...remoteCapabilities)
    }
    return results
  }

  async installTools(computerId = "local", tool?: SimulatorToolName): Promise<SimulatorHostCapabilities> {
    if (computerId !== "local") {
      if (!this.devices) throw new Error("Remote devices are unavailable.")
      return this.devices.call<SimulatorHostCapabilities>(computerId, "/device/simulator/install", { tool })
    }
    const targets: SimulatorToolName[] = tool ? [tool] : ["expo-device-hub", "agent-device"]
    for (const target of targets) this.installing.add(target)
    try {
      for (const target of targets) {
        await ensureSimulatorTool(this.dataDirectory, target)
      }
      return await this.localCapabilities()
    } finally {
      for (const target of targets) this.installing.delete(target)
    }
  }

  async startDeviceHubIfInstalled(): Promise<DeviceHubEndpoint | undefined> {
    if (!this.enabled) return undefined
    if (this.hubEndpoint) return this.hubEndpoint
    if (this.hubStarting) return this.hubStarting

    const specs = await toolSpecs()
    const installed = await isToolInstalled(this.dataDirectory, specs["expo-device-hub"])
    if (!installed) return undefined

    this.hubStarting = (async () => {
      const paths = toolPaths(this.dataDirectory, specs["expo-device-hub"])
      const port = await allocateLoopbackPort()
      const sdk = await resolveAndroidSdk()
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        ...(sdk.sdkDir ? { ANDROID_HOME: sdk.sdkDir, ANDROID_SDK_ROOT: sdk.sdkDir } : {}),
        ...(process.platform === "darwin" ? { EXPO_DEVICE_HUB_EMULATOR_EXTRA_ARGS: process.env.EXPO_DEVICE_HUB_EMULATOR_EXTRA_ARGS ?? "-gpu host" } : {}),
      }
      const args = [paths.entryPath, "--port", String(port), "--host", "127.0.0.1", "--no-open"]
      const child = spawn(process.execPath, args, { env, stdio: ["ignore", "pipe", "pipe"] })
      this.hubProcess = child

      let detectedPort = port
      let detectedToken: string | undefined
      let settled = false

      const ready = await new Promise<DeviceHubEndpoint | undefined>(resolve => {
        const timer = setTimeout(() => {
          if (!settled) { settled = true; resolve({ port: detectedPort, token: detectedToken }) }
        }, HUB_READY_TIMEOUT_MS)

        const inspect = (chunk: Buffer) => {
          const text = chunk.toString("utf8")
          const tokenMatch = HUB_TOKEN_PATTERN.exec(text)
          if (tokenMatch) detectedToken = tokenMatch[1]
          const portMatch = HUB_PORT_PATTERN.exec(text)
          if (portMatch) detectedPort = Number(portMatch[1])
          if (!settled && (portMatch || /listening|ready|started/i.test(text))) {
            settled = true
            clearTimeout(timer)
            resolve({ port: detectedPort, token: detectedToken })
          }
        }
        child.stdout?.on("data", inspect)
        child.stderr?.on("data", inspect)
        child.once("exit", () => {
          this.hubProcess = undefined
          this.hubEndpoint = undefined
          if (!settled) { settled = true; clearTimeout(timer); resolve(undefined) }
        })
      })

      if (ready && child.pid) {
        this.hubEndpoint = ready
        await mkdir(simulatorRuntimeDir(this.dataDirectory), { recursive: true, mode: 0o700 })
        await writeFile(this.statePath, JSON.stringify({ pid: child.pid, port: ready.port, startedAt: Date.now() }), "utf8").catch(() => {})
      }
      return ready
    })()

    try {
      return await this.hubStarting
    } finally {
      this.hubStarting = undefined
    }
  }

  async stopDeviceHub() {
    this.tickets.clear()
    this.activeStreams.clear()
    const child = this.hubProcess
    this.hubProcess = undefined
    this.hubEndpoint = undefined
    if (child && !child.killed) {
      child.kill("SIGTERM")
      await new Promise<void>(resolve => {
        const timer = setTimeout(() => {
          try { child.kill("SIGKILL") } catch { /* ignore */ }
          resolve()
        }, 3000)
        child.once("exit", () => { clearTimeout(timer); resolve() })
      })
    }
    await rm(this.statePath, { force: true }).catch(() => {})
  }

  async boot(computerId: string, deviceId: string, platform: SimulatorPlatform): Promise<SimulatorDevice> {
    const id = validateDeviceId(deviceId)
    if (computerId !== "local") {
      if (!this.devices) throw new Error("Remote devices are unavailable.")
      const host = this.hosts?.hosts().find(host => host.id === computerId)
      if (!host) throw new Error("Simulator computer is unavailable.")
      const device = await this.devices.call<SimulatorDevice>(computerId, "/device/simulator/boot", { deviceId: id, platform })
      return { ...device, computerId, computerName: host.name }
    }
    if (!this.enabled) throw new Error("Simulators are turned off in Settings → Devices.")
    if (platform === "ios") {
      try {
        await execute("xcrun", ["simctl", "boot", id], { timeout: 30_000 })
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error)
        if (!/Unable to boot device in current state: Booted/i.test(msg)) throw error
      }
      await execute("xcrun", ["simctl", "bootstatus", id, "-b"], { timeout: 60_000 }).catch(() => {})
      const caps = await this.localCapabilities()
      const found = caps.devices.find(device => device.id === id)
      return found ?? { id, name: id, platform: "ios", state: "booted", computerId: "local", computerName: "This computer" }
    }

    // Android AVD boot
    const sdk = await resolveAndroidSdk()
    if (!sdk.adb) throw new Error("Android SDK Platform-Tools (adb) not found.")
    if (id.startsWith("avd:")) {
      if (!sdk.emulator) throw new Error("Android Emulator binary not found.")
      const avdName = id.slice(4)
      const args = ["-avd", avdName, "-no-window", "-no-boot-anim", ...(process.platform === "darwin" ? ["-gpu", "host"] : [])]
      const child = spawn(sdk.emulator, args, { detached: true, stdio: "ignore" })
      child.unref()
      const deadline = Date.now() + 60_000
      while (Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 1500))
        const caps = await this.localCapabilities()
        const booted = caps.devices.find(device => device.platform === "android" && device.state === "booted" &&
          (device.name === avdName || device.name.replace(/\s+/g, "_") === avdName))
        if (booted) return booted
      }
      throw new Error(`Timed out waiting for Android emulator ${avdName} to boot.`)
    }
    const caps = await this.localCapabilities()
    return caps.devices.find(device => device.id === id) ?? { id, name: id, platform: "android", state: "booted", computerId: "local", computerName: "This computer" }
  }

  async shutdown(computerId: string, deviceId: string, platform: SimulatorPlatform): Promise<void> {
    const id = validateDeviceId(deviceId)
    if (computerId !== "local") {
      if (!this.devices) throw new Error("Remote devices are unavailable.")
      await this.devices.call(computerId, "/device/simulator/shutdown", { deviceId: id, platform })
      return
    }
    this.tickets.revokeForDevice(computerId, id)
    if (platform === "ios") {
      await execute("xcrun", ["simctl", "shutdown", id], { timeout: 20_000 }).catch(error => {
        if (!/current state: Shutdown/i.test(String(error))) throw error
      })
      return
    }
    const sdk = await resolveAndroidSdk()
    if (!sdk.adb) throw new Error("Android SDK Platform-Tools (adb) not found.")
    if (!id.startsWith("avd:")) {
      await execute(sdk.adb, ["-s", id, "emu", "kill"], { timeout: 15_000 })
    }
  }

  async openStream(
    hubOrigin: string,
    computerId: string,
    deviceId: string,
    platform: SimulatorPlatform,
    threadId?: string,
  ): Promise<SimulatorStreamInfo> {
    const id = validateDeviceId(deviceId)
    if (!this.enabled && computerId === "local") throw new Error("Simulators are turned off in Settings → Devices.")
    const endpoint = computerId === "local" ? await this.startDeviceHubIfInstalled() : undefined
    const ticket = this.tickets.issue({ computerId, deviceId: id, platform, threadId })
    const key = `${computerId}:${id}`
    const watchers = this.activeStreams.get(key) ?? new Set<string>()
    watchers.add(threadId ?? ticket.id)
    this.activeStreams.set(key, watchers)

    const inputBlocked = computerId === "local" && platform === "ios"
      ? await isIosInputBlockedByDeviceHub(id)
      : false

    const base = hubOrigin.replace(/\/$/, "")
    const frameUrl = `${base}/simulator/frame?ticket=${encodeURIComponent(ticket.id)}`
    const mjpegUrl = endpoint
      ? `${base}/simulator/proxy/api/devices/${encodeURIComponent(id)}/stream?ticket=${encodeURIComponent(ticket.id)}`
      : undefined
    const wsUrl = endpoint
      ? `${base.replace(/^http/, "ws")}/simulator/proxy/api/devices/${encodeURIComponent(id)}/ws?ticket=${encodeURIComponent(ticket.id)}`
      : undefined

    return {
      computerId,
      deviceId: id,
      platform,
      mjpegUrl,
      wsUrl,
      frameUrl,
      helperRunning: Boolean(endpoint),
      inputBlocked,
    }
  }

  closeStream(computerId: string, deviceId: string, threadId?: string) {
    const id = validateDeviceId(deviceId)
    this.tickets.revokeForDevice(computerId, id, threadId)
    const key = `${computerId}:${id}`
    const watchers = this.activeStreams.get(key)
    if (watchers && threadId) {
      watchers.delete(threadId)
      if (!watchers.size) this.activeStreams.delete(key)
    } else {
      this.activeStreams.delete(key)
    }
  }

  async captureScreenshot(computerId: string, deviceId: string, platform: SimulatorPlatform): Promise<Buffer> {
    const id = validateDeviceId(deviceId)
    if (computerId !== "local") {
      if (!this.devices) throw new Error("Remote devices are unavailable.")
      const encoded = await this.devices.call<{ base64: string }>(computerId, "/device/simulator/screenshot", { deviceId: id, platform })
      return Buffer.from(encoded.base64, "base64")
    }
    if (platform === "ios") {
      // Xcode 27 can treat "-" as a literal filename and return empty stdout.
      const directory = await mkdtemp(join(tmpdir(), "helios-simulator-"))
      try {
        const file = join(directory, "screen.png")
        await execute("xcrun", ["simctl", "io", id, "screenshot", "--type=png", file], { timeout: 15_000 })
        const { size } = await stat(file)
        if (!size || size > MAX_SCREENSHOT_BYTES) throw new Error("The simulator screenshot was empty or exceeded 25 MiB.")
        return await readFile(file)
      } finally {
        await rm(directory, { recursive: true, force: true })
      }
    }
    const sdk = await resolveAndroidSdk()
    if (!sdk.adb) throw new Error("Android SDK Platform-Tools (adb) not found.")
    const { stdout } = await execute(sdk.adb, ["-s", id, "exec-out", "screencap", "-p"], {
      encoding: "buffer",
      timeout: 15_000,
      maxBuffer: MAX_SCREENSHOT_BYTES,
    })
    return stdout
  }

  async repairIosInput(computerId: string, deviceId: string): Promise<void> {
    const id = validateDeviceId(deviceId)
    if (computerId !== "local") throw new Error("iOS Simulator repair is only available on macOS.")
    await repairIosInputServices(id)
  }

  private async androidScreenSize(adb: string, serial: string): Promise<{ width: number; height: number }> {
    try {
      const { stdout } = await execute(adb, ["-s", serial, "shell", "wm", "size"], { timeout: 5000 })
      const match = /(\d+)x(\d+)/.exec(stdout)
      if (match) return { width: Number(match[1]), height: Number(match[2]) }
    } catch { /* fallback */ }
    return { width: 1080, height: 2400 }
  }

  private async runAgentDevice(args: string[]): Promise<string | undefined> {
    const specs = await toolSpecs()
    if (!(await isToolInstalled(this.dataDirectory, specs["agent-device"]))) return undefined
    const paths = toolPaths(this.dataDirectory, specs["agent-device"])
    const sdk = await resolveAndroidSdk()
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      ...(sdk.sdkDir ? { ANDROID_HOME: sdk.sdkDir, ANDROID_SDK_ROOT: sdk.sdkDir } : {}),
    }
    const { stdout } = await execute(process.execPath, [paths.entryPath, ...args], {
      env,
      timeout: 30_000,
      maxBuffer: 8 * 1024 * 1024,
    })
    return stdout
  }

  private async postDeviceHub(path: string, body: Record<string, unknown>): Promise<boolean> {
    if (!this.hubEndpoint) return false
    const query = this.hubEndpoint.token ? `?token=${encodeURIComponent(this.hubEndpoint.token)}` : ""
    try {
      const response = await fetch(`http://127.0.0.1:${this.hubEndpoint.port}${path}${query}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(this.hubEndpoint.token ? { Authorization: `Bearer ${this.hubEndpoint.token}` } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      })
      return response.ok
    } catch {
      return false
    }
  }

  async sendInput(
    computerId: string,
    deviceId: string,
    platform: SimulatorPlatform,
    action: SimulatorInputAction,
  ): Promise<void> {
    const id = validateDeviceId(deviceId)
    if (computerId !== "local") {
      if (!this.devices) throw new Error("Remote devices are unavailable.")
      await this.devices.call(computerId, "/device/simulator/input", { deviceId: id, platform, action })
      return
    }
    if (!this.enabled) throw new Error("Simulators are turned off in Settings → Devices.")

    if (platform === "ios") {
      if (await isIosInputBlockedByDeviceHub(id)) {
        throw new Error("Apple Device Hub has shadowed simulator input. Click Repair input in the Simulator tab.")
      }
      if (action.kind === "tap") {
        const x = clamp01(action.x, "x")
        const y = clamp01(action.y, "y")
        if (await this.postDeviceHub(`/api/devices/${encodeURIComponent(id)}/tap`, { x, y, normalized: true })) return
        const ran = await this.runAgentDevice(["--device", id, "tap", String(x), String(y)]).catch(() => undefined)
        if (ran !== undefined) return
        throw new Error("Install the simulator helper (expo-device-hub or agent-device) in Settings → Updates to send iOS taps.")
      }
      if (action.kind === "swipe") {
        const x = clamp01(action.x, "x")
        const y = clamp01(action.y, "y")
        const endX = clamp01(action.endX, "endX")
        const endY = clamp01(action.endY, "endY")
        if (await this.postDeviceHub(`/api/devices/${encodeURIComponent(id)}/swipe`, { x, y, endX, endY, durationMs: action.durationMs ?? 250, normalized: true })) return
        const ran = await this.runAgentDevice(["--device", id, "swipe", String(x), String(y), String(endX), String(endY)]).catch(() => undefined)
        if (ran !== undefined) return
        throw new Error("Install the simulator helper to send iOS swipes.")
      }
      if (action.kind === "type") {
        if (await this.postDeviceHub(`/api/devices/${encodeURIComponent(id)}/type`, { text: action.text })) return
        const ran = await this.runAgentDevice(["--device", id, "type", action.text]).catch(() => undefined)
        if (ran !== undefined) return
        // Copy to simulator pasteboard as a fallback when no helper is installed.
        await new Promise<void>((resolve, reject) => {
          const proc = spawn("xcrun", ["simctl", "pbcopy", id], { stdio: ["pipe", "ignore", "pipe"] })
          proc.stdin.end(action.text)
          proc.once("exit", code => code === 0 ? resolve() : reject(new Error("Could not copy text to iOS Simulator.")))
          proc.once("error", reject)
        })
        return
      }
      if (action.kind === "key") {
        if (await this.postDeviceHub(`/api/devices/${encodeURIComponent(id)}/key`, { key: action.key })) return
        const ran = await this.runAgentDevice(["--device", id, "press", action.key]).catch(() => undefined)
        if (ran !== undefined) return
        throw new Error("Install the simulator helper to send iOS hardware keys.")
      }
      if (action.kind === "button") {
        if (action.button === "shake") {
          await execute("xcrun", ["simctl", "spawn", id, "notifyutil", "-p", "com.apple.UIKit.SimulatorShake"], { timeout: 10_000 })
          return
        }
        if (await this.postDeviceHub(`/api/devices/${encodeURIComponent(id)}/button`, { button: action.button })) return
        const ran = await this.runAgentDevice(["--device", id, action.button === "home" ? "home" : "button", action.button]).catch(() => undefined)
        if (ran !== undefined) return
        throw new Error(`Install the simulator helper to press ${action.button} on iOS Simulator.`)
      }
      if (action.kind === "rotate") {
        if (await this.postDeviceHub(`/api/devices/${encodeURIComponent(id)}/rotate`, { orientation: action.orientation })) return
        const ran = await this.runAgentDevice(["--device", id, "rotate", action.orientation]).catch(() => undefined)
        if (ran !== undefined) return
        throw new Error("Install the simulator helper to rotate iOS Simulator.")
      }
      return
    }

    // Android input via adb shell input (works out of the box even without expo-device-hub)
    const sdk = await resolveAndroidSdk()
    if (!sdk.adb) throw new Error("Android SDK Platform-Tools (adb) not found.")
    const adb = sdk.adb
    if (action.kind === "tap") {
      const { width, height } = await this.androidScreenSize(adb, id)
      const px = Math.round(clamp01(action.x, "x") * width)
      const py = Math.round(clamp01(action.y, "y") * height)
      await execute(adb, ["-s", id, "shell", "input", "tap", String(px), String(py)], { timeout: 10_000 })
      return
    }
    if (action.kind === "swipe") {
      const { width, height } = await this.androidScreenSize(adb, id)
      const x1 = Math.round(clamp01(action.x, "x") * width)
      const y1 = Math.round(clamp01(action.y, "y") * height)
      const x2 = Math.round(clamp01(action.endX, "endX") * width)
      const y2 = Math.round(clamp01(action.endY, "endY") * height)
      const duration = Math.max(50, Math.min(3000, Math.round(action.durationMs ?? 250)))
      await execute(adb, ["-s", id, "shell", "input", "swipe", String(x1), String(y1), String(x2), String(y2), String(duration)], { timeout: 10_000 })
      return
    }
    if (action.kind === "type") {
      const escaped = quoteAdbArgument(action.text.replace(/ /g, "%s"))
      await execute(adb, ["-s", id, "shell", "input", "text", escaped], { timeout: 10_000 })
      return
    }
    if (action.kind === "key") {
      const keycodes: Record<typeof action.key, string> = {
        Backspace: "67",
        Enter: "66",
        Tab: "61",
        Escape: "111",
        ArrowUp: "19",
        ArrowDown: "20",
        ArrowLeft: "21",
        ArrowRight: "22",
      }
      await execute(adb, ["-s", id, "shell", "input", "keyevent", keycodes[action.key]], { timeout: 10_000 })
      return
    }
    if (action.kind === "button") {
      const keycodes: Record<typeof action.button, string> = {
        home: "3",
        back: "4",
        recents: "187",
        lock: "26",
        shake: "82",
      }
      await execute(adb, ["-s", id, "shell", "input", "keyevent", keycodes[action.button]], { timeout: 10_000 })
      return
    }
    if (action.kind === "rotate") {
      const rotation = action.orientation === "portrait" ? "0" : action.orientation === "landscape-left" ? "1" : "3"
      await execute(adb, ["-s", id, "shell", "settings", "put", "system", "accelerometer_rotation", "0"], { timeout: 5000 })
      await execute(adb, ["-s", id, "shell", "settings", "put", "system", "user_rotation", rotation], { timeout: 5000 })
    }
  }

  // --- Agent coordination tool handlers ---

  private callerComputer(caller: StoredRun) {
    return caller.runtimeHostId ?? caller.hostId ?? "local"
  }

  private assertAgentControl(caller: StoredRun, requestedComputerId?: string): ChatBindingRecord {
    if (!projectWritesAllowed(caller)) {
      throw new Error("Plan and read-only modes cannot control simulators. Only helios_device_list and helios_device_screenshot are allowed.")
    }
    const callerHost = this.callerComputer(caller)
    const targetHost = requestedComputerId ?? callerHost
    if (targetHost !== callerHost) {
      throw new Error(`This turn runs on "${callerHost}", but the simulator is on "${targetHost}". Cross-computer simulator driving is not supported yet; run the turn on "${targetHost}" or pick a simulator on "${callerHost}".`)
    }
    const binding = this.bindings.get(caller.threadId)
    if (!binding || !binding.agentControlAllowed) {
      throw new Error("Agent control is off for this chat. Ask the user to enable \"Allow agent control\" in the Simulator tab before driving the device.")
    }
    if (binding.computerId !== callerHost) throw new Error("Select a simulator on the computer running this turn.")
    return binding
  }

  async agentList(caller: StoredRun, args: Record<string, unknown> = {}) {
    const computerId = typeof args.computerId === "string" ? args.computerId : undefined
    const hosts = await this.list(computerId)
    return {
      hosts,
      openDevice: this.binding(caller.threadId) ?? null,
      callerComputerId: this.callerComputer(caller),
    }
  }

  async agentOpen(caller: StoredRun, args: Record<string, unknown> = {}) {
    if (!projectWritesAllowed(caller)) {
      throw new Error("Plan and read-only modes cannot open or boot simulators.")
    }
    const deviceId = validateDeviceId(args.deviceId)
    const callerHost = this.callerComputer(caller)
    const computerId = typeof args.computerId === "string" ? args.computerId : callerHost
    if (computerId !== callerHost) {
      throw new Error(`This turn runs on "${callerHost}", not "${computerId}". Choose a simulator on "${callerHost}".`)
    }
    const existing = this.bindings.get(caller.threadId)
    if (!existing?.agentControlAllowed) {
      // Still bind the requested simulator so the Simulator tab opens on it and the user can toggle Allow agent control.
      const hosts = await this.list(computerId)
      const device = hosts.flatMap(host => host.devices).find(item => item.id === deviceId)
      if (!device) throw new Error(`Simulator "${deviceId}" was not found on "${computerId}". Call helios_device_list first.`)
      const binding = this.ensureBinding(caller.threadId, {
        computerId,
        platform: device.platform,
        deviceId: device.id,
        deviceName: device.name,
      })
      binding.openedByAgentAt = Date.now()
      this.notify()
      throw new Error(`Opened "${device.name}" in the Simulator tab, but agent control is off by default. Ask the user to turn on "Allow agent control" in the Simulator tab, then retry.`)
    }

    const hosts = await this.list(computerId)
    const device = hosts.flatMap(host => host.devices).find(item => item.id === deviceId)
    if (!device) throw new Error(`Simulator "${deviceId}" was not found on "${computerId}". Call helios_device_list first.`)
    const booted = device.state === "booted" ? device : await this.boot(computerId, device.id, device.platform)
    const binding = this.ensureBinding(caller.threadId, {
      computerId,
      platform: booted.platform,
      deviceId: booted.id,
      deviceName: booted.name,
    })
    binding.agentDriving = true
    binding.activeRunId = caller.id
    binding.openedByAgentAt = Date.now()
    this.notify()
    return {
      device: booted,
      binding: this.binding(caller.threadId),
      note: "Use helios_device_act to inspect accessibility snapshots, tap, swipe, type, or launch apps, and helios_device_screenshot to capture the screen.",
    }
  }

  async agentScreenshot(caller: StoredRun, args: Record<string, unknown> = {}) {
    const binding = this.bindings.get(caller.threadId)
    const computerId = typeof args.computerId === "string" ? args.computerId : binding?.computerId ?? this.callerComputer(caller)
    const deviceId = typeof args.deviceId === "string" ? validateDeviceId(args.deviceId) : binding?.deviceId
    if (!deviceId) throw new Error("Specify deviceId or open a simulator first with helios_device_open.")
    let platform: SimulatorPlatform | undefined = binding?.deviceId === deviceId ? binding.platform : undefined
    if (!platform) {
      const hosts = await this.list(computerId)
      platform = hosts.flatMap(host => host.devices).find(item => item.id === deviceId)?.platform
    }
    if (!platform) throw new Error(`Simulator "${deviceId}" was not found on "${computerId}".`)

    const png = await this.captureScreenshot(computerId, deviceId, platform)
    const hash = this.store.putArtifact(png)
    return {
      artifactHash: hash,
      mimeType: "image/png",
      bytes: png.byteLength,
      computerId,
      deviceId,
      platform,
    }
  }

  async localAction(deviceId: string, platform: SimulatorPlatform, action: SimulatorActionKind, value?: string) {
    validateDeviceId(deviceId)
    if (!this.enabled) throw new Error("Simulators are turned off in Settings → Devices.")
    if (action === "snapshot") {
      const out = await this.runAgentDevice(["--device", deviceId, "snapshot", "--json"]).catch(() => undefined)
      if (out !== undefined) {
        return { snapshot: out.slice(0, 32_000) }
      } else if (platform === "android") {
        const sdk = await resolveAndroidSdk()
        if (!sdk.adb) throw new Error("Android adb not found.")
        await execute(sdk.adb, ["-s", deviceId, "shell", "uiautomator", "dump", "/sdcard/helios-window.xml"], { timeout: 15_000 })
        const { stdout } = await execute(sdk.adb, ["-s", deviceId, "shell", "cat", "/sdcard/helios-window.xml"], { timeout: 10_000, maxBuffer: 4 * 1024 * 1024 })
        return { snapshot: stdout.slice(0, 32_000) }
      } else {
        throw new Error("Install agent-device in Settings → Updates for iOS accessibility snapshots, or use helios_device_screenshot.")
      }
    } else if (action === "tap") {
      if (typeof value !== "string" || !value.trim()) throw new Error("Provide a label to tap.")
      const out = await this.runAgentDevice(["--device", deviceId, "tap", "--label", value])
      if (out === undefined) throw new Error("Install agent-device in Settings → Updates to tap by label, or pass normalized x and y coordinates.")
    } else if (action === "launch") {
      const appId = typeof value === "string" ? value.trim() : ""
      if (!appId || !/^[A-Za-z0-9._-]+$/.test(appId)) throw new Error("Provide a valid bundle ID or package name in appId.")
      if (platform === "ios") {
        await execute("xcrun", ["simctl", "launch", deviceId, appId], { timeout: 20_000 })
      } else {
        const sdk = await resolveAndroidSdk()
        if (!sdk.adb) throw new Error("Android adb not found.")
        await execute(sdk.adb, ["-s", deviceId, "shell", "monkey", "-p", appId, "-c", "android.intent.category.LAUNCHER", "1"], { timeout: 20_000 })
      }
    } else if (action === "open_url") {
      const url = typeof value === "string" ? value.trim() : ""
      if (!url || !/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(url)) throw new Error("Provide a valid URL with scheme.")
      if (platform === "ios") {
        await execute("xcrun", ["simctl", "openurl", deviceId, url], { timeout: 15_000 })
      } else {
        const sdk = await resolveAndroidSdk()
        if (!sdk.adb) throw new Error("Android adb not found.")
        await execute(sdk.adb, ["-s", deviceId, "shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", quoteAdbArgument(url)], { timeout: 15_000 })
      }
    } else {
      throw new Error("Unsupported simulator action.")
    }
    return { ok: true }
  }

  async agentAct(caller: StoredRun, args: Record<string, unknown> = {}) {
    const computerId = typeof args.computerId === "string" ? args.computerId : undefined
    const binding = this.assertAgentControl(caller, computerId)
    const epoch = binding.epoch
    const action = String(args.action ?? "") as SimulatorActionKind
    const deviceId = typeof args.deviceId === "string" ? validateDeviceId(args.deviceId) : binding.deviceId
    const platform = binding.platform
    const targetComputer = binding.computerId

    const checkNotRevoked = () => {
      const current = this.bindings.get(caller.threadId)
      if (!current || !current.agentControlAllowed || current.epoch !== epoch) {
        throw new Error("The user took control of the simulator.")
      }
    }

    binding.agentDriving = true
    binding.activeRunId = caller.id
    this.notify()

    let detail: unknown = { ok: true }
    let markerX: number | undefined
    let markerY: number | undefined
    let markerEndX: number | undefined
    let markerEndY: number | undefined
    let markerLabel: string | undefined

    if (action === "snapshot" || action === "launch" || action === "open_url" ||
        (action === "tap" && typeof args.label === "string" && args.label.trim())) {
      const value = action === "launch" ? args.appId : action === "open_url" ? args.url : action === "tap" ? args.label : undefined
      markerLabel = typeof value === "string" ? value.trim() : undefined
      if (targetComputer === "local") {
        detail = await this.localAction(deviceId, platform, action, markerLabel)
      } else {
        if (!this.devices) throw new Error("Remote devices are unavailable.")
        detail = await this.devices.call(targetComputer, "/device/simulator/action", { deviceId, platform, action, value: markerLabel })
      }
    } else if (action === "tap") {
      markerX = clamp01(args.x, "x")
      markerY = clamp01(args.y, "y")
      await this.sendInput(targetComputer, deviceId, platform, { kind: "tap", x: markerX, y: markerY })
    } else if (action === "swipe") {
      markerX = clamp01(args.x, "x")
      markerY = clamp01(args.y, "y")
      markerEndX = clamp01(args.endX, "endX")
      markerEndY = clamp01(args.endY, "endY")
      await this.sendInput(targetComputer, deviceId, platform, {
        kind: "swipe",
        x: markerX,
        y: markerY,
        endX: markerEndX,
        endY: markerEndY,
        durationMs: typeof args.durationMs === "number" ? args.durationMs : undefined,
      })
    } else if (action === "type") {
      if (typeof args.text !== "string") throw new Error("Provide text to type.")
      markerLabel = args.text.slice(0, 40)
      await this.sendInput(targetComputer, deviceId, platform, { kind: "type", text: args.text })
    } else if (action === "key") {
      const key = String(args.key ?? "") as Extract<SimulatorInputAction, { kind: "key" }>["key"]
      if (!["Backspace", "Enter", "Tab", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(key)) {
        throw new Error("Unsupported key name.")
      }
      markerLabel = key
      await this.sendInput(targetComputer, deviceId, platform, { kind: "key", key })
    } else if (action === "button") {
      const button = String(args.button ?? "") as Extract<SimulatorInputAction, { kind: "button" }>["button"]
      if (!["home", "back", "recents", "lock", "shake"].includes(button)) throw new Error("Unsupported hardware button.")
      markerLabel = button
      await this.sendInput(targetComputer, deviceId, platform, { kind: "button", button })
    } else if (action === "rotate") {
      const orientation = String(args.orientation ?? "portrait") as Extract<SimulatorInputAction, { kind: "rotate" }>["orientation"]
      if (!["portrait", "landscape-left", "landscape-right"].includes(orientation)) throw new Error("Unsupported orientation.")
      markerLabel = orientation
      await this.sendInput(targetComputer, deviceId, platform, { kind: "rotate", orientation })
    } else {
      throw new Error(`Unsupported simulator action "${action}".`)
    }

    checkNotRevoked()
    binding.lastAction = {
      id: randomUUID(),
      kind: action,
      x: markerX,
      y: markerY,
      endX: markerEndX,
      endY: markerEndY,
      label: markerLabel,
      at: Date.now(),
    }
    this.notify()
    return { ok: true, action, deviceId, detail }
  }

  async agentClose(caller: StoredRun, args: Record<string, unknown> = {}) {
    if (!projectWritesAllowed(caller)) {
      throw new Error("Plan and read-only modes cannot close or shut down simulators.")
    }
    const binding = this.bindings.get(caller.threadId)
    if (!binding) return { closed: false }
    if (args.shutdown === true) {
      if (!binding.agentControlAllowed) {
        throw new Error("Agent control is off for this chat. Ask the user before shutting down the simulator.")
      }
      await this.shutdown(binding.computerId, binding.deviceId, binding.platform)
    }
    binding.agentDriving = false
    binding.activeRunId = undefined
    this.notify()
    return { closed: true, shutdown: args.shutdown === true, deviceId: binding.deviceId }
  }

  async close() {
    await this.stopDeviceHub()
  }
}
