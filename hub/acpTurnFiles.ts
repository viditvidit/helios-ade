import { constants } from "node:fs"
import { open, realpath } from "node:fs/promises"
import { resolve, sep } from "node:path"
import { createTextPatch } from "../src/shared/turnFileChanges.ts"
import type { TurnFileChange } from "../src/shared/runner.ts"
import { git } from "./gitWorktree.ts"

const MAX_FILE_BYTES = 512 * 1024
const MAX_CHANGED_FILES = 64
type Snapshot = { head: string; files: Map<string, string | undefined> }

async function paths(directory: string, head: string) {
  const [tracked, untracked] = await Promise.all([
    git(directory, ["diff", "--relative", "--no-renames", "--no-ext-diff", "--no-textconv", "--name-status", "-z", head, "--", "."]),
    git(directory, ["ls-files", "--others", "--exclude-standard", "-z", "--", "."]),
  ])
  const changes = new Map(untracked.split("\0").filter(Boolean).map(path => [path, "A"]))
  const fields = tracked.split("\0")
  for (let i = 0; i + 1 < fields.length; i += 2) changes.set(fields[i + 1], fields[i])
  return changes
}

function text(buffer: Buffer) {
  if (buffer.length > MAX_FILE_BYTES || buffer.includes(0)) return
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buffer)
}

async function workingFile(directory: string, path: string) {
  const file = resolve(directory, path)
  if (!file.startsWith(directory.endsWith(sep) ? directory : directory + sep)) return
  try {
    if (await realpath(file) !== file) return
    const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const stat = await handle.stat()
      if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return
      const bytes = Buffer.alloc(stat.size + 1)
      const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0)
      if (bytesRead === stat.size) return text(bytes.subarray(0, bytesRead))
    } finally { await handle.close() }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return ""
  }
}

export async function captureAcpTurnStart(directory: string): Promise<Snapshot | undefined> {
  try {
    const head = (await git(directory, ["rev-parse", "HEAD"])).trim()
    const changed = await paths(directory, head)
    if (changed.size > MAX_CHANGED_FILES) return
    const files = new Map<string, string | undefined>()
    for (const path of changed.keys()) files.set(path, await workingFile(directory, path))
    return { head, files }
  } catch { /* Provider edit receipts still cover reported changes. */ }
}

export async function captureAcpTurnFiles(directory: string, before: Snapshot, savePatch: (patch: Buffer) => NonNullable<TurnFileChange["patch"]>) {
  try {
    const current = await paths(directory, before.head)
    const candidates = new Set([...current.keys(), ...before.files.keys()])
    if (candidates.size > MAX_CHANGED_FILES) return
    const files: TurnFileChange[] = []
    for (const path of candidates) {
      const oldText = before.files.has(path) ? before.files.get(path) : current.get(path) === "A" ? "" :
        await git(directory, ["show", `${before.head}:./${path}`]).then(value => text(Buffer.from(value))).catch(() => undefined)
      const newText = await workingFile(directory, path)
      if (oldText === undefined || newText === undefined || oldText === newText) continue
      const diff = createTextPatch(path, oldText, newText)
      if (!diff) continue
      files.push({ path, additions: diff.additions, deletions: diff.deletions, patch: savePatch(Buffer.from(diff.patch)) })
    }
    return files
  } catch { /* Provider edit receipts still cover reported changes. */ }
}
