import { createReadStream } from "node:fs"
import { open, readdir, realpath } from "node:fs/promises"
import { isAbsolute, join, relative } from "node:path"
import { createInterface } from "node:readline"

type Boundary = { thread_id: string; end_byte_offset: number; end_ordinal_exclusive: number }
type Segment = { path: string; length: number; boundary?: Boundary }

export async function* readCodexLines(path: string, length?: number) {
  const input = createReadStream(path, length === undefined ? {} : { end: length - 1 })
  const lines = createInterface({ input, crlfDelay: Infinity })
  try { for await (const line of lines) yield line }
  finally { lines.close(); input.destroy() }
}

// Read saved prefixes in order, without buffering entire rollout files.
// Side chats stop at inherited parent context, but retain their own older segments.
export async function readCodexHistory(root: string, path: string) {
  const visited = new Set<string>()
  const segments: Segment[] = []
  let files: string[] | undefined
  let boundary: Boundary | undefined, expectedId: string | undefined
  let attached = false, updatedAt = 0
  let inheritedOrdinal = 0
  async function candidates(directory: string): Promise<string[]> {
    const paths: string[] = []
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const child = join(directory, entry.name)
      if (entry.isDirectory()) {
        for (const nested of await candidates(child)) paths.push(nested)
      } else if (entry.isFile() && entry.name.endsWith(".jsonl")) paths.push(child)
    }
    return paths
  }
  while (true) {
    const actual = await realpath(path)
    const local = relative(root, actual)
    if (local.startsWith("..") || isAbsolute(local)) throw new Error("Transcript is outside its account home")
    if (visited.has(actual)) throw new Error("Transcript history contains a cycle")
    visited.add(actual)
    const handle = await open(actual, "r")
    let length: number
    try {
      const info = await handle.stat()
      length = boundary?.end_byte_offset ?? info.size
      if (!info.isFile() || !Number.isSafeInteger(length) || length < 1 || length > info.size)
        throw new Error("Transcript segment is unavailable or its history boundary is invalid")
      if (!segments.length) updatedAt = info.mtimeMs
      if (boundary) {
        const last = Buffer.alloc(1)
        const { bytesRead } = await handle.read(last, 0, 1, length - 1)
        if (bytesRead !== 1 || last[0] !== 10) throw new Error("Transcript history boundary is not a complete record")
      }
    } finally { await handle.close() }
    let meta
    for await (const line of readCodexLines(actual, length)) {
      const record = JSON.parse(line)
      meta = record.type === "session_meta" ? record.payload : undefined
      break
    }
    if (!meta) throw new Error("Transcript has no session metadata")
    if (expectedId && meta.id !== expectedId) {
      if (attached && boundary) {
        inheritedOrdinal = boundary.end_ordinal_exclusive
        break
      }
      throw new Error("Transcript history belongs to a different conversation")
    }
    segments.push({ path: actual, length, boundary })
    const base = meta.history_base
    if (meta.history_mode !== "paginated" || !base) break
    if (typeof base.thread_id !== "string" || !/^[a-f0-9-]{36}$/i.test(base.thread_id)
      || !Number.isSafeInteger(base.end_byte_offset) || base.end_byte_offset < 1
      || !Number.isSafeInteger(base.end_ordinal_exclusive) || base.end_ordinal_exclusive < 1)
      throw new Error("Transcript has an invalid history reference")
    files ??= await candidates(join(root, "sessions"))
    const matches = files.filter(candidate => candidate !== actual
      && (candidate.endsWith(`-${base.thread_id}.jsonl`) || candidate.endsWith(`_${base.thread_id}.jsonl`)))
    if (matches.length !== 1) throw new Error("Earlier transcript segment could not be uniquely located")
    path = matches[0]; boundary = base; expectedId = meta.id; attached = meta.attached_thread === true
  }
  async function* lines() {
    // Saved ordinals count earlier records, including parent history omitted from side chats.
    let count = inheritedOrdinal
    for (const segment of segments.reverse()) {
      for await (const line of readCodexLines(segment.path, segment.length)) { count++; yield line }
      if (segment.boundary && count !== segment.boundary.end_ordinal_exclusive)
        throw new Error("Transcript history boundary does not match its saved segment")
    }
  }
  return { lines: lines(), updatedAt }
}
