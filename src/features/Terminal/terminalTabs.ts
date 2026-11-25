import { useCallback, useLayoutEffect, useState } from "react"
import type { FileRoot } from "@/features/Sessions"
import type { WorkspaceAccess } from "@/shared/hosts"

export type ShellTab = { id: string; root: FileRoot; computer: string; cwd?: string; owner?: number; attached?: boolean; unavailable?: true }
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
export function useTerminalTabs(chat: string | undefined, onError: (error: string) => void) {
  const [chats, setChats] = useState<Record<string, TerminalTabs>>(() => {
    try { return JSON.parse(localStorage.getItem(storageKey) ?? "{}") ?? {} }
    catch { return {} }
  })
  useLayoutEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(chats)) }
    catch { onError("Could not save the terminal tabs on this computer.") }
  }, [chats, onError])
  const edit = useCallback((change: (current: TerminalTabs) => TerminalTabs) => {
    if (chat) setChats(previous => ({ ...previous, [chat]: change(previous[chat] ?? {}) }))
  }, [chat])
  function reveal(chatId: string, sessionId: string) {
    setChats(previous => previous[chatId]?.shells?.some(shell => shell.id === sessionId) ? {
      ...previous, [chatId]: { ...previous[chatId], visible: true, active: sessionId },
    } : previous)
  }
  function forget(id: string) {
    setChats(previous => {
      const next = { ...previous }
      delete next[id]
      return next
    })
  }
  return { chats, edit, forget, reveal }
}
