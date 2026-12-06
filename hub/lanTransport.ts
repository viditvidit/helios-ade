import { createHash } from "node:crypto"
import { connect as tlsConnect, type PeerCertificate } from "node:tls"
import type { Agent } from "undici"
import type { Host } from "../src/shared/hosts.ts"

// LAN devices are reached over TLS that trusts exactly one certificate: the one whose SHA-256 fingerprint was
// shown on the device at pairing. Hostnames are not checked because the pin is the identity.
export type LanPin = { address: string; port: number; fingerprint: string; certificate: string }
// The callbacks and methods the run stream uses. The SSH loopback WebSocket and the pinned LAN client both satisfy it.
export type DeviceSocket = {
  send(text: string): void
  close(): void
  onopen: ((event: Event) => void) | null
  onmessage: ((event: MessageEvent) => void) | null
  onerror: ((event: Event) => void) | null
  onclose: ((event: CloseEvent) => void) | null
}
export type LanReply = { status: number; deviceId?: string; data: unknown }

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex")

export function lanPin(host: Host): LanPin {
  if (host.transport !== "lan" || host.port === undefined || !host.fingerprint || !host.certificate) throw new Error("This computer is not paired over LAN")
  return { address: host.target, port: host.port, fingerprint: host.fingerprint, certificate: host.certificate }
}

function pinnedTls(pin: LanPin) {
  return {
    // The pinned certificate is the only trust anchor; the fingerprint check is what identifies the device.
    ca: pin.certificate,
    checkServerIdentity: (_hostname: string, certificate: PeerCertificate) =>
      sha256(certificate.raw) === pin.fingerprint ? undefined : new Error("This computer’s certificate changed. Pair it again from its pairing link."),
  }
}

// undici is loaded on first use, so SSH devices on older Node runtimes never import it.
const agents = new Map<string, Promise<Agent>>()
function agentFor(pin: LanPin): Promise<Agent> {
  // The key covers everything the agent trusts, so a different certificate never reuses a pinned agent.
  const key = `${pin.address}:${pin.port}:${pin.fingerprint}:${sha256(Buffer.from(pin.certificate))}`
  let agent = agents.get(key)
  if (!agent) {
    agent = import("undici").then(({ Agent }) => new Agent({ connect: pinnedTls(pin) }))
    agents.set(key, agent)
  }
  return agent
}

/** Parses `helios-pair://address:port#fp=<sha256 hex>&code=<code>` from the device. */
export function parsePairingLink(value: string) {
  let url: URL
  try { url = new URL(value.trim()) } catch { throw new Error("Paste the pairing link shown on the Windows PC.") }
  const params = new URLSearchParams(url.hash.slice(1))
  const port = Number(url.port)
  const fingerprint = params.get("fp") ?? ""
  const code = (params.get("code") ?? "").toUpperCase()
  if (url.protocol !== "helios-pair:" || !/^[A-Za-z0-9.-]{1,253}$/.test(url.hostname) || !Number.isInteger(port) || port < 1 || port > 65535 || !/^[a-f0-9]{64}$/.test(fingerprint) || !/^[A-Z2-9]{8,32}$/.test(code)) {
    throw new Error("The pairing link is incomplete. Copy it again from the Windows PC.")
  }
  return { address: url.hostname, port, fingerprint, code }
}

/**
 * Reads the device's certificate before pairing. This connection sends nothing; the fingerprint must match
 * the link, and every later request is made with the returned certificate pinned.
 */
export function probeLanCertificate(address: string, port: number, fingerprint: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (error?: Error, pem?: string) => {
      if (settled) return
      settled = true
      socket.destroy()
      error ? reject(error) : resolve(pem!)
    }
    // Verification is off only for this probe; nothing is sent until the fingerprint check passes on the next connection.
    const socket = tlsConnect({ host: address, port, rejectUnauthorized: false, timeout: 8_000 })
    socket.once("secureConnect", () => {
      const certificate = socket.getPeerX509Certificate()
      if (!certificate || sha256(certificate.raw) !== fingerprint) return finish(new Error("This computer’s certificate does not match the pairing link. Copy the link again from the Windows PC."))
      finish(undefined, certificate.toString())
    })
    socket.once("timeout", () => finish(new Error(`The Windows PC at ${address}:${port} did not respond. Check that it is on the same network.`)))
    socket.once("error", () => finish(new Error(`Could not reach ${address}:${port}. Check that the Windows PC is on the same network and Helios is running.`)))
  })
}

/** One pinned HTTPS request. The timeout covers the whole exchange, including the body. */
export async function lanRequest(pin: LanPin, path: string, options: { method?: "GET" | "POST"; token?: string; body?: unknown; timeout: number }): Promise<LanReply> {
  const { fetch } = await import("undici")
  const response = await fetch(`https://${pin.address}:${pin.port}${path}`, {
    dispatcher: await agentFor(pin),
    method: options.method ?? (options.body === undefined ? "GET" : "POST"),
    headers: {
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: AbortSignal.timeout(options.timeout),
  })
  const text = await response.text()
  let data: unknown
  try { data = text ? JSON.parse(text) : null } catch { throw new Error("The Windows PC returned an invalid response") }
  return { status: response.status, deviceId: response.headers.get("x-helios-device") ?? undefined, data }
}

/** The run stream's WebSocket to the device's /ws path, over the pinned certificate. */
export async function lanSocket(pin: LanPin, path: string): Promise<DeviceSocket> {
  const { WebSocket } = await import("undici")
  return new WebSocket(`wss://${pin.address}:${pin.port}${path}`, { dispatcher: await agentFor(pin) }) as unknown as DeviceSocket
}
