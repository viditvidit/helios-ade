import { useSyncExternalStore } from "react"

// Kept outside the sidebar's state so a hover re-renders only the rows whose preview opens or closes.
let current: string | undefined
const listeners = new Set<() => void>()

function show(chatId?: string) {
  if (chatId === current) return
  current = chatId
  for (const notify of listeners) notify()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export const closeChatPreview = () => show()

/** One chat preview shows at a time; a row can only close its own. */
export function setChatPreview(chatId: string, open: boolean) {
  if (open) show(chatId)
  else if (current === chatId) show()
}

export function useChatPreview(chatId: string) {
  return useSyncExternalStore(subscribe, () => current === chatId)
}
