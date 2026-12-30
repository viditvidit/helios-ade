import test from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { validateDeviceHubPath, StreamTicketStore } from "../../hub/simulatorProxy.ts"
import { parseAndroidDevices, parseSimctlDevices, parseNodeVersion } from "../../hub/simulatorTools.ts"
import { SimulatorManager } from "../../hub/simulatorManager.ts"

test("validateDeviceHubPath allows safe stream/input paths and blocks exec/traversal", () => {
  assert.equal(validateDeviceHubPath("/api/devices", "read"), "/api/devices")
  assert.equal(validateDeviceHubPath("/api/devices/ABC-123/stream", "read"), "/api/devices/ABC-123/stream")
  assert.equal(validateDeviceHubPath("/api/devices/ABC-123/tap", "operate"), "/api/devices/ABC-123/tap")
  assert.equal(validateDeviceHubPath("/api/devices/ABC-123/ws", "ws"), "/api/devices/ABC-123/ws")

  // Read scope cannot reach operate endpoints
  assert.equal(validateDeviceHubPath("/api/devices/ABC-123/tap", "read"), undefined)
  assert.equal(validateDeviceHubPath("/api/devices/ABC-123/boot", "read"), undefined)

  // Forbidden dangerous endpoints (shell exec, app install, traversal)
  assert.equal(validateDeviceHubPath("/exec", "operate"), undefined)
  assert.equal(validateDeviceHubPath("/exec-ws", "ws"), undefined)
  assert.equal(validateDeviceHubPath("/api/devices/ABC-123/exec", "operate"), undefined)
  assert.equal(validateDeviceHubPath("/api/devices/ABC-123/install", "operate"), undefined)
  assert.equal(validateDeviceHubPath("/api/devices/../exec", "operate"), undefined)
  assert.equal(validateDeviceHubPath("/api/devices/%2e%2e/exec", "operate"), undefined)
  assert.equal(validateDeviceHubPath("/api/devices/ABC-123/stream\0", "read"), undefined)
})

test("StreamTicketStore issues, resolves, and revokes per-device tickets", () => {
  const store = new StreamTicketStore()
  const t1 = store.issue({ computerId: "local", deviceId: "UDID-1", platform: "ios", threadId: "chat-1" })
  const t2 = store.issue({ computerId: "local", deviceId: "UDID-1", platform: "ios", threadId: "chat-2" })
  assert.equal(store.get(t1.id)?.deviceId, "UDID-1")
  assert.equal(store.get("bogus"), undefined)

  store.revokeForDevice("local", "UDID-1", "chat-1")
  assert.equal(store.get(t1.id), undefined)
  assert.equal(store.get(t2.id)?.threadId, "chat-2")

  store.clear()
  assert.equal(store.get(t2.id), undefined)
})

test("parseSimctlDevices filters unavailable devices and sorts booted first", () => {
  const json = JSON.stringify({
    devices: {
      "com.apple.CoreSimulator.SimRuntime.iOS-27-1": [
        { udid: "AAA", name: "iPhone 17", state: "Shutdown", isAvailable: true },
        { udid: "BBB", name: "iPhone 17 Pro", state: "Booted", isAvailable: true },
        { udid: "CCC", name: "Old Phone", state: "Shutdown", isAvailable: false },
      ],
    },
  })
  const list = parseSimctlDevices(json)
  assert.equal(list.length, 2)
  assert.equal(list[0].id, "BBB")
  assert.equal(list[0].state, "booted")
  assert.equal(list[0].osVersion, "iOS 27.1")
  assert.equal(list[1].id, "AAA")
  assert.equal(list[1].state, "shutdown")
})

test("parseAndroidDevices merges running emulators and shutdown AVDs without duplicates", () => {
  const adbOut = [
    "List of devices attached",
    "emulator-5554          device product:sdk_gphone64_arm64 model:sdk_gphone64_arm64 device:emu64a transport_id:1",
    "R5CT12345              device product:physical",
  ].join("\n")
  const avds = "Pixel_9_Pro\nMedium_Phone_API_35\n"
  const running = new Map([["emulator-5554", "Pixel_9_Pro"]])
  const list = parseAndroidDevices(adbOut, avds, running)
  assert.equal(list.length, 2)
  assert.deepEqual(list.map(d => ({ id: d.id, name: d.name, state: d.state })), [
    { id: "emulator-5554", name: "Pixel_9_Pro", state: "booted" },
    { id: "avd:Medium_Phone_API_35", name: "Medium Phone API 35", state: "shutdown" },
  ])
})

test("parseNodeVersion checks 22.12+ minimum", () => {
  assert.equal(parseNodeVersion("v22.12.0").supported, true)
  assert.equal(parseNodeVersion("24.1.0").supported, true)
  assert.equal(parseNodeVersion("22.11.9").supported, false)
  assert.equal(parseNodeVersion("20.19.0").supported, false)
})

test("SimulatorManager enforces per-chat consent, plan mode, Take control, and run release", async () => {
  const dir = mkdtempSync(join(tmpdir(), "helios-sim-test-"))
  try {
    const fakeStore = { putArtifact: () => "deadbeef" }
    const manager = new SimulatorManager(fakeStore, dir)
    let changeCount = 0
    manager.onChange = () => { changeCount++ }

    const makeCaller = (overrides = {}) => ({
      id: "run-1",
      threadId: "chat-1",
      hostId: "local",
      state: "running",
      request: { mode: "build", prompt: "test" },
      turn: { providerKind: "codex" },
      ...overrides,
    })

    // Plan mode refuses control actions
    await assert.rejects(
      () => manager.agentOpen(makeCaller({ request: { mode: "plan", prompt: "test" } }), { deviceId: "UDID-1" }),
      /Plan and read-only modes/i,
    )
    await assert.rejects(
      () => manager.agentAct(makeCaller({ request: { mode: "plan", prompt: "test" } }), { action: "tap", x: 0.5, y: 0.5 }),
      /Plan and read-only modes/i,
    )

    // Cross-computer driving is refused with both computer names
    await assert.rejects(
      () => manager.agentAct(makeCaller({ runtimeHostId: "devbox" }), { action: "tap", computerId: "local", x: 0.5, y: 0.5 }),
      /devbox.*local/i,
    )

    // Agent control defaults off
    await assert.rejects(
      () => manager.agentAct(makeCaller(), { action: "tap", x: 0.5, y: 0.5 }),
      /Allow agent control/i,
    )

    // User enables agent control on a bound device
    const enabled = manager.setAgentControl("chat-1", true, {
      computerId: "local",
      platform: "ios",
      deviceId: "UDID-1",
      deviceName: "iPhone 17 Pro",
    })
    assert.equal(enabled.agentControlAllowed, true)
    assert.equal(enabled.agentDriving, false)
    assert.ok(changeCount >= 1)

    // Take control revokes agent control immediately
    const taken = manager.takeControl("chat-1")
    assert.equal(taken.agentControlAllowed, false)
    assert.equal(taken.agentDriving, false)

    await assert.rejects(
      () => manager.agentAct(makeCaller(), { action: "tap", x: 0.5, y: 0.5 }),
      /Allow agent control/i,
    )

    // Re-enable, simulate active run release
    manager.setAgentControl("chat-1", true)
    manager.releaseRun("run-1")
    assert.equal(manager.binding("chat-1")?.agentDriving, false)
    assert.equal(manager.binding("chat-1")?.deviceId, "UDID-1")

    await manager.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
