import { execFile } from "node:child_process"
import { promisify } from "node:util"

const run = promisify(execFile)
const activeForMs = 60_000

async function registry(name: string, field: RegExp) {
  const { stdout } = await run("/usr/sbin/ioreg", ["-n", name, "-r", "-d", "1", "-w", "0"], { timeout: 5000, maxBuffer: 16 * 1024 * 1024 })
  return field.exec(stdout)?.[1]
}

/** Whether someone used this Mac's keyboard, mouse or trackpad in the last minute and has not locked it. False when it cannot tell. */
export async function computerActive() {
  if (process.platform !== "darwin") return false
  try {
    const [idle, locked] = await Promise.all([
      registry("IOHIDSystem", /"HIDIdleTime"\s*=\s*(\d+)/),
      registry("Root", /"IOConsoleLocked"\s*=\s*(\w+)/),
    ])
    return idle !== undefined && locked !== "Yes" && Number(idle) / 1e6 < activeForMs
  } catch { return false }
}
