import { createHash } from "node:crypto"
import { readdir, realpath } from "node:fs/promises"
import { join, relative, isAbsolute } from "node:path"
import type { ImportedHistory, ProviderImporter, ImportCandidate } from "../src/shared/imports.ts"
import type { SavedTurn } from "../src/shared/hub.ts"
import { codexIndex, internalSource } from "./codex-index.ts"
import { codexItem, type SourceMessage } from "./codex-items.ts"
import { readCodexHistory, readCodexLines } from "./codex-history.ts"
import { isRasterImageData } from "../src/shared/chat-images.ts"

const hash = (text: string) => createHash("sha256").update(text).digest("hex")
class HiddenTranscript extends Error {}
const contextMessage = (text: string) => /^(?:# AGENTS\.md instructions\b|<environment_context>|Side conversation boundary\.|<permissions instructions>|<skills_instructions>|<app-context>|<skill\b)/.test(text.trimStart())
export class CodexImporter implements ProviderImporter {
  capabilities = { provider: "codex", nativeContinuation: false }
  private sources = new Map<string, Map<string, string>>()
  private async files(home: string) {
    const root = await realpath(home)
    const files: string[] = []
    const warnings: string[] = []
    async function walk(directory: string) {
      let entries
      try { entries = await readdir(directory, { withFileTypes: true }) }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") warnings.push(`Could not read ${relative(root, directory)}.`); return }
      for (const entry of entries) {
        const path = join(directory, entry.name)
        if (entry.isDirectory()) await walk(path)
        else if (entry.isFile() && entry.name.endsWith(".jsonl")) files.push(path)
      }
    }
    await walk(join(root, "sessions"))
    this.sources.set(root, new Map(files.map(path => [hash(relative(root, path)), path])))
    return { root, files, warnings }
  }
  private async parse(root: string, path: string): Promise<ImportedHistory> {
    const actual = await realpath(path)
    const local = relative(root, actual)
    if (local.startsWith("..") || isAbsolute(local)) throw new Error("Transcript is outside its account home")
    const transcript = await readCodexHistory(root, actual)
    const gaps = new Set<string>()
    let nativeId = "", directory = "", title = "", updatedAt = transcript.updatedAt
    let parentNativeId: string | undefined
    let messages: SourceMessage[] = []
    const nativeMessages: SourceMessage[] = []
    const completedIds = new Set<string>()
    const fallback: typeof messages = []
    const normalized = (text: string) => text.replace(/<image\b[^>]*>[\s\S]*?<\/image>/g, "").replace(/\s+/g, " ").trim()
    for await (const line of transcript.lines) {
      if (!line.trim()) continue
      let record
      try { record = JSON.parse(line) } catch { gaps.add("Some transcript records could not be read."); continue }
      const p = record?.payload
      if (!p || typeof p !== "object") continue
      const time = Date.parse(record.timestamp)
      if (Number.isFinite(time)) updatedAt = Math.max(updatedAt, time)
      if (record.type === "session_meta") {
        if (internalSource(p.source)) throw new HiddenTranscript("Internal agent sessions are not shown.")
        if (typeof p.id === "string") nativeId = p.id
        if (typeof p.cwd === "string") directory = p.cwd
        if (p.attached_thread === true && typeof p.forked_from_id === "string") parentNativeId = p.forked_from_id
      } else if (record.type === "event_msg" && p.type === "item_completed") {
        const item = codexItem(p.item, Number.isFinite(time) ? time : undefined)
        const id = typeof p.item?.id === "string" ? p.item.id : undefined
        if (item && (item.text || item.part) && !(item.role === "user" && contextMessage(item.text)) && (!id || !completedIds.has(id))) {
          nativeMessages.push(item)
          if (id) completedIds.add(id)
        }
      } else if (record.type === "response_item" && p.type === "message" && ["user", "assistant"].includes(p.role)) {
        const parts: { text?: unknown; type?: string; image_url?: unknown }[] = Array.isArray(p.content) ? p.content : []
        const text = parts.filter(v => v && typeof v.text === "string").map(v => v.text).join("\n")
        const images = p.role === "user" ? parts.flatMap(part => part?.type === "input_image" && isRasterImageData(part.image_url) ? [part.image_url] : []) : []
        if (parts.some(v => !v || (typeof v.text !== "string" && !images.includes(String(v.image_url))))) gaps.add("Some attachments cannot be displayed.")
        if ((text || images.length) && !(p.role === "user" && contextMessage(text))) messages.push({ role: p.role, text, ...(images.length ? { images } : {}), time: Number.isFinite(time) ? time : undefined, phase: p.role === "assistant" && p.phase === "commentary" ? "commentary" : undefined })
      } else if (record.type === "response_item" && p.type === "reasoning") {
        const summary = Array.isArray(p.summary) ? p.summary.flatMap((part: { text?: unknown } | null) => typeof part?.text === "string" ? [part.text] : []).join("\n\n") : ""
        if (summary) messages.push({ role: "assistant", text: summary, time: Number.isFinite(time) ? time : undefined, phase: "reasoning" })
      } else if (record.type === "response_item") gaps.add("Some tool activity cannot be displayed.")
      else if (record.type === "event_msg" && ["user_message", "agent_message"].includes(p.type) && typeof p.message === "string" && !contextMessage(p.message)) fallback.push({ role: p.type === "user_message" ? "user" : "assistant", text: p.message, time: Number.isFinite(time) ? time : undefined })
      else if (record.type === "compacted") gaps.add("The source contains compacted history; earlier context may be incomplete.")
    }
    if (!nativeId || nativeId.length > 200) throw new Error("Transcript has no valid native conversation ID")
    // Prefer native items only when they cover the visible user history too.
    // Native UserMessage items keep attachments separately from the prompt text.
    const sourcePrompts = new Map<string, SourceMessage[]>()
    for (const message of messages.filter(item => item.role === "user")) {
      const key = normalized(message.text)
      const matches = sourcePrompts.get(key) ?? []
      matches.push(message)
      sourcePrompts.set(key, matches)
    }
    for (const message of nativeMessages.filter(item => item.role === "user")) {
      const original = sourcePrompts.get(normalized(message.text))?.shift()
      if (original?.images) message.images = original.images
      if (original && /<image\b|^Image attachment: true$/m.test(original.text)) message.text = original.text
    }
    const nativePrompts = new Set(nativeMessages.filter(message => message.role === "user").map(message => normalized(message.text)))
    if (nativePrompts.size && messages.filter(message => message.role === "user").every(message => nativePrompts.has(normalized(message.text)))
      && nativeMessages.some(message => message.role === "assistant" && message.text && !message.phase)) messages = nativeMessages
    else if (nativePrompts.size) {
      // Older segments may lack native items for one turn. Keep that turn's
      // response records without discarding native activity from all the others.
      const groupTurns = (items: SourceMessage[]) => {
        const groups: SourceMessage[][] = []
        for (const item of items) {
          if (item.role === "user" || !groups.length) groups.push([])
          groups.at(-1)!.push(item)
        }
        return groups
      }
      const nativeTurns = groupTurns(nativeMessages)
      const merged = groupTurns(messages).flatMap(turn => {
        if (turn[0].role !== "user") return turn
        const index = nativeTurns.findIndex(native => native[0].role === "user"
          && normalized(native[0].text) === normalized(turn[0].text))
        if (index < 0) return turn
        const [native] = nativeTurns.splice(index, 1)
        const final = turn.findLast(item => item.role === "assistant" && !item.phase)
        return final && native.some(item => item.role === "assistant" && !item.phase
          && normalized(item.text) === normalized(final.text)) ? native : turn
      })
      messages = merged
    }
    if (!messages.some(message => message.phase !== "reasoning") && fallback.length) { messages = messages.concat(fallback); messages.sort((a, b) => (a.time ?? 0) - (b.time ?? 0)); gaps.add("Imported event messages because structured messages were unavailable.") }
    if (!messages.length) gaps.add("No accessible user or assistant messages were found.")
    const turns: SavedTurn[] = []
    for (const message of messages) {
      if (message.role === "user" || !turns.length) turns.push({ id: `import-${hash(JSON.stringify([root, nativeId, turns.length]))}`, prompt: message.role === "user" ? message.text : "[Earlier prompt unavailable]", parts: [], images: message.images, startedAt: message.time })
      if (message.role === "assistant") turns[turns.length - 1].parts.push(message.part ?? { type: "text", text: message.text, ...(message.phase ? { phase: message.phase } : {}) })
      if (!title && message.role === "user") title = message.text.trim().split("\n")[0].slice(0, 120)
    }
    return { key: hash(local), nativeId, parentNativeId, title: title || "Codex chat", directory, updatedAt, continuation: "history-only", gaps: [...gaps], turns }
  }
  async discover(home: string) {
    const rootPath = await realpath(home)
    const indexed = await codexIndex(rootPath)
    if (indexed) {
      this.sources.set(rootPath, new Map(indexed.map(({ path, candidate }) => [candidate.key, path])))
      return { conversations: indexed.map(row => row.candidate).sort((a, b) => b.updatedAt - a.updatedAt), warnings: [], complete: true }
    }
    const { root, files, warnings } = await this.files(home)
    const conversations: ImportCandidate[] = []
    for (const file of files) {
      try { const { turns, ...candidate } = await this.parse(root, file); if (turns.some(turn => turn.prompt !== "[Earlier prompt unavailable]")) conversations.push(candidate) }
      catch (error) { if (!(error instanceof HiddenTranscript)) warnings.push(`Could not read ${relative(root, file)}. It may be unavailable or unsupported.`) }
    }
    // Codex's native index supplies user-facing titles when available.
    try {
      const index = join(root, "session_index.jsonl")
      const names = new Map<string, string>()
      for await (const line of readCodexLines(index)) {
        try { const row = JSON.parse(line); if (typeof row.id === "string" && typeof row.thread_name === "string") names.set(row.id, row.thread_name.slice(0, 120)) } catch { /* optional index record */ }
      }
      for (const conversation of conversations) conversation.title = names.get(conversation.nativeId) || conversation.title
    } catch { /* Source messages remain the title fallback. */ }
    const seen = new Set<string>()
    return { conversations: conversations.sort((a, b) => b.updatedAt - a.updatedAt).filter(conversation => {
      if (seen.has(conversation.nativeId)) return false
      seen.add(conversation.nativeId); return true
    }), warnings, complete: warnings.length === 0 }
  }
  async validateBinding(home: string, key: string) {
    try {
      await this.read(home, key)
      return { continuation: "history-only" as const, reason: "Exclusive source ownership cannot be verified." }
    } catch { return { continuation: "source-unavailable" as const, reason: "Source transcript is unavailable." } }
  }
  async read(home: string, key: string) {
    const root = await realpath(home)
    if (!this.sources.has(root)) await this.discover(root)
    const file = this.sources.get(root)?.get(key)
    if (!file) throw new Error("Source transcript is unavailable. Detect chats again.")
    return this.parse(root, file)
  }
}
