import { createHash } from "node:crypto"
import { readdir, readFile, realpath, stat } from "node:fs/promises"
import { join, relative, isAbsolute } from "node:path"
import type { ImportedHistory, ProviderImporter, ImportCandidate } from "../src/shared/imports.ts"
import type { SavedTurn } from "../src/shared/hub.ts"

const hash = (text: string) => createHash("sha256").update(text).digest("hex")
const MAX_BYTES = 32 * 1024 * 1024
export class CodexImporter implements ProviderImporter {
  capabilities = { provider: "codex", nativeContinuation: false }
  private async files(home: string) {
    const root = await realpath(home)
    const files: string[] = []
    const warnings: string[] = []
    async function walk(directory: string) {
      let entries
      try { entries = await readdir(directory, { withFileTypes: true }) }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") warnings.push(`Could not read ${relative(root, directory)}.`); return }
      for (const entry of entries) {
        if (files.length >= 2000) { warnings.push("Discovery reached 2,000 transcripts; some chats are omitted."); return }
        const path = join(directory, entry.name)
        if (entry.isDirectory()) await walk(path)
        else if (entry.isFile() && entry.name.endsWith(".jsonl")) files.push(path)
      }
    }
    await walk(join(root, "sessions")); await walk(join(root, "archived_sessions"))
    return { root, files, warnings }
  }
  private async parse(root: string, path: string): Promise<ImportedHistory> {
    const actual = await realpath(path)
    const local = relative(root, actual)
    if (local.startsWith("..") || isAbsolute(local)) throw new Error("Transcript is outside its account home")
    const info = await stat(actual)
    if (!info.isFile() || info.size > MAX_BYTES) throw new Error("Transcript exceeds the 32 MB import limit")
    const archive = await readFile(actual)
    if (archive.byteLength > MAX_BYTES) throw new Error("Transcript exceeds the 32 MB import limit")
    const gaps = new Set<string>()
    let nativeId = "", directory = "", title = "", updatedAt = info.mtimeMs
    const messages: { role: string; text: string; time?: number }[] = []
    const fallback: typeof messages = []
    for (const line of archive.toString("utf8").split("\n")) {
      if (!line.trim()) continue
      let record
      try { record = JSON.parse(line) } catch { gaps.add("Some transcript records could not be read."); continue }
      const p = record?.payload
      if (!p || typeof p !== "object") continue
      const time = Date.parse(record.timestamp)
      if (Number.isFinite(time)) updatedAt = Math.max(updatedAt, time)
      if (record.type === "session_meta") {
        if (typeof p.id === "string") nativeId = p.id
        if (typeof p.cwd === "string") directory = p.cwd
      } else if (record.type === "response_item" && p.type === "message" && ["user", "assistant"].includes(p.role)) {
        const parts: { text?: unknown }[] = Array.isArray(p.content) ? p.content : []
        const text = parts.filter(v => v && typeof v.text === "string").map(v => v.text).join("\n")
        if (parts.some(v => !v || typeof v.text !== "string")) gaps.add("Attachment records remain in the source archive. External files are not copied or rendered.")
        if (text) messages.push({ role: p.role, text, time: Number.isFinite(time) ? time : undefined })
      } else if (record.type === "response_item") gaps.add("Tool activity is preserved in the source archive, not normalized into the displayed chat.")
      else if (record.type === "event_msg" && ["user_message", "agent_message"].includes(p.type) && typeof p.message === "string") fallback.push({ role: p.type === "user_message" ? "user" : "assistant", text: p.message, time: Number.isFinite(time) ? time : undefined })
      else if (record.type === "compacted") gaps.add("The source contains compacted history; earlier context may be incomplete.")
    }
    if (!nativeId || nativeId.length > 200) throw new Error("Transcript has no valid native conversation ID")
    if (!messages.length && fallback.length) { messages.push(...fallback); gaps.add("Imported event messages because structured messages were unavailable.") }
    if (!messages.length) gaps.add("No accessible user or assistant messages were found.")
    const turns: SavedTurn[] = []
    for (const message of messages) {
      if (message.role === "user" || !turns.length) turns.push({ id: `import-${hash(JSON.stringify([root, nativeId, turns.length]))}`, prompt: message.role === "user" ? message.text : "[Earlier prompt unavailable]", parts: [], startedAt: message.time })
      if (message.role === "assistant") turns[turns.length - 1].parts.push({ type: "text", text: message.text })
      if (!title && message.role === "user") title = message.text.trim().split("\n")[0].slice(0, 120)
    }
    gaps.add("Native continuation is blocked because exclusive source ownership cannot be verified.")
    return { key: hash(local), nativeId, title: title || "Imported Codex chat", directory, updatedAt, continuation: "history-only", gaps: [...gaps], turns, archive }
  }
  async discover(home: string) {
    const { root, files, warnings } = await this.files(home)
    const conversations: ImportCandidate[] = []
    for (const file of files) {
      try { const { turns: _turns, archive: _archive, ...candidate } = await this.parse(root, file); conversations.push(candidate) }
      catch { warnings.push(`Could not import ${relative(root, file)}. It may be unavailable, oversized, or unsupported.`) }
    }
    // Codex's native index supplies user-facing titles when available.
    try {
      const index = join(root, "session_index.jsonl")
      if ((await stat(index)).size <= MAX_BYTES) {
        const names = new Map<string, string>()
        for (const line of (await readFile(index, "utf8")).split("\n")) {
          try { const row = JSON.parse(line); if (typeof row.id === "string" && typeof row.thread_name === "string") names.set(row.id, row.thread_name.slice(0, 120)) } catch { /* optional index record */ }
        }
        for (const conversation of conversations) conversation.title = names.get(conversation.nativeId) || conversation.title
      }
    } catch { /* Source messages remain the title fallback. */ }
    const seen = new Set<string>()
    return { conversations: conversations.sort((a, b) => b.updatedAt - a.updatedAt).filter(conversation => {
      if (seen.has(conversation.nativeId)) return false
      seen.add(conversation.nativeId); return true
    }), warnings }
  }
  async validateBinding(home: string, key: string) {
    try {
      await this.read(home, key)
      return { continuation: "history-only" as const, reason: "Exclusive source ownership cannot be verified." }
    } catch { return { continuation: "source-unavailable" as const, reason: "Source transcript is unavailable." } }
  }
  async read(home: string, key: string) {
    const { root, files } = await this.files(home)
    const file = files.find(path => hash(relative(root, path)) === key)
    if (!file) throw new Error("Source transcript is unavailable. Detect chats again.")
    return this.parse(root, file)
  }
}
