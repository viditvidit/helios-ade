import type { DraftAttachment } from "./types"
import type { PhoneCommand, PhoneCredential } from "@helios/shared/phone"
import * as SecureStore from "expo-secure-store"
import { openDatabaseSync } from "expo-sqlite"

// Small reads and outbox writes are synchronous, so saved chats paint on the first frame and a message is on disk before it is sent.
const db = openDatabaseSync("helios.db")
db.execSync(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, savedAt INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS outbox (position INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, value TEXT NOT NULL);
`)

const credentialKey = "helios.hub"
export type SavedHub = PhoneCredential & { url: string }

export const credentials = {
  load(): SavedHub | undefined {
    const value = SecureStore.getItem(credentialKey)
    return value ? JSON.parse(value) as SavedHub : undefined
  },
  save: (hub: SavedHub) => SecureStore.setItem(credentialKey, JSON.stringify(hub), { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }),
  clear: () => SecureStore.deleteItemAsync(credentialKey),
}

const savedChats = 60

export const cache = {
  load<T>(key: string): T | undefined {
    const row = db.getFirstSync<{ value: string }>("SELECT value FROM cache WHERE key = ?", key)
    if (!row) return
    try { return JSON.parse(row.value) as T } catch { return undefined }
  },
  /** Losing a cached copy only costs a reload, so a failed write is ignored. */
  save(key: string, value: string) {
    db.runAsync("INSERT OR REPLACE INTO cache VALUES (?, ?, ?)", key, value, Date.now())
      .then(() => db.runAsync("DELETE FROM cache WHERE key LIKE 'chat:%' AND key NOT IN (SELECT key FROM cache WHERE key LIKE 'chat:%' ORDER BY savedAt DESC LIMIT ?)", savedChats))
      .catch(() => {})
  },
  remove(key: string) { db.runAsync("DELETE FROM cache WHERE key = ?", key).catch(() => {}) },
}

export type OutboxCommand = Extract<PhoneCommand, { kind: "send" | "start" | "pin" | "complete" | "read" }>
export type OutboxEntry = {
  command: OutboxCommand
  files?: DraftAttachment[]
  copyFailed?: true
  uncertain?: boolean
  /** Set before the first request, because the hub may act on a request whose reply never arrives. */
  attempted?: true
  /** The hub's final refusal. */
  failed?: string
}

export const outboxRows = {
  load: () => db.getAllSync<{ value: string }>("SELECT value FROM outbox ORDER BY position").map(row => JSON.parse(row.value) as OutboxEntry),
  add: (entry: OutboxEntry) => { db.runSync("INSERT INTO outbox (id, value) VALUES (?, ?)", entry.command.id, JSON.stringify(entry)) },
  update: (id: string, entry: OutboxEntry) => { db.runSync("UPDATE outbox SET id = ?, value = ? WHERE id = ?", entry.command.id, JSON.stringify(entry), id) },
  remove: (id: string) => { db.runSync("DELETE FROM outbox WHERE id = ?", id) },
}

export function clearSavedData() {
  db.execSync("DELETE FROM cache; DELETE FROM outbox;")
}
