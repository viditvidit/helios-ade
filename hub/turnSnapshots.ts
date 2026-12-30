import { constants } from "node:fs"
import { access, open, realpath } from "node:fs/promises"
import { join, resolve, sep } from "node:path"
import { createTextPatch } from "../src/shared/turnFileChanges.ts"
import type { TurnFileChange } from "../src/shared/runner.ts"
import { git } from "./gitWorktree.ts"

const MAX_FILE_BYTES = 512 * 1024
const MAX_CHANGED_FILES = 64
const REFLOG_LIMIT = 64
const LOCAL_COMMIT = /^commit(?: \((?:initial|amend)\))?:/
type Snapshot = { directory: string; head: string; files: Map<string, string | undefined>; initial: Set<string> }
export type TurnSnapshot = Snapshot[]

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

async function captureRoot(directory: string): Promise<Snapshot | undefined> {
  try {
    const head = (await git(directory, ["rev-parse", "HEAD"])).trim()
    const changed = await paths(directory, head)
    if (changed.size > MAX_CHANGED_FILES) return
    const files = new Map<string, string | undefined>()
    for (const path of changed.keys()) files.set(path, await workingFile(directory, path))
    return { directory, head, files, initial: new Set(files.keys()) }
  } catch { /* Provider edit receipts still cover reported changes. */ }
}

export async function captureTurnStart(roots: string[]) {
  const snapshots = await Promise.all(roots.map(captureRoot))
  if (snapshots.every(snapshot => snapshot !== undefined)) return snapshots
}

// Rebase the snapshot when HEAD moves by anything other than local commits (e.g. checkout, pull, rebase, reset).
async function resolveBase(before: Snapshot) {
  const currentHead = (await git(before.directory, ["rev-parse", "HEAD"])).trim()
  if (currentHead === before.head) return currentHead
  try {
    // Guard against Git falling back to the branch reflog when HEAD's reflog is missing.
    const reflog = (await git(before.directory, ["rev-parse", "--git-path", "logs/HEAD"])).trim()
    await access(resolve(before.directory, reflog))
    const entries = (await git(before.directory, ["log", "-g", "-n", String(REFLOG_LIMIT), "-z", "--format=%H%x00%gs", "HEAD"])).split("\0")
    if (entries[0] !== currentHead) return currentHead
    for (let i = 0; i + 1 < entries.length; i += 2) {
      const hash = entries[i], subject = entries[i + 1]
      if (hash === before.head) return before.head
      if (!LOCAL_COMMIT.test(subject)) return hash
    }
  } catch { /* Fall back to current HEAD when the reflog is unavailable. */ }
  return currentHead
}

async function changesSince(before: Snapshot, savePatch?: (patch: Buffer) => NonNullable<TurnFileChange["patch"]>) {
  const { directory } = before
  try {
    const expectedHead = before.head
    const head = await resolveBase(before)
    if (head !== expectedHead && before.head === expectedHead) {
      before.head = head
      for (const path of before.files.keys()) if (!before.initial.has(path)) before.files.delete(path)
    }
    const current = await paths(directory, head)
    const candidates = new Set([...current.keys(), ...before.files.keys()])
    if (candidates.size > MAX_CHANGED_FILES) return
    const files = new Map<string, TurnFileChange | undefined>()
    for (const path of candidates) {
      const oldText = before.files.has(path) ? before.files.get(path) : current.get(path) === "A" ? "" :
        await git(directory, ["show", `${head}:./${path}`]).then(value => text(Buffer.from(value))).catch(() => undefined)
      // Cache the original HEAD text when a clean file first changes during the run.
      if (before.head === head) before.files.set(path, oldText)
      const newText = await workingFile(directory, path)
      if (oldText === undefined || newText === undefined) continue
      if (oldText === newText) { files.set(path, undefined); continue }
      const diff = createTextPatch(path, oldText, newText)
      if (!diff) continue
      files.set(path, { path, additions: diff.additions, deletions: diff.deletions, patch: savePatch?.(Buffer.from(diff.patch)) })
    }
    return files
  } catch { /* Provider edit receipts still cover reported changes. */ }
}

// The execution checkout comes first. Other roots use absolute paths, including in a multi-folder project.
export async function captureTurnFiles(before: TurnSnapshot, reported: TurnFileChange[] | undefined,
  savePatch?: (patch: Buffer) => NonNullable<TurnFileChange["patch"]>) {
  const changes = await Promise.all(before.map(snapshot => changesSince(snapshot, savePatch)))
  if (!changes.every(files => files !== undefined)) return
  const files = new Map(reported?.map(file => [resolve(before[0].directory, file.path), file]))
  for (let index = changes.length - 1; index >= 0; index--) {
    for (const [path, file] of changes[index]) {
      const absolute = join(before[index].directory, path)
      if (!file) files.delete(absolute)
      else files.set(absolute, index === 0 ? file : { ...file, path: absolute })
    }
  }
  return [...files.values()]
}
