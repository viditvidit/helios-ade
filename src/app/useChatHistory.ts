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
  const completing = useRef(new Map<string, Promise<Session>>())
  const waiting = useRef(new Map<number, Waiter>())
  const sequence = useRef(0)
  const mounted = useRef(false)
  useLayoutEffect(() => {
    current.current = state
    for (const [token, waiter] of waiting.current) {
      const chat = findChat(state, waiter.id)
      if (!chat || (chat.historyPageToken ?? 0) >= token) {
        waiting.current.delete(token)
        if (chat?.historyError) waiter.reject(new Error(chat.historyError))
        else if (chat) waiter.resolve(chat)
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

  const applyPage = useCallback((id: string, page: Page, expected: { history: Session["history"]; before?: string }) => new Promise<Session>((resolve, reject) => {
    if (!mounted.current) { reject(new Error("The workspace closed while history was loading.")); return }
    const token = ++sequence.current
    waiting.current.set(token, { id, resolve, reject })
    setState(previous => ({ ...previous, projects: previous.projects.map(project => ({
      ...project, sessions: project.sessions.map(chat => {
        if (chat.id !== id) return chat
        if (chat.history !== expected.history || chat.historyBefore !== expected.before) return { ...chat, historyPageToken: token, historyError: undefined }
        const ids = new Set(page.turns.map(turn => turn.id))
        const overlap = chat.turns.findIndex(turn => ids.has(turn.id))
        if (overlap > 0 && chat.turns.slice(0, overlap).some(turn => !ids.has(turn.id))) {
          return { ...chat, historyPageToken: token, historyError: "The loaded turns overlap out of order. Reload the conversation before continuing." }
        }
        return { ...chat, turns: [...page.turns, ...chat.turns.filter(turn => !ids.has(turn.id))],
          history: page.before === null ? "complete" as const : "partial" as const,
          historyBefore: page.before ?? undefined, historyPageToken: token, historyError: undefined }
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
    const request = runner.readThreadPage(id, older ? chat.historyBefore : undefined)
      .then(result => applyPage(id, result, { history: chat.history, before: chat.historyBefore }))
      .catch(error => {
        if (mounted.current) setState(state => ({ ...state, projects: state.projects.map(project => ({ ...project,
          sessions: project.sessions.map(chat => chat.id === id ? { ...chat, historyError: String(error) } : chat) })) }))
        throw error
      })
    inflight.current.set(id, request)
    void request.finally(() => { if (inflight.current.get(id) === request) inflight.current.delete(id) }).catch(() => {})
    return request
  }, [runner, applyPage, setState])

  const ensureHistory = useCallback((id: string) => page(id, false), [page])
  const loadOlder = useCallback((id: string) => page(id, true), [page])
  const getChat = useCallback((id: string) => findChat(current.current, id), [])
  const isLoading = useCallback((id: string) => inflight.current.has(id) || completing.current.has(id) ||
    [...waiting.current.values()].some(waiter => waiter.id === id), [])
  const loadComplete = useCallback((id: string) => {
    const existing = completing.current.get(id)
    if (existing) return existing
    const request = (async () => {
      let chat = await ensureHistory(id)
      while (chat.history === "none" || chat.history === "partial") chat = chat.history === "none" ? await ensureHistory(id) : await loadOlder(id)
      return chat
    })()
    completing.current.set(id, request)
    void request.finally(() => { if (completing.current.get(id) === request) completing.current.delete(id) }).catch(() => {})
    return request
  }, [ensureHistory, loadOlder])
  return { ensureHistory, loadOlder, loadComplete, getChat, isLoading }
}
