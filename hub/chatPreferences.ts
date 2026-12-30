import { z } from "zod"
import type { ChatPreferences, ChatPreferenceChange } from "../src/shared/chatActivity.ts"
import type { PhoneDesktop } from "../src/shared/phoneSettings.ts"
import type { MarkCommand } from "./phoneCommands.ts"
import type { Store } from "./store.ts"

const time = z.number().int().nonnegative()
const lifecycle = z.object({ state: z.enum(["completed", "reopened"]), at: time, manual: z.boolean().optional(),
  mergedHead: z.string().optional(), branchHead: z.string().optional() })
const change = z.object({ id: z.string().min(1), pinned: z.boolean().optional(), readAt: time.optional(), lifecycle: lifecycle.nullable().optional() })
const sidebarSlot = z.array(z.enum(["title", "project", "preview", "agentIcon", "model", "device", "branch", "prStatus", "diffCounts", "timestamp"]))
const sidebarLayout = z.object({
  lead: sidebarSlot, context: sidebarSlot, meta: sidebarSlot, trailing: sidebarSlot, hidden: sidebarSlot,
  device: z.enum(["remote", "always"]), deviceLabel: z.enum(["icon", "name"]), useDefault: z.boolean(),
})
const desktop = z.object({ archivedChats: z.array(z.string()), temporary: z.array(z.string()), defaultMode: z.enum(["plan", "build"]),
  defaultModel: z.string().optional(), visualReplies: z.enum(["off", "auto", "prefer"]), sidebarLayout: sidebarLayout.optional() })
const request = z.object({ desktop: desktop.optional(), seed: z.boolean().optional(), reviewStartedAt: time.optional(), changes: z.array(change) })

export class ChatPreferenceStore {
  private store: Store
  private changed: () => void
  private cached?: ChatPreferences
  context?: PhoneDesktop

  constructor(store: Store, changed: () => void) {
    this.store = store
    this.changed = changed
    store.db.exec("CREATE TABLE IF NOT EXISTS chat_preferences(id TEXT PRIMARY KEY, pinned INTEGER, read_at INTEGER, lifecycle TEXT)")
    const saved = store.db.prepare("SELECT value FROM metadata WHERE key='phone_desktop'").get()
    if (saved) {
      try {
        const parsed = desktop.safeParse(JSON.parse(String(saved.value)))
        if (parsed.success) this.context = parsed.data
      } catch { /* Ignore invalid persisted desktop context. */ }
    }
  }

  read(): ChatPreferences {
    if (this.cached) return this.cached
    const start = this.store.db.prepare("SELECT value FROM metadata WHERE key='review_started_at'").get()
    const state: ChatPreferences = { reviewStartedAt: Number(start?.value ?? 0), pinnedChats: [], readReplies: Object.create(null), chatLifecycle: Object.create(null) }
    for (const row of this.store.db.prepare("SELECT * FROM chat_preferences ORDER BY rowid").all()) {
      const id = String(row.id)
      if (row.pinned) state.pinnedChats.push(id)
      if (row.read_at !== null) state.readReplies[id] = Number(row.read_at)
      if (row.lifecycle) state.chatLifecycle[id] = JSON.parse(String(row.lifecycle))
    }
    return this.cached = state
  }

  desktop(input: unknown) {
    const { desktop, changes, seed, reviewStartedAt } = request.parse(input)
    if (seed && reviewStartedAt === undefined) throw new Error("Missing read baseline")
    if (desktop) {
      const serialized = JSON.stringify(desktop)
      if (serialized !== JSON.stringify(this.context)) {
        this.context = desktop
        this.store.db.prepare("INSERT OR REPLACE INTO metadata VALUES ('phone_desktop',?)").run(serialized)
      }
    }
    if (seed || changes.length) this.write(changes, seed ? reviewStartedAt : undefined)
    return this.read()
  }

  mark(command: MarkCommand, family: Set<string>) {
    const id = command.chatId
    if (command.kind === "read") {
      const readAt = Math.max(this.read().reviewStartedAt, command.at)
      this.write([...family].map(id => ({ id, readAt })))
    } else if (command.kind === "pin") this.write([{ id, pinned: command.pinned, ...(command.pinned && { lifecycle: null }) }])
    else this.write([{ id, lifecycle: command.completed ? { state: "completed", manual: true, at: Date.now() } : null }])
  }

  private write(changes: ChatPreferenceChange[], seed?: number) {
    const { db } = this.store
    const changed = this.store.transaction(() => {
      if (seed !== undefined && !db.prepare("INSERT OR IGNORE INTO metadata VALUES ('review_started_at',?)").run(String(seed)).changes) return false
      // Explicit clears are distinct from absent fields, including phone edits made before the first desktop seed.
      const upsert = db.prepare(`INSERT INTO chat_preferences VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET
        pinned=CASE WHEN ? AND pinned IS NOT NULL THEN pinned ELSE COALESCE(excluded.pinned,pinned) END,
        read_at=CASE WHEN excluded.read_at IS NULL THEN read_at ELSE MAX(COALESCE(read_at,0),excluded.read_at) END,
        lifecycle=CASE WHEN ? AND lifecycle IS NOT NULL THEN lifecycle ELSE COALESCE(excluded.lifecycle,lifecycle) END`)
      for (const item of changes) upsert.run(item.id, item.pinned === undefined ? null : Number(item.pinned), item.readAt ?? null,
        item.lifecycle === undefined ? null : item.lifecycle === null ? "" : JSON.stringify(item.lifecycle), Number(seed !== undefined), Number(seed !== undefined))
      return true
    })
    if (changed) {
      this.cached = undefined
      this.changed()
    }
  }
}
