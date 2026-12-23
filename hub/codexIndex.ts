import { DatabaseSync } from "./database.ts"
import { readdir, realpath } from "node:fs/promises"
import { join, relative, isAbsolute } from "node:path"
import { createHash } from "node:crypto"
import type { ImportCandidate } from "../src/shared/imports.ts"
import { isHeliosContextTitle } from "../src/shared/previewText.ts"

export const sourceKey = (root: string, path: string) => createHash("sha256").update(relative(root, path)).digest("hex")
export function internalSource(source: unknown) {
  if (typeof source === "object" && source !== null) return "subagent" in source
  if (typeof source !== "string") return false
  try { return internalSource(JSON.parse(source)) } catch { return source === "exec" || source === "subagent" }
}

// Read Codex's index without creating or modifying its database.
export async function codexIndex(root: string) {
  const name = (await readdir(root)).filter(name => /^state_\d+\.sqlite$/.test(name))
    .sort((a, b) => Number(b.match(/\d+/)![0]) - Number(a.match(/\d+/)![0]))[0]
  if (!name) return undefined
  const database = await realpath(join(root, name))
  if (relative(root, database).startsWith("..") || isAbsolute(relative(root, database))) throw new Error("Codex index is outside its account home")
  const db = new DatabaseSync(database, { readOnly: true })
  try {
    const columns = new Set(db.prepare("PRAGMA table_info(threads)").all().map(row => row.name))
    const rows = db.prepare(`SELECT id, rollout_path, cwd, title, updated_at, source, archived${columns.has("name") ? ",name" : ""}${columns.has("thread_source") ? ",thread_source" : ""}${columns.has("attached_thread_parent_id") ? ",attached_thread_parent_id" : ""} FROM threads`).all()
    return rows.filter(row => !row.archived && !internalSource(row.source) && (!row.thread_source || row.thread_source === "user"))
      .map(row => ({
        path: String(row.rollout_path),
        candidate: {
          key: sourceKey(root, String(row.rollout_path)), nativeId: String(row.id), directory: String(row.cwd),
          ...(row.attached_thread_parent_id ? { parentNativeId: String(row.attached_thread_parent_id) } : {}),
          title: (() => {
            const raw = String(row.name || row.title || "")
            return (raw && !isHeliosContextTitle(raw) ? raw : "Codex chat").slice(0, 120)
          })(), updatedAt: Number(row.updated_at) * 1000,
          continuation: "history-only", gaps: [],
        } satisfies ImportCandidate,
      }))
  } finally { db.close() }
}
