import type { SimulatorGesture, SimulatorInputAction, SimulatorScreen } from "../src/shared/simulator.ts"
import type { DeviceHubEndpoint, StreamTicket } from "./simulatorProxy.ts"
import type { WebSocketPeer } from "./webSocket.ts"

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

// The helper sends admission (131) and screen configuration (130) independently of the video.
function openInput(endpoint: DeviceHubEndpoint, id: string) {
  const socket = new WebSocket(`ws://127.0.0.1:${endpoint.port}/vendor/serve-sim/helper/ws?device=${encodeURIComponent(id)}`, "serve-sim.token." + endpoint.token)
  socket.binaryType = "arraybuffer"
  return socket
}

type ScreenConfig = {
  width: number
  height: number
  orientation?: string
  deviceOrientation?: string
  screenOrientation?: string
  supportsHingeAngle?: boolean
  supportsPhysicalOrientation?: boolean
  inputUnavailable?: boolean
}

function screenGeometry(config: ScreenConfig): SimulatorScreen {
  // Physical left and right are opposite to the interface orientation.
  const physical = config.deviceOrientation
  const orientation = physical === "landscape-right" ? "landscape_left"
    : physical === "landscape-left" ? "landscape_right"
    : physical === "pud" ? "portrait_upside_down"
    : physical === "portrait" ? "portrait"
    : config.orientation ?? config.screenOrientation
  const angle = orientation === "landscape_left" ? 90 : orientation === "landscape_right" ? -90
    : orientation === "portrait_upside_down" ? 180 : 0
  const wide = config.width > config.height
  const landscape = Math.abs(angle) === 90 || wide
  return { landscape, rotation: wide && Math.abs(angle) === 90 ? 0 : angle }
}

export function openAndroidSocket(endpoint: DeviceHubEndpoint, id: string, video: boolean) {
  const path = `/vendor/serve-emu/ws?device=${encodeURIComponent(id)}&${video ? "frame-meta=1" : "video=0"}`
  const socket = new WebSocket(`ws://127.0.0.1:${endpoint.port}${path}`, "serve-emu.token." + endpoint.token)
  socket.binaryType = "arraybuffer"
  return socket
}

export function androidKeycode(action: Extract<SimulatorInputAction, { kind: "key" | "button" }>) {
  const code = action.kind === "key"
    ? { Backspace: 67, Enter: 66, Tab: 61, Escape: 111, ArrowUp: 19, ArrowDown: 20, ArrowLeft: 21, ArrowRight: 22 }[action.key]
    : { home: 3, back: 4, recents: 187, lock: 26, shake: 82 }[action.button]
  if (!Number.isInteger(code)) throw new Error("Unsupported emulator key.")
  return code
}

export function connectSimulatorInput(endpoint: DeviceHubEndpoint, ticket: StreamTicket, peer: WebSocketPeer) {
  const android = ticket.platform === "android"
  const socket = android ? openAndroidSocket(endpoint, ticket.deviceId, false) : openInput(endpoint, ticket.deviceId)
  const expiry = setTimeout(() => peer.close(), ticket.expiresAt - Date.now())
  const timeout = setTimeout(() => peer.close(), 10_000)
  const error = (message: string) => peer.send(JSON.stringify({ type: "error", message }))
  let screen: ScreenConfig | undefined
  let admitted = false
  let drain: NodeJS.Timeout | undefined
  let nextCheck = 0
  ticket.input = peer
  peer.onMessage = text => {
    if ((!android && !screen) || socket.readyState !== WebSocket.OPEN || Date.now() >= ticket.expiresAt) return peer.close()
    const action: SimulatorGesture | SimulatorInputAction = JSON.parse(text)
    if (action.kind === "tap" || action.kind === "swipe" || (action.kind === "type" && (typeof action.text !== "string" || action.text.length !== 1))) return peer.close()
    if (android) {
      const send = (event: object) => socket.send(JSON.stringify({ ...event, ack: false, record: false }))
      if (action.kind === "touch" && validTouch(action)) {
        const phase = action.phase === "begin" ? "down" : action.phase === "end" ? "up" : "move"
        send({ type: "touch", action: phase, x: action.x, y: action.y })
      } else if (action.kind === "type") send({ type: "text", text: action.text })
      else if (action.kind === "key" || action.kind === "button") send({ type: "key", keycode: androidKeycode(action) })
      else peer.close()
      return
    }
    void sendInput(socket, action, screen).catch(reason => error(reason.message))
    // A live video connection does not imply responsive input. Probe after interaction, never on an idle device.
    if (!drain && Date.now() >= nextCheck && (action.kind !== "touch" || action.phase === "end")) {
      socket.send(Uint8Array.of(17))
      drain = setTimeout(() => peer.close(), 2000)
      nextCheck = Date.now() + 1000
    }
  }
  if (android) socket.onopen = () => {
    clearTimeout(timeout)
    peer.send(JSON.stringify({ type: "ready" }))
  }
  socket.onmessage = event => {
    if (android) {
      // Successful input is unacknowledged. An error returns the preview to ADB input.
      if (typeof event.data === "string") peer.close()
      return
    }
    const bytes = Buffer.from(event.data)
    if (bytes[0] === 145) {
      clearTimeout(drain)
      drain = undefined
      if (bytes[1] !== 1) peer.close()
      return
    }
    if (bytes[0] === 131) admitted = true
    if (!admitted || bytes[0] !== 130) return
    try {
      const config: ScreenConfig = JSON.parse(bytes.subarray(1).toString())
      if (config.inputUnavailable) return peer.close()
      clearTimeout(timeout)
      screen = config
      peer.send(JSON.stringify({ type: "ready", screen: screenGeometry(config) }))
    } catch { peer.close() }
  }
  socket.onclose = socket.onerror = () => peer.close()
  return () => {
    clearTimeout(timeout)
    clearTimeout(expiry)
    clearTimeout(drain)
    ticket.input = undefined
    socket.close()
  }
}

function waitForPacket(socket: WebSocket, tag: number) {
  return new Promise<Uint8Array>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Simulator input timed out.")), 10_000)
    socket.onmessage = event => {
      const packet = new Uint8Array(event.data)
      if (packet[0] !== tag) return
      clearTimeout(timer)
      resolve(packet)
    }
    socket.onerror = socket.onclose = () => { clearTimeout(timer); reject(new Error("Simulator input unavailable. Reconnect the preview.")) }
  })
}

// One-off agent actions can run without an open workbench.
export async function iosInput(endpoint: DeviceHubEndpoint, id: string, action: SimulatorInputAction, check?: () => void) {
  const socket = openInput(endpoint, id)
  try {
    await waitForPacket(socket, 131)
    check?.()
    await sendInput(socket, action, undefined, check)
    if (socket.readyState !== WebSocket.OPEN) throw new Error("Simulator input disconnected.")
    if (action.kind === "button" || action.kind === "rotate") {
      // Hardware actions are outside the helper's ordered input queue.
      await pause(40)
      if (socket.readyState !== WebSocket.OPEN) throw new Error("Simulator input disconnected.")
    } else {
      // Closing a socket discards queued touches and keys. Ask for a drain (17) and await its result (145).
      socket.send(Uint8Array.of(17))
      if ((await waitForPacket(socket, 145))[1] !== 1) throw new Error("Simulator input was not accepted.")
    }
  } finally {
    socket.close()
  }
}

function validPoint({ x, y }: SimulatorGesture) {
  return Number.isFinite(x) && x >= 0 && x <= 1 && Number.isFinite(y) && y >= 0 && y <= 1
}

function validTouch(action: Extract<SimulatorGesture, { kind: "touch" }>) {
  return validPoint(action) && ["begin", "move", "end"].includes(action.phase)
}

async function sendInput(socket: WebSocket, action: SimulatorInputAction | SimulatorGesture, screen?: ScreenConfig, check?: () => void) {
  const send = (code: number, event: object) => socket.send(Buffer.concat([Buffer.from([code]), Buffer.from(JSON.stringify(event))]))
  if (action.kind === "touch") {
    const { phase, x, y } = action
    if (!screen || !validTouch(action)) throw new Error("Invalid simulator touch.")
    send(3, { type: phase, x, y })
  } else if (action.kind === "scroll") {
    const { x, y, dx, dy } = action
    if (!screen || !validPoint(action) || ![dx, dy].every(v => Number.isFinite(v) && Math.abs(v) <= 1)) {
      throw new Error("Invalid simulator scroll.")
    }
    send(11, { x, y, dx, dy })
  } else if (action.kind === "tap" || action.kind === "swipe") {
    const { x, y } = action
    const swipe = action.kind === "swipe"
    const endX = swipe ? action.endX : x, endY = swipe ? action.endY : y
    if (![x,y,endX,endY].every(v => Number.isFinite(v) && v >= 0 && v <= 1)) throw new Error("Invalid touch coordinates.")
    send(3, { type: "begin", x, y })
    if (swipe) {
      const duration = Math.min(5000, Math.max(40, action.durationMs ?? 250))
      const steps = Math.ceil(duration / 16)
      for (let step = 1; step <= steps; step++) {
        await pause(duration / steps)
        check?.()
        send(3, { type: "move", x: x + (endX - x) * step / steps, y: y + (endY - y) * step / steps })
      }
    } else await pause(40)
    send(3, { type: "end", x: endX, y: endY })
  } else if (action.kind === "rotate") {
    if (!["portrait", "landscape-left", "landscape-right"].includes(action.orientation)) throw new Error("Invalid simulator orientation.")
    const deviceOrientation = action.orientation === "portrait" ? "portrait" : action.orientation === "landscape-left" ? "landscape-right" : "landscape-left"
    send(7, {
      orientation: action.orientation.replace("-", "_"),
      ...(screen?.supportsHingeAngle && screen.supportsPhysicalOrientation ? { deviceOrientation } : {}),
    })
  } else if (action.kind === "button") {
    if (action.button !== "home" && action.button !== "lock") throw new Error("Unsupported iOS button.")
    send(4, action.button === "home" ? { button: "home" } : { button: "power", page: 12, usage: 48 })
  } else if (action.kind === "key" || action.kind === "type") {
    const events = action.kind === "key" ? [{ usage: { Enter: 40, Escape: 41, Backspace: 42, Tab: 43, ArrowRight: 79, ArrowLeft: 80, ArrowDown: 81, ArrowUp: 82 }[action.key], shift: false }] : Array.from(action.text, characterKey)
    for (const { usage, shift } of events) {
      check?.()
      if (!Number.isInteger(usage)) throw new Error("Unsupported simulator key.")
      if (shift) send(6, { type: "down", usage: 225 })
      send(6, { type: "down", usage })
      if (!screen) await pause(5)
      send(6, { type: "up", usage })
      if (shift) send(6, { type: "up", usage: 225 })
    }
  } else throw new Error("Unsupported simulator input.")
}

function characterKey(char: string) {
  const plain = "abcdefghijklmnopqrstuvwxyz1234567890\n\0\0\t -=[]\\\0;'`,./"
  const shifted = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ!@#$%^&*()     _+{}| :"~<>?'
  const index = plain.indexOf(char)
  const key = index < 0 ? shifted.indexOf(char) : index
  if (key < 0 || char === "\0") throw new Error("Simulator typing supports US keyboard characters only.")
  return { usage: key + 4, shift: index < 0 }
}
