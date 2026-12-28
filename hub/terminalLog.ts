import { appendFileSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export const terminalLimit = 1024 * 1024

// The first byte records truncation. Rotate atomically so a crash leaves a readable tail.
export function terminalLog(artifacts: string, id: string) {
  const path = join(artifacts, "..", "shell-" + id + ".log")
  let size = 0
  return {
    create() { writeFileSync(path, Buffer.of(0), { mode: 0o600 }) },
    append(bytes: number[]) {
      try {
        if (size + bytes.length > terminalLimit) {
          const tail = readFileSync(path).subarray(-terminalLimit / 2)
          writeFileSync(path + ".next", Buffer.concat([Buffer.of(1), tail]), { mode: 0o600 })
          renameSync(path + ".next", path)
          size = tail.length
        }
        appendFileSync(path, Buffer.from(bytes))
        size += bytes.length
      } catch (error) {
        // Keep the live shell usable if the device runs out of space.
        console.error("Could not save terminal output", error)
      }
    },
    read() {
      const data = readFileSync(path)
      return { gap: !!data[0], bytes: [...data.subarray(1)] }
    },
    remove() { rmSync(path, { force: true }) },
  }
}
