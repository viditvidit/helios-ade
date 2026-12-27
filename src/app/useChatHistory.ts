import { startTransition, useCallback, useLayoutEffect, useRef } from "react"
import type { Dispatch, SetStateAction } from "react"
import type { DesktopState, Session } from "@/features/Sessions"
import type { WorkspaceRunner } from "@/shared/runner"

type Page = { turns: Session["turns"]; before: string | null }
type Waiter = { id: string; resolve: (chat: Session) => void; reject: (error: Error) => void }

function findChat(state: DesktopState, id: string) {
  for (const project of state.projects) {
    const chat = project.sessions.find(chat => chat.id === id)
    if (chat) return chat
  }
}

function openingPageSize(chat: Session) {
  if (chat.importInfo) return undefined // Linked chats need all managed turns before source replay.
  const ancestry = chat.summary?.ancestry
  let limit = 6
  // Include the original prompt when the page would start midway through a response.
  while (limit < 200 && ancestry?.at(-limit)?.continuationOf) limit++
  return limit
}

function updateChat(state: DesktopState, id: string, update: (chat: Session) => Session) {
  const projects = state.projects.map(project => {
    const index = project.sessions.findIndex(chat => chat.id === id)
    if (index < 0) return project
    const sessions = project.sessions.slice()
    sessions[index] = update(sessions[index])
    return { ...project, sessions }
  })
  return { ...state, projects }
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
    const insert = () => setState(previous => updateChat(previous, id, chat => {
      if (chat.history !== expected.history || chat.historyBefore !== expected.before) return { ...chat, historyPageToken: token, historyError: undefined }
      const ids = new Set(page.turns.map(turn => turn.id))
      const overlap = chat.turns.findIndex(turn => ids.has(turn.id))
      if (overlap > 0 && chat.turns.slice(0, overlap).some(turn => !ids.has(turn.id))) {
        return { ...chat, historyPageToken: token, historyError: "The loaded turns overlap out of order. Reload the conversation before continuing." }
      }
      // Keep a newer live or settled turn if it arrived while an older page was in flight.
      const existing = new Map(expected.before ? chat.turns.map(turn => [turn.id, turn]) : [])
      return { ...chat, turns: [...page.turns.map(turn => existing.get(turn.id) ?? turn), ...chat.turns.filter(turn => !ids.has(turn.id))],
        history: page.before === null ? "complete" as const : "partial" as const,
        historyBefore: page.before ?? undefined, historyPageToken: token, historyError: undefined }
    }))
    // An older page can yield to input. The waiter resolves only after React
    // commits its token, even if concurrent updates interrupt this render.
    if (expected.before) startTransition(insert)
    else insert()
  }), [setState])

  const page = useCallback((id: string, older: boolean): Promise<Session> => {
    const pending = inflight.current.get(id)
    if (pending) return pending
    const chat = findChat(current.current, id)
    if (!chat) return Promise.reject(new Error("Chat not found."))
    if (chat.history !== "none" && (!older || chat.history !== "partial")) return Promise.resolve(chat)
    if (!runner?.readThreadPage) return Promise.reject(new Error("Connect to the hub to load this conversation."))
    if (older && !chat.historyBefore) return Promise.reject(new Error("The transcript page cursor is missing."))
    const read = older ? runner.readThreadPage(id, chat.historyBefore) : runner.readThreadPage(id, undefined, undefined, openingPageSize(chat))
    const request = read
      .then(async result => {
        // React can yield during rendering, but the DOM insertion and layout
        // of a whole page still block input. Prepend from the newest end so
        // every committed batch is a valid suffix with its own cursor.
        let current = chat
        let end = result.turns.length
        const batch = 4
        while (older && end > batch) {
          const turns = result.turns.slice(end - batch, end)
          const before = turns[0].id
          current = await applyPage(id, { turns, before }, { history: current.history, before: current.historyBefore })
          if (current.historyBefore !== before) return current
          end -= batch
        }
        return applyPage(id, { turns: result.turns.slice(0, end), before: result.before }, { history: current.history, before: current.historyBefore })
      })
      .catch(error => {
        if (mounted.current) setState(state => updateChat(state, id, chat => ({ ...chat, historyError: String(error) })))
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
      while (chat.history === "none" || chat.history === "partial") {
        if (chat.history === "none" || !chat.historyBefore || !runner?.readThreadPage) {
          chat = chat.history === "none" ? await ensureHistory(id) : await loadOlder(id)
          continue
        }
        // Read every older page first and commit them together, so the transcript renders and summarizes once.
        const start = { history: chat.history, before: chat.historyBefore }
        const pages: Session["turns"][] = []
        try {
          for (let before: string | null = chat.historyBefore; before;) {
            const older = await runner.readThreadPage(id, before)
            pages.push(older.turns)
            before = older.before
          }
        } catch (error) {
          if (mounted.current) setState(state => updateChat(state, id, chat => ({ ...chat, historyError: String(error) })))
          throw error
        }
        chat = await applyPage(id, { turns: pages.reverse().flat(), before: null }, start)
      }
      return chat
    })()
    completing.current.set(id, request)
    void request.finally(() => { if (completing.current.get(id) === request) completing.current.delete(id) }).catch(() => {})
    return request
  }, [ensureHistory, loadOlder, applyPage, runner, setState])
  return { ensureHistory, loadOlder, loadComplete, getChat, isLoading }
}
