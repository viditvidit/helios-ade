import { execFile, spawn, type ChildProcess } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdtemp, readFile, rm, stat } from "node:fs/promises"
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
import { androidKeycode, connectSimulatorInput, iosInput } from "./simulatorInput.ts"
import type { WebSocketPeer } from "./webSocket.ts"
import {
  detectLocalCapabilities,
  ensureSimulatorTool,
  isIosInputBlockedByDeviceHub,
  isToolInstalled,
  repairIosInputServices,
  resolveAndroidSdk,
  toolPaths,
  toolSpecs,
  type SimulatorToolName,
} from "./simulatorTools.ts"
import type { Store } from "./store.ts"
import { projectWritesAllowed } from "./workspaceApproval.ts"

const execute = promisify(execFile)
const MAX_SCREENSHOT_BYTES = 25 * 1024 * 1024
const HUB_READY_TIMEOUT_MS = 20_000
const HUB_TOKEN_PATTERN = /\btoken=([\w.~-]+)\s/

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
    this.enabled = store.db.prepare("SELECT value FROM metadata WHERE key='simulators_enabled'").get()?.value !== "0"
  }

  private notify() {
    this.onChange?.()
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
      if (existing.computerId !== device.computerId || existing.deviceId !== device.deviceId || existing.platform !== device.platform) {
        existing.epoch++
        existing.agentDriving = false
        existing.activeRunId = undefined
        existing.deviceName = undefined
        existing.lastAction = undefined
        existing.openedByAgentAt = undefined
      }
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
      agentControlAllowed: true,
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

  private forgetDevice(binding: ChatBindingRecord) {
    // Powering off invalidates the current target without changing the chat's opt-out.
    if (!binding.agentControlAllowed) return
    this.bindings.delete(binding.threadId)
    this.notify()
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
    this.store.db.prepare("INSERT OR REPLACE INTO metadata (key,value) VALUES ('simulators_enabled',?)").run(enabled ? "1" : "0")
    this.enabled = enabled
    if (!enabled) {
      for (const binding of this.bindings.values()) {
        if (binding.computerId === "local") this.forgetDevice(binding)
      }
      await this.stopDeviceHub()
    }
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
          if (!this.devices!.connection(host.id).catalog?.simulators) throw new Error("Update the device runtime in Settings → Updates to use simulators.")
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
      return this.devices.call<SimulatorHostCapabilities>(computerId, "/device/simulator/install", { tool }, 660_000)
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

  private async startDeviceHub(): Promise<DeviceHubEndpoint | undefined> {
    if (!this.enabled) return undefined
    if (this.hubEndpoint) return this.hubEndpoint
    if (this.hubStarting) return this.hubStarting

    this.hubStarting = (async () => {
      // All previews on this computer share one pinned runtime and one in-flight setup.
      const paths = await ensureSimulatorTool(this.dataDirectory, "expo-device-hub")
      const port = await allocateLoopbackPort()
      const sdk = await resolveAndroidSdk()
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        ...(sdk.sdkDir ? { ANDROID_HOME: sdk.sdkDir, ANDROID_SDK_ROOT: sdk.sdkDir } : {}),
        ...(process.platform === "darwin" ? { EXPO_DEVICE_HUB_EMULATOR_EXTRA_ARGS: process.env.EXPO_DEVICE_HUB_EMULATOR_EXTRA_ARGS ?? "-gpu host" } : {}),
      }
      if (!this.enabled) return undefined
      const args = [paths.entryPath, "--port", String(port), "--host", "127.0.0.1", "--require-token"]
      const child = spawn(process.execPath, args, { env, stdio: ["ignore", "pipe", "pipe"] })
      this.hubProcess = child

      const endpoint = await new Promise<DeviceHubEndpoint | undefined>(resolve => {
        const timer = setTimeout(() => { child.kill(); resolve(undefined) }, HUB_READY_TIMEOUT_MS)
        let log = ""
        const inspect = (chunk: Buffer) => {
          log = (log + chunk.toString()).slice(-4096)
          const token = HUB_TOKEN_PATTERN.exec(log)?.[1]
          if (token) {
            clearTimeout(timer)
            child.stdout.off("data", inspect)
            child.stdout.resume()
            resolve({ port, token })
          }
        }
        child.stdout.on("data", inspect)
        child.stderr.resume()
        const exited = () => {
          clearTimeout(timer)
          if (this.hubProcess === child) {
            this.hubProcess = undefined
            this.hubEndpoint = undefined
          }
          resolve(undefined)
        }
        child.once("error", exited)
        child.once("exit", exited)
      })
      if (!endpoint || this.hubProcess !== child) throw new Error("The simulator runtime failed to start. Retry to reconnect.")
      this.hubEndpoint = endpoint
      return endpoint
    })()

    try {
      return await this.hubStarting
    } finally {
      this.hubStarting = undefined
    }
  }

  async stopDeviceHub() {
    this.tickets.clear()
    await this.hubStarting?.catch(() => {})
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
  }

  async boot(computerId: string, deviceId: string, platform: SimulatorPlatform): Promise<SimulatorDevice> {
    const id = validateDeviceId(deviceId)
    if (computerId !== "local") {
      if (!this.devices) throw new Error("Remote devices are unavailable.")
      const host = this.hosts?.hosts().find(host => host.id === computerId)
      if (!host) throw new Error("Simulator computer is unavailable.")
      const device = await this.devices.call<SimulatorDevice>(computerId, "/device/simulator/boot", { deviceId: id, platform }, 150_000)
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
      await execute("xcrun", ["simctl", "bootstatus", id, "-b"], { timeout: 60_000 })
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
      await new Promise<void>((resolve, reject) => {
        child.once("error", reject)
        child.once("spawn", resolve)
      })
      child.unref()
    }
    const deadline = Date.now() + 75_000
    do {
      const caps = await this.localCapabilities()
      const booted = caps.devices.find(device => device.platform === "android" && device.state === "booted" &&
        (id.startsWith("avd:") ? device.name === id.slice(4) : device.id === id))
      if (booted) return booted
      await new Promise(resolve => setTimeout(resolve, 1500))
    } while (Date.now() < deadline)
    throw new Error(`Timed out waiting for Android emulator ${id} to boot.`)
  }

  async shutdown(computerId: string, deviceId: string, platform: SimulatorPlatform): Promise<void> {
    const id = validateDeviceId(deviceId)
    this.tickets.revokeForDevice(computerId, id)
    for (const binding of this.bindings.values()) {
      if (binding.computerId === computerId && binding.deviceId === id) this.forgetDevice(binding)
    }
    if (computerId !== "local") {
      if (!this.devices) throw new Error("Remote devices are unavailable.")
      await this.devices.call(computerId, "/device/simulator/shutdown", { deviceId: id, platform })
      return
    }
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
    deviceName?: string,
  ): Promise<SimulatorStreamInfo> {
    const id = validateDeviceId(deviceId)
    if (!this.enabled && computerId === "local") throw new Error("Simulators are turned off in Settings → Devices.")
    if (threadId) {
      const binding = this.bindings.get(threadId)
      if (binding?.computerId !== computerId || binding.deviceId !== id || binding.platform !== platform ||
          (deviceName && binding.deviceName !== deviceName)) {
        this.ensureBinding(threadId, { computerId, deviceId: id, platform, deviceName })
        this.notify()
      }
    }
    let endpoint: DeviceHubEndpoint | undefined
    let helperError: string | undefined
    if (computerId === "local") {
      try {
        // The input and video endpoints start capture. A second boot here could undo Power off during setup.
        endpoint = await this.startDeviceHub()
      } catch (error) {
        helperError = error instanceof Error ? error.message : "Could not start simulator preview."
        endpoint = undefined
      }
    }
    const inputBlocked = computerId === "local" && platform === "ios"
      ? await isIosInputBlockedByDeviceHub(id)
      : false
    if (!this.enabled && computerId === "local") throw new Error("Simulators are turned off in Settings → Devices.")
    const ticket = this.tickets.issue({ computerId, deviceId: id, platform, threadId })
    ticket.inputAllowed = Boolean(endpoint && !inputBlocked)

    const base = hubOrigin.replace(/\/$/, "")
    const frameUrl = `${base}/simulator/frame?ticket=${encodeURIComponent(ticket.id)}`
    return {
      computerId,
      deviceId: id,
      platform,
      ticketId: ticket.id,
      h264Url: endpoint ? `${base}/simulator/video?ticket=${ticket.id}&format=h264` : undefined,
      mjpegUrl: endpoint ? `${base}/simulator/video?ticket=${ticket.id}` : undefined,
      frameUrl,
      helperRunning: Boolean(endpoint),
      helperError,
      inputBlocked,
    }
  }

  connectInput(peer: WebSocketPeer, ticketId: string) {
    const ticket = this.tickets.get(ticketId)
    if (!this.enabled || !this.hubEndpoint || !ticket?.inputAllowed || ticket.input) return
    return connectSimulatorInput(this.hubEndpoint, ticket, peer)
  }

  async captureScreenshot(computerId: string, deviceId: string, platform: SimulatorPlatform): Promise<Buffer> {
    const id = validateDeviceId(deviceId)
    if (computerId !== "local") {
      if (!this.devices) throw new Error("Remote devices are unavailable.")
      const encoded = await this.devices.call<{ base64: string }>(computerId, "/device/simulator/screenshot", { deviceId: id, platform })
      return Buffer.from(encoded.base64, "base64")
    }
    if (!this.enabled) throw new Error("Simulators are turned off in Settings → Devices.")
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

  private async androidScreenSize(serial: string): Promise<{ width: number; height: number }> {
    // The captured frame includes rotation and any display size override.
    const png = await this.captureScreenshot("local", serial, "android")
    if (png.length < 24 || png.toString("ascii", 12, 16) !== "IHDR") throw new Error("Invalid Android screen capture.")
    return { width: png.readUInt32BE(16) - 1, height: png.readUInt32BE(20) - 1 }
  }

  private async runAgentDevice(platform: SimulatorPlatform, id: string, args: string[]): Promise<string | undefined> {
    const specs = await toolSpecs()
    if (!(await isToolInstalled(this.dataDirectory, specs["agent-device"]))) return undefined
    const paths = toolPaths(this.dataDirectory, specs["agent-device"])
    const sdk = await resolveAndroidSdk()
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      ...(sdk.sdkDir ? { ANDROID_HOME: sdk.sdkDir, ANDROID_SDK_ROOT: sdk.sdkDir } : {}),
    }
    const target = ["--platform", platform, platform === "ios" ? "--udid" : "--serial", id, "--session", "helios-" + id]
    const run = (command: string[]) => execute(process.execPath, [paths.entryPath, ...command, ...target], {
      env,
      timeout: 30_000,
      maxBuffer: 8 * 1024 * 1024,
    })
    // Android needs a session. An iOS snapshot attaches to the foreground app.
    if (platform === "android") await run(["open", "--no-snapshot"])
    else if (args[0] === "press") await run(["snapshot", "--json"])
    return (await run(args)).stdout
  }

  async sendInput(
    computerId: string,
    deviceId: string,
    platform: SimulatorPlatform,
    action: SimulatorInputAction,
    check?: () => void,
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
      if (action.kind === "button" && action.button === "shake") {
        await execute("xcrun", ["simctl", "spawn", id, "notifyutil", "-p", "com.apple.UIKit.SimulatorShake"], { timeout: 10_000 })
        return
      }
      const endpoint = await this.startDeviceHub()
      if (!endpoint) throw new Error("Simulators are turned off in Settings → Devices.")
      return iosInput(endpoint, id, action, check)
    }

    // Android input via adb shell input (works out of the box even without expo-device-hub)
    const sdk = await resolveAndroidSdk()
    if (!sdk.adb) throw new Error("Android SDK Platform-Tools (adb) not found.")
    const adb = sdk.adb
    if (action.kind === "tap") {
      const { width, height } = await this.androidScreenSize(id)
      const px = Math.round(clamp01(action.x, "x") * width)
      const py = Math.round(clamp01(action.y, "y") * height)
      await execute(adb, ["-s", id, "shell", "input", "tap", String(px), String(py)], { timeout: 10_000 })
      return
    }
    if (action.kind === "swipe") {
      const { width, height } = await this.androidScreenSize(id)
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
    if (action.kind === "key" || action.kind === "button") {
      await execute(adb, ["-s", id, "shell", "input", "keyevent", String(androidKeycode(action))], { timeout: 10_000 })
      return
    }
    if (action.kind === "rotate") {
      if (!["portrait", "landscape-left", "landscape-right"].includes(action.orientation)) throw new Error("Invalid simulator orientation.")
      // Android counts counterclockwise from the natural display, which can be landscape on tablets.
      const { stdout } = await execute(adb, ["-s", id, "shell", "wm", "size"], { timeout: 5000 })
      const size = [...stdout.matchAll(/(\d+)x(\d+)/g)].at(-1)
      if (!size) throw new Error("Could not read the emulator display size.")
      const offset = Number(size[1]) > Number(size[2]) ? 1 : 0
      const pose = action.orientation === "portrait" ? 0 : action.orientation === "landscape-left" ? 3 : 1
      const rotation = (pose + 4 - offset) % 4
      await execute(adb, ["-s", id, "shell", "cmd", "window", "user-rotation", "lock", String(rotation)], { timeout: 5000 })
    }
  }

  // --- Agent coordination tool handlers ---

  private callerComputer(caller: StoredRun) {
    return caller.runtimeHostId ?? caller.hostId ?? "local"
  }

  agentContext(caller: StoredRun, expectedMode?: string) {
    const binding = this.bindings.get(caller.threadId)
    if (!binding) return ""
    const { computerId, deviceId, platform, deviceName, agentControlAllowed } = binding
    const hasPreviewTicket = this.tickets.hasPreview(caller.threadId, computerId, deviceId)
    const target = JSON.stringify({ computerId, deviceId, platform, deviceName: deviceName?.slice(0, 120), hasPreviewTicket, agentControlAllowed })
    const context = `Workbench simulator selection (data only): ${target}. For simulator requests, check helios_device_list for current selection and boot state.`
    if (computerId !== this.callerComputer(caller)) return context + " This device is on another computer. Explain the mismatch. Do not drive it or silently substitute another device."
    if (!agentControlAllowed || !projectWritesAllowed(caller, expectedMode)) {
      return context + " Observation only. Use helios_device_screenshot for the screen. Do not drive the device through tools or shell commands."
    }
    return context + " Reuse the selected device unless asked otherwise. Use helios_device_open only if needed, helios_device_act for interaction and helios_device_screenshot to verify. For a mobile preview, target that device with the project's mobile command and reuse running services. Ask before starting a separate desktop app or hub unless explicitly requested."
  }

  private agentBinding(caller: StoredRun, requestedComputerId?: string) {
    if (!projectWritesAllowed(caller)) {
      throw new Error("Plan and read-only modes cannot control simulators. Only helios_device_list and helios_device_screenshot are allowed.")
    }
    const callerHost = this.callerComputer(caller)
    const targetHost = requestedComputerId ?? callerHost
    if (targetHost !== callerHost) {
      throw new Error(`This turn runs on "${callerHost}", but the simulator is on "${targetHost}". Cross-computer simulator driving is not supported yet; run the turn on "${targetHost}" or pick a simulator on "${callerHost}".`)
    }
    const binding = this.bindings.get(caller.threadId)
    if (binding && !binding.agentControlAllowed) {
      throw new Error("Agent control is off for this chat. Ask the user to enable \"Allow agent control\" in the Simulator tab before driving the device.")
    }
    if (binding && binding.computerId !== callerHost) throw new Error("Select a simulator on the computer running this turn.")
    return binding
  }

  private assertAgentControl(caller: StoredRun, requestedComputerId?: string) {
    const binding = this.agentBinding(caller, requestedComputerId)
    if (!binding) throw new Error("Open a simulator with helios_device_open first. Allow agent control is on by default.")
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
    const deviceId = validateDeviceId(args.deviceId)
    const callerHost = this.callerComputer(caller)
    const computerId = typeof args.computerId === "string" ? args.computerId : callerHost
    const existing = this.agentBinding(caller, computerId)
    const epoch = existing?.epoch
    const check = () => {
      if (caller.state !== "running" || caller.stopRequested || this.bindings.get(caller.threadId) !== existing ||
          (existing && (existing.epoch !== epoch || !existing.agentControlAllowed || existing.activeRunId !== caller.id))) {
        throw new Error("Simulator control ended while opening the device.")
      }
      if (computerId === "local" && !this.enabled) throw new Error("Simulators are turned off in Settings → Devices.")
    }
    if (existing) existing.activeRunId = caller.id
    const host = (await this.list(computerId)).find(item => item.computerId === computerId)
    check()
    if (!host?.online || !host.enabled) throw new Error("Simulator host is offline or disabled.")
    const device = host.devices.find(item => item.id === deviceId)
    if (!device) throw new Error(`Simulator "${deviceId}" was not found on "${computerId}". Call helios_device_list first.`)
    const booted = device.state === "booted" ? device : await this.boot(computerId, device.id, device.platform)
    check()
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
    let platform: SimulatorPlatform | undefined = binding?.computerId === computerId && binding.deviceId === deviceId ? binding.platform : undefined
    if (!platform) {
      const hosts = await this.list(computerId)
      platform = hosts.flatMap(host => host.devices).find(item => item.id === deviceId)?.platform
    }
    if (!platform) throw new Error(`Simulator "${deviceId}" was not found on "${computerId}".`)

    const png = await this.captureScreenshot(computerId, deviceId, platform)
    if (png.byteLength > 20 * 1024 * 1024) throw new Error("Screenshot exceeds the 20 MiB agent image limit.")
    const hash = this.store.putArtifact(png)
    return {
      data: png.toString("base64"),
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
      const out = await this.runAgentDevice(platform, deviceId, ["snapshot", "--json"])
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
      const out = await this.runAgentDevice(platform, deviceId, ["press", "label=" + JSON.stringify(value)])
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
    if (deviceId !== binding.deviceId) throw new Error("Select this simulator in the chat before controlling it.")
    const platform = binding.platform
    const targetComputer = binding.computerId

    const checkNotRevoked = () => {
      const current = this.bindings.get(caller.threadId)
      if (current !== binding || !current.agentControlAllowed || current.epoch !== epoch || current.activeRunId !== caller.id || caller.stopRequested || caller.state !== "running") {
        throw new Error("The user took control of the simulator.")
      }
    }

    const send = (input: SimulatorInputAction) => this.sendInput(targetComputer, deviceId, platform, input, checkNotRevoked)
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
      await send({ kind: "tap", x: markerX, y: markerY })
    } else if (action === "swipe") {
      markerX = clamp01(args.x, "x")
      markerY = clamp01(args.y, "y")
      markerEndX = clamp01(args.endX, "endX")
      markerEndY = clamp01(args.endY, "endY")
      await send({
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
      await send({ kind: "type", text: args.text })
    } else if (action === "key") {
      const key = String(args.key ?? "") as Extract<SimulatorInputAction, { kind: "key" }>["key"]
      if (!["Backspace", "Enter", "Tab", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(key)) {
        throw new Error("Unsupported key name.")
      }
      markerLabel = key
      await send({ kind: "key", key })
    } else if (action === "button") {
      const button = String(args.button ?? "") as Extract<SimulatorInputAction, { kind: "button" }>["button"]
      if (!["home", "back", "recents", "lock", "shake"].includes(button)) throw new Error("Unsupported hardware button.")
      markerLabel = button
      await send({ kind: "button", button })
    } else if (action === "rotate") {
      const orientation = String(args.orientation ?? "portrait") as Extract<SimulatorInputAction, { kind: "rotate" }>["orientation"]
      if (!["portrait", "landscape-left", "landscape-right"].includes(orientation)) throw new Error("Unsupported orientation.")
      markerLabel = orientation
      await send({ kind: "rotate", orientation })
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
      this.assertAgentControl(caller, binding.computerId)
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
