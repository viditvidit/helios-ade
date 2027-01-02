import { invoke, isTauri } from "@tauri-apps/api/core"
import { emitTo, listen } from "@tauri-apps/api/event"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react"
import type { Dispatch, RefObject, SetStateAction } from "react"
import {
  closeSession, desktopForStorage, desktopStartedAt, editProject, loadDesktop, projectKey, uid,
  type DesktopState, type Project,
} from "@/features/Sessions"

export type ChatWindowRequest = { select: string; requestId?: string }
type Drafts = NonNullable<DesktopState["newDrafts"]>
type Owners = Record<string, string>
type WindowOwnership = { revision: number; owners: Owners; noticeOwners: Owners }
type Sync = { requestId: string; windowLabel: string; before: Project[]; after: Project[]; drafts?: Drafts }
type Synced = { requestId: string; error?: string }
const windowStateKey = "helios.window-workspace.v1"
let windowStartedAt = desktopStartedAt
type Persistence = { save: (state: DesktopState) => Promise<void> }

const label = isTauri() ? getCurrentWindow().label : "main"
/** This window's unique ID when it is a secondary workspace window. */
export const ownChatWindow = label.startsWith("chat-") ? label.slice("chat-".length) : undefined

function sameMap(a: Owners, b: Owners) {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every(key => a[key] === b[key])
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>) {
  if (a.size !== b.size) return false
  for (const item of a) if (!b.has(item)) return false
  return true
}

function sharedProjects(state: DesktopState) {
  return desktopForStorage(state, true).projects.map(project => ({ ...project, tabs: [], active: undefined }))
}

function mergeChanges<T extends object>(current: T, before: Partial<T>, after: Partial<T>): T {
  const merged = { ...current }
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof T>) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) Object.assign(merged, { [key]: after[key] })
  }
  return merged
}

function mergeList<T>(current: T[], before: T[], after: T[], key: (item: T) => string, merge: (current: T, before: T, after: T) => T) {
  const previous = new Map(before.map(item => [key(item), item]))
  const next = new Map(after.map(item => [key(item), item]))
  const existing = new Set(current.map(key))
  return [...current.flatMap(item => {
    const id = key(item), old = previous.get(id), changed = next.get(id)
    return old ? changed ? [merge(item, old, changed)] : [] : [item]
  }), ...after.filter(item => !previous.has(key(item)) && !existing.has(key(item)))]
}

function mergeProjects(current: Project[], before: Project[], after: Project[]) {
  return mergeList(current, before, after, projectKey, (project, old, next) => {
    const { sessions: _old, tabs: _oldTabs, active: _oldActive, ...oldProject } = old
    const { sessions: _next, tabs: _nextTabs, active: _nextActive, ...nextProject } = next
    const sessions = mergeList(project.sessions, old.sessions, next.sessions, session => session.id, mergeChanges)
    return { ...mergeChanges(project, oldProject, nextProject), sessions }
  })
}

/** New-chat drafts with something typed or attached; they live only in renderer state until sent. */
function unsentDrafts(state: DesktopState): Drafts | undefined {
  const entries = Object.entries(state.newDrafts ?? {}).filter(([, draft]) => draft.draft?.trim() || draft.draftAttachments?.length)
  return entries.length ? Object.fromEntries(entries) : undefined
}

const chatProject = (state: DesktopState, chatId: string) => state.projects.find(project => project.sessions.some(chat => chat.id === chatId))

/** Restores this window’s layout around the shared workspace. */
export async function chatWindowHandoff() {
  const handoff = await invoke<{ startedAt: number; state: string }>("chat_window_handoff")
  const state = JSON.parse(sessionStorage.getItem(windowStateKey) ?? handoff.state) as DesktopState
  windowStartedAt = handoff.startedAt
  return { startedAt: windowStartedAt, state }
}

const waiting = new Map<string, (result: Synced) => void>()
let syncedListener: Promise<unknown> | undefined
let baseline: Project[] | undefined
let forwarding: Promise<void> = Promise.resolve()

/** Sends workspace edits to the main window and waits for the hub save. */
function forward(state: DesktopState, drafts?: Drafts): Promise<void> {
  const after = sharedProjects(state)
  forwarding = forwarding.catch(() => {}).then(async () => {
    const before = baseline ?? after
    if (!drafts && JSON.stringify(before) === JSON.stringify(after)) return
    syncedListener ??= getCurrentWindow().listen<Synced>("chat-window-synced", ({ payload }) => waiting.get(payload.requestId)?.(payload))
    await syncedListener
    const requestId = uid()
    const result = await new Promise<Synced>((resolve, reject) => {
      const timer = window.setTimeout(() => { waiting.delete(requestId); reject(new Error("The main Helios window did not save this chat. Check that it is open.")) }, 30_000)
      waiting.set(requestId, result => { window.clearTimeout(timer); waiting.delete(requestId); resolve(result) })
      emitTo("main", "chat-window-sync", { requestId, windowLabel: label, before, after, drafts } satisfies Sync).catch(error => {
        window.clearTimeout(timer); waiting.delete(requestId); reject(error)
      })
    })
    if (result.error) throw new Error(result.error)
    baseline = after
  })
  return forwarding
}

/** A chat window saves through the main window; temporary chats expire there too. */
export function saveChatWindowLayout(state: DesktopState, browserRemember: boolean) {
  sessionStorage.setItem(windowStateKey, JSON.stringify(desktopForStorage(state, true, browserRemember)))
}

export const chatWindowPersistence = { save: (state: DesktopState) => forward(state), expireChat: async () => false }

export function useChatWindows({ desktopRef, setDesktop, persistence, request, onError }: {
  desktopRef: RefObject<DesktopState>
  setDesktop: Dispatch<SetStateAction<DesktopState>>
  persistence?: Persistence
  request: (request: ChatWindowRequest) => void
  onError: (error: string) => void
}) {
  useEffect(() => {
    if (!ownChatWindow) return
    baseline = sharedProjects(desktopRef.current)
    let previous = sharedProjects(loadDesktop())
    function refresh(event: StorageEvent) {
      if (event.key !== "helios.workspace.v1") return
      const incoming = sharedProjects(loadDesktop())
      const before = previous
      previous = incoming
      if (baseline) baseline = mergeProjects(baseline, before, incoming)
      setDesktop(state => ({ ...state, projects: mergeProjects(state.projects, before, incoming) }))
    }
    window.addEventListener("storage", refresh)
    return () => window.removeEventListener("storage", refresh)
  }, [desktopRef, setDesktop])

  const [moved, setMovedState] = useState<ReadonlySet<string>>(() => new Set())
  const [noticeOwners, setNoticeOwnersState] = useState<Owners>(() => ({}))
  // Read synchronously, so a chat returned and selected in the same event opens here rather than refocusing its closing window.
  const movedRef = useRef<ReadonlySet<string>>(moved)
  const latestRevision = useRef(-1)
  const setMoved = useCallback((change: (current: ReadonlySet<string>) => ReadonlySet<string>) => {
    const next = change(movedRef.current)
    if (sameSet(movedRef.current, next)) return
    movedRef.current = next
    setMovedState(next)
  }, [])
  const setNoticeOwners = useCallback((change: (current: Owners) => Owners) => {
    setNoticeOwnersState(current => {
      const next = change(current)
      return sameMap(current, next) ? current : next
    })
  }, [])
  const applyOwnership = useCallback(({ revision, owners, noticeOwners }: WindowOwnership) => {
    if (revision < latestRevision.current) return
    latestRevision.current = revision
    const nextMoved = new Set<string>()
    for (const [chatId, owner] of Object.entries(owners)) {
      if (owner !== label) nextMoved.add(chatId)
    }
    setMoved(() => nextMoved)
    setNoticeOwners(() => noticeOwners)
  }, [setMoved, setNoticeOwners])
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
        await closeWorkspaceWindow(desktopRef.current)
      } catch (error) {
        reportError(`Couldn’t close this chat window. ${error instanceof Error ? error.message : String(error)}`)
      }
    }).then(stop => { if (stopped) stop(); else unlisten = stop }, console.error)
    return () => { stopped = true; unlisten?.() }
  }, [desktopRef])

  const applySync = useEffectEvent(async ({ requestId, windowLabel, before, after, drafts }: Sync) => {
    // A closing window hands over its unsent new-chat drafts; a draft already typed in this window wins.
    const update = (state: DesktopState) => ({ ...state, projects: mergeProjects(state.projects, before, after),
      ...drafts && { newDrafts: { ...state.newDrafts, ...drafts, ...unsentDrafts(state) } } })
    let error: string | undefined
    try {
      const next = update(desktopRef.current)
      desktopRef.current = next
      setDesktop(update)
      await persistence?.save(next)
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause)
    }
    await emitTo(windowLabel, "chat-window-synced", { requestId, error } satisfies Synced).catch(console.error)
  })

  useEffect(() => {
    if (!isTauri()) return
    let stopped = false
    const stops: (() => void)[] = []
    const keep = (stop: () => void) => { if (stopped) stop(); else stops.push(stop) }
    const currentWindow = getCurrentWindow()
    // Register the change listener before fetching the initial snapshot so updates in between are not missed.
    void listen<WindowOwnership>("chat-windows-changed", ({ payload }) => applyOwnership(payload)).then(stop => {
      keep(stop)
      if (!stopped) void invoke<WindowOwnership>("chat_windows").then(ownership => { if (!stopped) applyOwnership(ownership) }).catch(console.error)
    })
    if (!ownChatWindow) {
      void currentWindow.listen<Sync>("chat-window-sync", ({ payload }) => { void applySync(payload) }).then(keep)
    }
    void currentWindow.listen<ChatWindowRequest>("chat-window-request", ({ payload }) => onRequest(payload)).then(keep)
    return () => { stopped = true; stops.forEach(stop => stop()) }
  }, [applyOwnership])

  /** Opens the chat in its own window, or focuses the one it already has. */
  const move = useCallback(async (chatId?: string) => {
    if (!chatId) {
      const { projectId, projects } = desktopRef.current
      const selected = projects.filter(project => projectKey(project) === projectId)
      const state = JSON.stringify({ projects: selected.map(project => ({ ...project, sessions: [], tabs: [], active: undefined })), projectId, draftProjectId: projectId } satisfies DesktopState)
      await invoke("open_chat_window", { windowId: uid(), title: "Helios", startedAt: windowStartedAt, state })
      return
    }
    if (await invoke<boolean>("focus_chat_window", { chatId })) return
    if (opening.current.has(chatId)) return
    opening.current.add(chatId)
    try {
      await persistence?.save(desktopRef.current)
      const state = desktopRef.current
      const project = chatProject(state, chatId)
      const chat = project?.sessions.find(item => item.id === chatId)
      if (!project || !chat) return
      const handoff = desktopForStorage({ projects: [{ ...project, sessions: project.sessions, tabs: [chatId], active: chatId }], projectId: projectKey(project) }, true)
      const windowId = uid()
      await invoke("open_chat_window", { windowId, chatId, title: "Helios", startedAt: windowStartedAt, state: JSON.stringify(handoff) })
      setMoved(current => new Set(current).add(chatId))
      setNoticeOwners(current => ({ ...current, [chatId]: `chat-${windowId}` }))
      setDesktop(current => editProject(current, projectKey(project), owner => closeSession(owner, chatId)))
    } finally {
      opening.current.delete(chatId)
    }
  }, [desktopRef, persistence, setDesktop, setMoved, setNoticeOwners])

  const isMoved = useCallback((chatId: string) => movedRef.current.has(chatId), [])
  const owns = useCallback((chatId: string) => {
    const owner = noticeOwners[chatId]
    return owner ? owner === label : !ownChatWindow
  }, [noticeOwners])

  /** Brings forward the window that owns a moved chat. */
  const focus = useCallback((chatId: string) => {
    void invoke("focus_chat_window", { chatId }).catch(console.error)
  }, [])

  const claim = useCallback(async (chatId: string, claim = true, request?: ChatWindowRequest) => {
    if (!isTauri()) return false
    try {
      const ownedElsewhere = await invoke<boolean>("focus_chat_window", { chatId, claim, request })
      if (!ownedElsewhere && claim) {
        setMoved(current => {
          if (!current.has(chatId)) return current
          const next = new Set(current)
          next.delete(chatId)
          return next
        })
        setNoticeOwners(current => current[chatId] === label ? current : { ...current, [chatId]: label })
      }
      return ownedElsewhere
    } catch (error) {
      onError(String(error))
      return true
    }
  }, [onError, setMoved, setNoticeOwners])

  const sync = useCallback(async (chatIds: readonly string[]): Promise<string[] | undefined> => {
    if (!isTauri()) return []
    try {
      return await invoke<string[]>("sync_window_chats", { chatIds })
    } catch (error) {
      onError(String(error))
      return undefined
    }
  }, [onError])

  return { moved, isMoved, owns, move, focus, claim, sync }
}

let returning: Promise<void> | undefined

/** Returns the chat after saving its latest draft and settings, and hands unsent new-chat drafts to the main window. */
function closeWorkspaceWindow(state: DesktopState) {
  return returning ??= forward(state, unsentDrafts(state))
    .then(() => invoke<void>("return_chat_window"))
    .finally(() => { returning = undefined })
}
