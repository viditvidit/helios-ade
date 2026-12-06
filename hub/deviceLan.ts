import { createHash, X509Certificate } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { createServer, type Server } from "node:https"
import { networkInterfaces } from "node:os"
import { join } from "node:path"
import type { Duplex } from "node:stream"
import type { IncomingMessage, ServerResponse } from "node:http"
import { DEVICE_PROTOCOL } from "../src/shared/devices.ts"
import type { DevicePairing } from "./devicePairing.ts"

// The device's LAN listener. It serves the same handler as loopback, over TLS with a persistent self-signed
// certificate. The coordinator pins that certificate's fingerprint, which the pairing link carries.
const MAX_PAIRING_BODY = 4096

export type LanListener = { port: number; address: string; close(): void }

async function tlsIdentity(directory: string) {
  const certificatePath = join(directory, "lan-cert.pem"), keyPath = join(directory, "lan-key.pem")
  if (existsSync(certificatePath) && existsSync(keyPath)) return { cert: readFileSync(certificatePath, "utf8"), key: readFileSync(keyPath, "utf8") }
  const { generate } = await import("selfsigned")
  const now = Date.now()
  const pems = await generate([{ name: "commonName", value: "helios-device" }], {
    keyType: "ec", curve: "P-256", algorithm: "sha256",
    notBeforeDate: new Date(now), notAfterDate: new Date(now + 10 * 365 * 24 * 3600 * 1000),
    extensions: [
      { name: "basicConstraints", cA: false, critical: true },
      { name: "keyUsage", digitalSignature: true, keyEncipherment: true, critical: true },
      { name: "extKeyUsage", serverAuth: true },
    ],
  })
  // The key stays private to this device's account; the certificate is public but kept beside it.
  writeFileSync(keyPath, pems.private, { mode: 0o600 })
  writeFileSync(certificatePath, pems.cert, { mode: 0o600 })
  return { cert: pems.cert, key: pems.private }
}

// A computer with several adapters advertises the first non-internal IPv4 address.
function lanAddress() {
  for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses ?? []) {
      const family = String(address.family)
      if ((family === "IPv4" || family === "4") && !address.internal) return address.address
    }
  }
  throw new Error("No LAN IPv4 address found. Set HELIOS_DEVICE_LAN to this computer’s address, for example 192.168.1.20:7777.")
}

function readLimited(request: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    request.on("data", (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) { request.destroy(); return reject(new Error("Request too large")) }
      chunks.push(chunk)
    })
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")))
    request.on("error", reject)
  })
}

/**
 * Starts the device's TLS listener on `spec` (host:port). `/device/pair` is answered here and nowhere else;
 * every other request goes to the loopback handler, which checks the bearer token.
 */
export async function startLanListener(options: {
  spec: string
  dataDirectory: string
  deviceId: string
  pairing: DevicePairing
  handle: (request: IncomingMessage, response: ServerResponse) => void
  upgrade: (request: IncomingMessage, socket: Duplex, head: Buffer) => void
}): Promise<LanListener> {
  const separator = options.spec.lastIndexOf(":")
  const host = options.spec.slice(0, separator), port = Number(options.spec.slice(separator + 1))
  if (separator < 1 || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error("HELIOS_DEVICE_LAN must be host:port")
  const { cert, key } = await tlsIdentity(options.dataDirectory)
  const fingerprint = createHash("sha256").update(new X509Certificate(cert).raw).digest("hex")
  const address = host === "0.0.0.0" || host === "::" ? lanAddress() : host

  let timer: ReturnType<typeof setTimeout> | undefined
  // Each code is single use and expires; a new one replaces it whenever it is spent, expires, or runs out of attempts.
  const issue = () => {
    clearTimeout(timer)
    const { code, expiresAt } = options.pairing.issueCode()
    const link = `helios-pair://${address}:${port}#fp=${fingerprint}&code=${code}`
    writeFileSync(join(options.dataDirectory, "pairing.txt"), `${link}\n\nEnter this link on the coordinating computer. The code works once and expires in five minutes.\n`, { mode: 0o600 })
    process.stdout.write(`Helios LAN pairing link: ${link}\n`)
    timer = setTimeout(issue, expiresAt - Date.now())
    timer.unref()
  }

  const pair = async (request: IncomingMessage, response: ServerResponse) => {
    response.setHeader("X-Helios-Device", options.deviceId)
    const send = (status: number, body: unknown) => { response.writeHead(status, { "Content-Type": "application/json" }); response.end(JSON.stringify(body)) }
    try {
      const { code } = JSON.parse(await readLimited(request, MAX_PAIRING_BODY)) as { code?: unknown }
      const token = options.pairing.redeem(code)
      send(200, { deviceId: options.deviceId, protocol: DEVICE_PROTOCOL, token })
    } catch (error) {
      send(400, { error: error instanceof Error ? error.message : "Invalid pairing request" })
    } finally {
      if (!options.pairing.pending()) issue()
    }
  }

  const server: Server = createServer({ key, cert }, (request, response) => {
    if (request.method === "POST" && new URL(request.url ?? "/", "http://localhost").pathname === "/device/pair") { void pair(request, response); return }
    options.handle(request, response)
  })
  server.requestTimeout = 30_000
  server.on("upgrade", options.upgrade)
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(port, host, resolve) })
  issue()
  return {
    port: (server.address() as { port: number }).port,
    address,
    close() { clearTimeout(timer); server.close() },
  }
}
