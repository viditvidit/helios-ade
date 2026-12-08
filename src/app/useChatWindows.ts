import { invoke, isTauri } from "@tauri-apps/api/core"
import { emitTo, listen } from "@tauri-apps/api/event"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react"
import type { Dispatch, RefObject, SetStateAction } from "react"
import {
  closeSession, deleteSession, desktopForStorage, desktopStartedAt, editProject, projectKey, uid,
  type DesktopState, type Project, type Session,
} from "@/features/Sessions"

/**
 * A chat moved to its own window. The main window stays the only writer of the hub workspace,
 * so a chat window sends its chat (and side chats) there and waits until the hub has saved them.
 */
export type ChatWindowRequest = { action?: "search" | "browse" | "new" | "temporary"; select?: string; settings?: string }
type Sync = { requestId: string; chatId: string; sessions: Session[] }
type Synced = { requestId: string; error?: string }
type Closed = { chatId: string; select: boolean }
type Persistence = { save: (state: DesktopState) => Promise<void> }

const label = isTauri() ? getCurrentWindow().label : "main"
/** The chat this window holds, when it is a chat window. */
export const ownChatWindow = label.startsWith("chat-") ? label.slice("chat-".length) : undefined

/** The chat and its side chats, without the transcript the hub already holds. */
function chatFamily(project: Project, chatId: string) {
  return project.sessions.filter(chat => chat.id === chatId || chat.parentThreadId === chatId)
}
function withoutHistory({ turns: _turns, history: _history, historyBefore: _before, historyPageToken: _token, historyError: _error, summary: _summary, ...chat }: Session) {
  return chat
}
const chatProject = (state: DesktopState, chatId: string) => state.projects.find(project => project.sessions.some(chat => chat.id === chatId))

/** The state a new chat window starts from: its project with only the moved chat and its side chats. */
export async function chatWindowHandoff() {
  const handoff = await invoke<{ startedAt: number; state: string }>("chat_window_handoff")
  return { startedAt: handoff.startedAt, state: JSON.parse(handoff.state) as DesktopState }
}

const waiting = new Map<string, (result: Synced) => void>()
let syncedListener: Promise<unknown> | undefined
let forwarded = ""
let forwarding: Promise<void> = Promise.resolve()

/** Sends this chat window's chat to the main window and resolves once the hub has saved it. */
function forward(state: DesktopState): Promise<void> {
  const chatId = ownChatWindow
  const project = chatId ? chatProject(state, chatId) : undefined
  if (!chatId || !project) return Promise.resolve()
  const sessions = chatFamily(project, chatId).map(withoutHistory)
  const body = JSON.stringify(sessions)
  forwarding = forwarding.catch(() => {}).then(async () => {
    if (body === forwarded) return
    syncedListener ??= listen<Synced>("chat-window-synced", ({ payload }) => waiting.get(payload.requestId)?.(payload))
    await syncedListener
    const requestId = uid()
    const result = await new Promise<Synced>((resolve, reject) => {
      const timer = window.setTimeout(() => { waiting.delete(requestId); reject(new Error("The main Helios window did not save this chat. Check that it is open.")) }, 30_000)
      waiting.set(requestId, result => { window.clearTimeout(timer); waiting.delete(requestId); resolve(result) })
      emitTo("main", "chat-window-sync", { requestId, chatId, sessions: sessions as Session[] } satisfies Sync).catch(error => {
        window.clearTimeout(timer); waiting.delete(requestId); reject(error)
      })
    })
    if (result.error) throw new Error(result.error)
    forwarded = body
  })
  return forwarding
}

/** A chat window saves through the main window; temporary chats expire there too. */
export const chatWindowPersistence = { save: forward, expireChat: async () => false }

export function useChatWindows({ desktopRef, setDesktop, persistence, request, onError }: {
  desktopRef: RefObject<DesktopState>
  setDesktop: Dispatch<SetStateAction<DesktopState>>
  persistence?: Persistence
  request: (request: ChatWindowRequest) => void
  onError: (error: string) => void
}) {
  const [moved, setMovedState] = useState<ReadonlySet<string>>(() => new Set())
  // Read synchronously, so a chat returned and selected in the same event opens here rather than refocusing its closing window.
  const movedRef = useRef<ReadonlySet<string>>(moved)
  const setMoved = useCallback((change: (current: ReadonlySet<string>) => ReadonlySet<string>) => {
    movedRef.current = change(movedRef.current)
    setMovedState(movedRef.current)
  }, [])
  const families = useRef(new Map<string, Set<string>>())
  const opening = useRef(new Set<string>())
  const onRequest = useEffectEvent(request)
  const reportError = useEffectEvent(onError)

  useEffect(() => {
    if (!ownChatWindow) return
    let stopped = false
    let unlisten: (() => void) | undefined
    void getCurrentWindow().onCloseRequested(async event => {
      event.preventDefault()
      try {
        await moveChatBack(desktopRef.current, false)
      } catch (error) {
        reportError(`Couldn’t close this chat window. ${error instanceof Error ? error.message : String(error)}`)
      }
    }).then(stop => { if (stopped) stop(); else unlisten = stop }, console.error)
    return () => { stopped = true; unlisten?.() }
  }, [desktopRef])

  const applySync = useEffectEvent(async ({ requestId, chatId, sessions }: Sync) => {
    const previous = families.current.get(chatId)
    const incoming = new Map(sessions.map(chat => [chat.id, chat]))
    const update = (state: DesktopState) => {
      const owner = chatProject(state, chatId)
      if (!owner) return state
      return editProject(state, projectKey(owner), project => {
        // Side chats deleted in the chat window leave the workspace too.
        const removed = [...previous ?? []].filter(id => id !== chatId && !incoming.has(id) && project.sessions.some(chat => chat.id === id))
        const kept = removed.reduce(deleteSession, project)
        const added = sessions.filter(chat => !kept.sessions.some(item => item.id === chat.id))
          .map(chat => ({ ...chat, turns: [], files: chat.files ?? [], history: "none" as const }))
        return { ...kept, sessions: [...added, ...kept.sessions.map(chat => {
          const update = incoming.get(chat.id)
          return update ? { ...chat, ...update } : chat
        })] }
      })
    }
    let error: string | undefined
    try {
      const next = update(desktopRef.current)
      desktopRef.current = next
      setDesktop(update)
      await persistence?.save(next)
      families.current.set(chatId, new Set(incoming.keys()))
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause)
    }
    await emitTo(`chat-${chatId}`, "chat-window-synced", { requestId, error } satisfies Synced).catch(console.error)
  })

  useEffect(() => {
    if (!isTauri() || ownChatWindow) return
    let stopped = false
    const stops: (() => void)[] = []
    const keep = (stop: () => void) => { if (stopped) stop(); else stops.push(stop) }
    void invoke<string[]>("chat_windows").then(ids => { if (!stopped) setMoved(current => new Set([...current, ...ids])) }).catch(console.error)
    void listen<Sync>("chat-window-sync", ({ payload }) => { void applySync(payload) }).then(keep)
    void listen<ChatWindowRequest>("chat-window-request", ({ payload }) => onRequest(payload)).then(keep)
    void listen<Closed>("chat-window-closed", ({ payload: { chatId, select } }) => {
      families.current.delete(chatId)
      setMoved(current => {
        if (!current.has(chatId)) return current
        const next = new Set(current)
        next.delete(chatId)
        return next
      })
      if (select) onRequest({ select: chatId })
    }).then(keep)
    return () => { stopped = true; stops.forEach(stop => stop()) }
  }, [setMoved])

  /** Opens the chat in its own window, or focuses the one it already has. */
  const move = useCallback(async (chatId: string) => {
    if (movedRef.current.has(chatId) && await invoke<boolean>("focus_chat_window", { chatId })) return
    if (opening.current.has(chatId)) return
    opening.current.add(chatId)
    try {
      await persistence?.save(desktopRef.current)
      const state = desktopRef.current
      const project = chatProject(state, chatId)
      const chat = project?.sessions.find(item => item.id === chatId)
      if (!project || !chat) return
      const handoff = desktopForStorage({ projects: [{ ...project, sessions: chatFamily(project, chatId), tabs: [chatId], active: chatId }], projectId: projectKey(project) }, true)
      await invoke("open_chat_window", { chatId, title: chat.title, startedAt: desktopStartedAt, state: JSON.stringify(handoff) })
      families.current.set(chatId, new Set(chatFamily(project, chatId).map(item => item.id)))
      setMoved(current => new Set(current).add(chatId))
      setDesktop(current => editProject(current, projectKey(project), owner => closeSession(owner, chatId)))
    } finally {
      opening.current.delete(chatId)
    }
  }, [desktopRef, persistence, setDesktop, setMoved])

  const isMoved = useCallback((chatId: string) => movedRef.current.has(chatId), [])

  /** Brings forward the window that owns a moved chat. */
  const focus = useCallback((chatId: string) => {
    void invoke("focus_chat_window", { chatId }).catch(console.error)
  }, [])

  return { moved, isMoved, move, focus }
}

let returning: Promise<void> | undefined

/** Returns the chat after saving its latest draft and settings. */
export function moveChatBack(state: DesktopState, select = true) {
  return returning ??= forward(state)
    .then(() => invoke<void>("return_chat_window", { select }))
    .finally(() => { returning = undefined })
}

/** Asks the main window to open a chat or Settings; a chat window shows only its own chat. */
export function showInMainWindow(request?: ChatWindowRequest) {
  void invoke("show_main_window", { request }).catch(console.error)
}
