export type SimulatorPlatform = "ios" | "android"

export type SimulatorDeviceState = "booted" | "shutdown" | "booting" | "shutting-down" | "unknown"

export type SimulatorDevice = {
  id: string
  name: string
  platform: SimulatorPlatform
  state: SimulatorDeviceState
  osVersion?: string
  computerId: string
  computerName?: string
  /** True when Xcode 27's Device Hub (dtuhidd) has hijacked HID input on this iOS simulator. */
  inputBlocked?: boolean
}

export type SimulatorToolStatus = {
  name: "expo-device-hub" | "agent-device"
  pinnedVersion: string
  installedVersion?: string
  installed: boolean
  updateAvailable: boolean
  installing?: boolean
  error?: string
}

export type PlatformCapability = {
  available: boolean
  reason?: string
  details?: string[]
}

export type SimulatorHostCapabilities = {
  computerId: string
  computerName: string
  online: boolean
  enabled: boolean
  platform: string
  nodeVersion?: string
  nodeSupported: boolean
  ios: PlatformCapability
  android: PlatformCapability
  tools: {
    deviceHub: SimulatorToolStatus
    agentDevice: SimulatorToolStatus
  }
  hubRunning: boolean
  devices: SimulatorDevice[]
  error?: string
}

export type SimulatorActionKind =
  | "tap"
  | "swipe"
  | "type"
  | "key"
  | "button"
  | "rotate"
  | "launch"
  | "open_url"
  | "snapshot"

export type SimulatorActionMarker = {
  id: string
  kind: SimulatorActionKind
  /** Normalized 0..1 coordinates when applicable. */
  x?: number
  y?: number
  endX?: number
  endY?: number
  label?: string
  at: number
}

export type SimulatorChatBinding = {
  threadId: string
  computerId: string
  platform: SimulatorPlatform
  deviceId: string
  deviceName?: string
  agentControlAllowed: boolean
  agentDriving: boolean
  /** Timestamp set when an agent calls helios_device_open so the workbench opens/focuses the tab. */
  openedByAgentAt?: number
  lastAction?: SimulatorActionMarker
}

export type SimulatorStreamInfo = {
  computerId: string
  deviceId: string
  platform: SimulatorPlatform
  /** Live MJPEG URL served through the hub allowlist proxy using a short-lived stream ticket, when helper is running. */
  mjpegUrl?: string
  /** WebSocket stream URL served through the hub allowlist proxy using a short-lived stream ticket, when available. */
  wsUrl?: string
  /** Single-frame PNG endpoint using the stream ticket, always available as a WebKit-safe fallback. */
  frameUrl: string
  helperRunning: boolean
  inputBlocked?: boolean
  width?: number
  height?: number
}

export type SimulatorInputAction =
  | { kind: "tap"; x: number; y: number }
  | { kind: "swipe"; x: number; y: number; endX: number; endY: number; durationMs?: number }
  | { kind: "type"; text: string }
  | { kind: "key"; key: "Backspace" | "Enter" | "Tab" | "Escape" | "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight" }
  | { kind: "button"; button: "home" | "back" | "recents" | "lock" | "shake" }
  | { kind: "rotate"; orientation: "portrait" | "landscape-left" | "landscape-right" }

export interface SimulatorClient {
  list(computerId?: string): Promise<SimulatorHostCapabilities[]>
  setEnabled(enabled: boolean, computerId?: string): Promise<SimulatorHostCapabilities>
  installTools(computerId?: string, tool?: "expo-device-hub" | "agent-device"): Promise<SimulatorHostCapabilities>
  boot(computerId: string, deviceId: string, platform: SimulatorPlatform): Promise<SimulatorDevice>
  shutdown(computerId: string, deviceId: string, platform: SimulatorPlatform): Promise<void>
  openStream(computerId: string, deviceId: string, platform: SimulatorPlatform, threadId?: string): Promise<SimulatorStreamInfo>
  closeStream(computerId: string, deviceId: string, threadId?: string): Promise<void>
  sendInput(computerId: string, deviceId: string, platform: SimulatorPlatform, action: SimulatorInputAction): Promise<void>
  screenshot(computerId: string, deviceId: string, platform: SimulatorPlatform): Promise<Blob>
  repairIosInput(computerId: string, deviceId: string): Promise<void>
  setAgentControl(
    threadId: string,
    allowed: boolean,
    device?: { computerId: string; platform: SimulatorPlatform; deviceId: string; deviceName?: string },
  ): Promise<SimulatorChatBinding>
  takeControl(threadId: string): Promise<SimulatorChatBinding>
}
