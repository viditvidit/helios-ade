import AsyncStorage from "@react-native-async-storage/async-storage"
import { useSyncExternalStore } from "react"

const storageKey = "helios.drafts"
/** The draft of a chat that does not exist yet. */
export const newChatDraft = "new"
const drafts = new Map<string, string>()
const listeners = new Set<() => void>()
let loaded = false
let saveTimer: ReturnType<typeof setTimeout> | undefined

function notify() {
  for (const listener of listeners) listener()
}

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = undefined
    const entries = Array.from(drafts.entries()).filter(([, text]) => text.length > 0)
    if (entries.length === 0) {
      void AsyncStorage.removeItem(storageKey).catch(() => {})
    } else {
      void AsyncStorage.setItem(storageKey, JSON.stringify(entries)).catch(() => {})
    }
  }, 250)
}

function hydrate() {
  if (loaded) return
  loaded = true
  void AsyncStorage.getItem(storageKey).then(raw => {
    if (!raw) return
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return
    let changed = false
    for (const entry of parsed) {
      if (Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1] === "string" && !drafts.has(entry[0])) {
        drafts.set(entry[0], entry[1])
        changed = true
      }
    }
    if (changed) notify()
  }, () => {})
}

function subscribe(listener: () => void) {
  hydrate()
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function getDraft(chatId: string): string {
  return drafts.get(chatId) ?? ""
}

function setDraft(chatId: string, text: string) {
  const prev = drafts.get(chatId) ?? ""
  if (prev === text) return
  if (text.length === 0) drafts.delete(chatId)
  else drafts.set(chatId, text)
  notify()
  scheduleSave()
}

/** Puts text ahead of whatever is already typed. */
export function addToDraft(chatId: string, text: string) {
  const existing = getDraft(chatId).trim()
  setDraft(chatId, existing ? `${text}\n\n${existing}` : text)
}

export function clearAllDrafts() {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = undefined
  }
  const hadDrafts = drafts.size > 0
  drafts.clear()
  void AsyncStorage.removeItem(storageKey).catch(() => {})
  if (hadDrafts) notify()
}

export function useDraft(chatId: string): [string, (text: string) => void] {
  const value = useSyncExternalStore(subscribe, () => getDraft(chatId), () => "")
  return [value, (text: string) => setDraft(chatId, text)]
}
