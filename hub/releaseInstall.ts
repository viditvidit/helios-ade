import { rename, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { Transform } from "node:stream"
import { record } from "./acp.ts"

// Nested project installs must read allow-scripts from npmrc, not the parent npm process.
export function npmInstallEnvironment(env: NodeJS.ProcessEnv) {
  return Object.fromEntries(Object.entries(env).filter(([key]) => key.toLowerCase() !== "npm_config_allow_scripts"))
}

export function isLinuxMusl() {
  return process.platform === "linux" && !record(record(process.report?.getReport()).header).glibcVersionRuntime
}

export function byteLimit(maxBytes: number, message: string, onChunk?: (chunk: Buffer) => void) {
  let bytes = 0
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      bytes += chunk.length
      if (bytes > maxBytes) return callback(new Error(message))
      onChunk?.(chunk)
      callback(null, chunk)
    },
  })
}

export async function activateRelease(directory: string, staging: string, id: string) {
  try { await rename(staging, join(directory, id)) } catch (error) {
    if (!["EEXIST", "ENOTEMPTY"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error
  }
  await writeFile(join(directory, "active.tmp"), id, { mode: 0o600 })
  await rename(join(directory, "active.tmp"), join(directory, "active"))
}
