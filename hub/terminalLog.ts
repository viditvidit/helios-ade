import { rmSync, writeFileSync } from "node:fs"
import { open, readFile, rename, writeFile, type FileHandle } from "node:fs/promises"
import { join } from "node:path"

export const terminalLimit = 1024 * 1024

// The first byte records truncation. Rotate atomically so a crash leaves a readable tail.
export function terminalLog(artifacts: string, id: string) {
  const path = join(artifacts, "..", "shell-" + id + ".log")
  let file: FileHandle | undefined, writing: Promise<void> | undefined
  let size = 0, queued = 0, gap = false
  let pending: Buffer[] = []

  async function flush() {
    while (pending.length) {
      const bytes = Buffer.concat(pending, queued)
      const dropped = gap
      pending = []
      queued = 0
      gap = false
      try {
        if (dropped || size + bytes.length > terminalLimit) {
          await file?.close()
          file = undefined
          const keep = Math.min(terminalLimit / 2, terminalLimit - bytes.length, size)
          const tail = dropped || !keep ? Buffer.alloc(0) : (await readFile(path)).subarray(-keep)
          await writeFile(path + ".next", Buffer.concat([Buffer.of(1), tail, bytes]), { mode: 0o600 })
          await rename(path + ".next", path)
          size = tail.length + bytes.length
        } else {
          file ??= await open(path, "a", 0o600)
          await file.appendFile(bytes)
          size += bytes.length
        }
      } catch (error) {
        gap = true
        console.error("Could not save terminal output", error)
      }
    }
    writing = undefined
  }

  return {
    create() { writeFileSync(path, Buffer.of(0), { mode: 0o600 }) },
    append(bytes: number[]) {
      pending.push(Buffer.from(bytes))
      queued += bytes.length
      // Bound the backlog even if the shell produces data faster than disk can write.
      if (queued > terminalLimit) {
        pending = [Buffer.concat(pending, queued).subarray(-terminalLimit / 2)]
        queued = pending[0].length
        gap = true
      }
      writing ??= new Promise<void>(resolve => setImmediate(resolve)).then(flush)
    },
    async close() {
      await writing
      await file?.close()
      file = undefined
    },
    async read() {
      const data = await readFile(path)
      return { gap: !!data[0], bytes: data.toString("base64", 1) }
    },
    remove() { rmSync(path, { force: true }) },
  }
}
