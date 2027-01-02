import { PHONE_PATH, phoneNetwork } from "@helios/shared/phone"
import type { SavedHub } from "./storage"

/** `status` is 0 when no answer arrived, which leaves the outcome of a command unknown. */
export class HubError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
  /** The same request can be sent again. Any other error is the hub's final answer. */
  get temporary() { return this.status === 0 || this.status === 408 || this.status === 429 || this.status >= 500 }
}

export async function request<T>(hub: Pick<SavedHub, "url"> & { token?: string }, path: string, body?: unknown, timeout = 15_000): Promise<T> {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), timeout)
  try {
    const response = await fetch(hub.url + PHONE_PATH + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json", ...(hub.token ? { Authorization: `Bearer ${hub.token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body), signal: abort.signal,
    })
    const result = await response.json().catch(() => undefined) as (T & { error?: string }) | undefined
    // Protocol 1 hubs report an unsupported phone as a bad pairing code.
    if (path === "/pair" && response.status === 400 && result?.error?.startsWith("Check the pairing code")) {
      throw new HubError("Check the code and make sure Helios is up to date on both devices.", 400)
    }
    if (!response.ok) throw new HubError(result?.error ?? "Your computer could not handle this request.", response.status)
    if (result === undefined) throw new HubError("The connection dropped before the reply finished.", 0)
    return result
  } catch (error) {
    if (error instanceof HubError) throw error
    if (path.startsWith("/pair")) {
      const { host, hostname } = new URL(hub.url)
      if (phoneNetwork(hostname) === "tailscale") {
        throw new HubError("Can’t reach your computer. Turn on Tailscale on this phone, or choose the LAN address in Settings → Devices → Phones.", 0)
      }
      const reason = abort.signal.aborted ? "Timed out after 15 seconds." : error instanceof Error ? error.message : ""
      throw new HubError(`Can’t reach ${host}. ${reason} Check that both are on the same Wi-Fi and Local Network access, then try again.`, 0)
    }
    throw new HubError("Can’t reach your computer.", 0)
  } finally {
    clearTimeout(timer)
  }
}
