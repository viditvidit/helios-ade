import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { saveShared, watchShared } from "@/shared/sharedStorage"
import type { FileRoot } from "@/features/Sessions"
import type { WorkspaceAccess } from "@/shared/hosts"

/** `command` holds a Run script until a live terminal attachment dispatches it. */
export type ShellTab = { id: string; root: FileRoot; computer: string; cwd?: string; owner?: number; attached?: boolean; unavailable?: true; command?: string }
export type TerminalTabs = { visible?: boolean; shells?: ShellTab[]; active?: string }
export type SavedTerminalTab = { sessionId: string; computerId: string; directory: string; project: string; chat: string; open: () => void }

export async function closeShell(tab: ShellTab, access?: WorkspaceAccess) {
  if (!tab.owner) return
  if (!access) throw new Error(`Reconnect ${tab.computer} to close this terminal.`)
  await access.invoke("terminal_control", {
    sessionId: tab.id, pinned: true, owner: tab.owner, action: { kind: "close" },
  })
}

const storageKey = "helios.terminal-tabs.v1"
function readTabs(): Record<string, TerminalTabs> {
  try { return JSON.parse(localStorage.getItem(storageKey) ?? "{}") ?? {} }
  catch { return {} }
}
export function useTerminalTabs(chat: string | undefined, onError: (error: string) => void) {
  const [chats, setChats] = useState(readTabs)
  // A chat window keeps its chat's tabs in the same storage, so each window saves only the chats it changed.
  const saved = useRef<Record<string, TerminalTabs>>(undefined)
  useLayoutEffect(() => {
    if (saved.current === chats) return
    try {
      saved.current = saveShared(storageKey, saved.current, chats, readTabs)
      if (saved.current !== chats) setChats(saved.current)
    }
    catch { onError("Could not save the terminal tabs on this computer.") }
  }, [chats, onError])
  useEffect(() => watchShared(storageKey, () => {
    saved.current = readTabs()
    setChats(saved.current)
  }), [])
  const edit = useCallback((change: (current: TerminalTabs) => TerminalTabs) => {
    if (chat) setChats(previous => ({ ...previous, [chat]: change(previous[chat] ?? {}) }))
  }, [chat])
  function reveal(chatId: string, sessionId: string) {
    setChats(previous => previous[chatId]?.shells?.some(shell => shell.id === sessionId) ? {
      ...previous, [chatId]: { ...previous[chatId], visible: true, active: sessionId },
    } : previous)
  }
  function remove(chatId: string, sessionId: string) {
    setChats(previous => {
      const current = previous[chatId]
      const shells = current?.shells ?? []
      if (!shells.some(shell => shell.id === sessionId)) return previous
      const remaining = shells.filter(shell => shell.id !== sessionId)
      const active = current?.active === sessionId ? remaining[0]?.id : current?.active
      return { ...previous, [chatId]: { ...current, shells: remaining, active, visible: remaining.length ? current?.visible : false } }
    })
  }
  function forget(id: string) {
    setChats(previous => {
      const next = { ...previous }
      delete next[id]
      return next
    })
  }
  return { chats, edit, forget, reveal, remove }
}
