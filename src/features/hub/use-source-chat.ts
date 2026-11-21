import { useCallback, useEffect, useState } from "react"
import type { Session, Turn } from "../sessions/workspace-state"

export function useSourceChat(session: Session | undefined, read: import("@/shared/imports").ReadSourceChat | undefined, enabled: boolean) {
  const [result, setResult] = useState<{ id: string; turns: Turn[]; loading: boolean; error: string; gaps: string[]; readImage?: (path: string) => Promise<string> }>()
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => setAttempt(value => value + 1), [])
  const id = enabled && session?.importInfo ? session.id : undefined
  const updatedAt = session?.updatedAt
  useEffect(() => {
    if (!id) return
    const chatId = id
    let version = 0
    let controller: AbortController | undefined
    async function refresh() {
      const request = ++version
      controller?.abort()
      controller = new AbortController()
      setResult(previous => ({ id: chatId, turns: previous?.id === chatId ? previous.turns : [], loading: true, error: "", readImage: previous?.id === chatId ? previous.readImage : undefined, gaps: previous?.id === chatId ? previous.gaps : [] }))
      try {
        if (!read) throw new Error("Connect to the hub to read this Codex chat.")
        const { turns, gaps, readImage } = await read(chatId, controller.signal)
        if (request === version) setResult(previous => ({ id: chatId,
          turns: previous?.id === chatId && JSON.stringify(previous.turns) === JSON.stringify(turns) ? previous.turns : turns,
          loading: false, error: "", gaps, readImage }))
      } catch (error) {
        if (request === version) setResult(previous => ({ id: chatId, turns: previous?.id === chatId ? previous.turns : [],
          gaps: previous?.id === chatId ? previous.gaps : [], readImage: previous?.id === chatId ? previous.readImage : undefined, loading: false, error: error instanceof Error ? error.message : String(error) }))
      }
    }
    void refresh()
    const focused = (event: FocusEvent) => { if (event.target === window) void refresh() }
    window.addEventListener("focus", focused)
    return () => { version++; controller?.abort(); window.removeEventListener("focus", focused) }
  }, [id, updatedAt, read, attempt])
  const current = result?.id === id ? result : undefined
  return {
    // Source messages are view data, never part of a saved Helios workspace.
    session: session?.importInfo ? { ...session, turns: current?.turns ?? [] } : session,
    gaps: current?.gaps ?? [], readImage: current?.readImage,
    loading: Boolean(id && (!current || current.loading)), error: current?.error ?? "", retry,
  }
}
