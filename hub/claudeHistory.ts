import { createReadStream } from "node:fs"
import { realpath } from "node:fs/promises"
import { join, sep } from "node:path"
import { createInterface } from "node:readline"
import { record, records, string } from "./acp.ts"
import type { SavedTurn } from "../src/shared/hub.ts"

type Metadata = Pick<SavedTurn, "modelId" | "reasoningEffort">

export async function* claudeMessages(home: string, directory: string, nativeId: string) {
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(nativeId)) return
  const root = await realpath(join(home, "projects"))
  const path = await realpath(join(root, directory.replace(/[^a-zA-Z0-9]/g, "-"), nativeId + ".jsonl"))
  if (!path.startsWith(root + sep)) return
  const input = createReadStream(path)
  const lines = createInterface({ input, crlfDelay: Infinity })
  try {
    for await (const line of lines) {
      if (!line.includes('"assistant"')) continue
      let row: Record<string, unknown>
      try { row = record(JSON.parse(line)) } catch { continue }
      if (row.type !== "assistant" || row.isSidechain || row.sessionId !== nativeId) continue
      const message = record(row.message)
      const modelId = string(message.model)
      if (!modelId || !/^claude-[\w.-]{1,100}$/.test(modelId)) continue
      yield { row, message, modelId }
    }
  } finally { lines.close(); input.destroy() }
}

export async function annotateClaudeHistory(turns: SavedTurn[], home: string, directory: string, nativeId: string) {
  const replies = turns.flatMap(turn => {
    if (turn.modelId) return []
    const text = turn.parts.find(part => part.type === "text" && !part.phase && part.text.trim())
    return text?.type === "text" ? [{ turn, text: text.text.trimStart(), length: 0, metadata: undefined as Metadata | undefined }] : []
  })
  if (!replies.length) return

  // ACP replay and older archives omit message metadata. Match their opening reply text
  // against this session's native assistant blocks, leaving conflicting matches unattributed.
  try {
    for await (const { row, message, modelId } of claudeMessages(home, directory, nativeId)) {
      const effort = string(row.perTurnEffort) ?? string(row.effort)
      const reasoningEffort = effort && /^[a-z]{1,20}$/.test(effort) ? effort : undefined
      for (const block of records(message.content)) {
        const text = block.type === "text" && string(block.text)?.trim()
        if (!text) continue
        for (const reply of replies) {
          if (text.length < reply.length || !reply.text.startsWith(text)) continue
          if (text.length > reply.length) {
            reply.length = text.length
            reply.metadata = { modelId, reasoningEffort }
          } else if (reply.metadata?.modelId !== modelId || reply.metadata.reasoningEffort !== reasoningEffort) {
            reply.metadata = undefined
          }
        }
      }
    }
  } catch { return } // Keep the source readable if Claude's local history is unavailable.

  for (const { turn, metadata } of replies) if (metadata) Object.assign(turn, metadata)
}
