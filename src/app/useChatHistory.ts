import { useCallback, useLayoutEffect, useRef } from "react"
import type { Dispatch, SetStateAction } from "react"
import type { DesktopState, Session } from "@/features/Sessions"
import type { WorkspaceRunner } from "@/shared/runner"

type Page = { turns: Session["turns"]; before: string | null }
type Waiter = { id: string; resolve: (chat: Session) => void; reject: (error: Error) => void }

function findChat(state: DesktopState, id: string) {
  return state.projects.flatMap(project => project.sessions).find(chat => chat.id === id)
}

/** Loads managed history into the owning chat without replacing later renderer updates. */
export function useChatHistory(state: DesktopState, setState: Dispatch<SetStateAction<DesktopState>>, runner?: WorkspaceRunner) {
  const current = useRef(state)
  const inflight = useRef(new Map<string, Promise<Session>>())
  const waiting = useRef(new Map<number, Waiter>())
  const sequence = useRef(0)
  const mounted = useRef(false)
  useLayoutEffect(() => {
    current.current = state
    for (const [token, waiter] of waiting.current) {
      const chat = findChat(state, waiter.id)
      if (!chat || (chat.historyPageToken ?? 0) >= token) {
        waiting.current.delete(token)
        if (chat) waiter.resolve(chat)
        else waiter.reject(new Error("The chat was closed while its history was loading."))
      }
    }
  }, [state])
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      for (const waiter of waiting.current.values()) waiter.reject(new Error("The workspace closed while history was loading."))
      waiting.current.clear()
    }
  }, [])

  const applyPage = useCallback((id: string, page: Page) => new Promise<Session>((resolve, reject) => {
    if (!mounted.current) { reject(new Error("The workspace closed while history was loading.")); return }
    const token = ++sequence.current
    waiting.current.set(token, { id, resolve, reject })
    setState(previous => ({ ...previous, projects: previous.projects.map(project => ({
      ...project, sessions: project.sessions.map(chat => {
        if (chat.id !== id) return chat
        const ids = new Set(page.turns.map(turn => turn.id))
        return { ...chat, turns: [...page.turns, ...chat.turns.filter(turn => !ids.has(turn.id))],
          history: page.before === null ? "complete" as const : "partial" as const,
          historyBefore: page.before ?? undefined, historyPageToken: token }
      }),
    })) }))
  }), [setState])

  const page = useCallback((id: string, older: boolean): Promise<Session> => {
    const pending = inflight.current.get(id)
    if (pending) return pending
    const chat = findChat(current.current, id)
    if (!chat) return Promise.reject(new Error("Chat not found."))
    if (chat.history !== "none" && (!older || chat.history !== "partial")) return Promise.resolve(chat)
    if (!runner?.readThreadPage) return Promise.reject(new Error("Connect to the hub to load this conversation."))
    if (older && !chat.historyBefore) return Promise.reject(new Error("The transcript page cursor is missing."))
    const request = runner.readThreadPage(id, older ? chat.historyBefore : undefined).then(result => applyPage(id, result))
    inflight.current.set(id, request)
    void request.finally(() => { if (inflight.current.get(id) === request) inflight.current.delete(id) }).catch(() => {})
    return request
  }, [runner, applyPage])

  const ensureHistory = useCallback((id: string) => page(id, false), [page])
  const loadOlder = useCallback((id: string) => page(id, true), [page])
  const getChat = useCallback((id: string) => findChat(current.current, id), [])
  const loadComplete = useCallback(async (id: string) => {
    let chat = await ensureHistory(id)
    while (chat.history === "partial") chat = await loadOlder(id)
    return chat
  }, [ensureHistory, loadOlder])
  return { ensureHistory, loadOlder, loadComplete, getChat }
}
