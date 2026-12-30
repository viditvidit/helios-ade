import { useSyncExternalStore } from "react"
import { codex, computers, folderFor, projects, samples, type LoadedChat } from "./samples"
import type { ChatDetail, ChatTurn, Connection, HubActions, Inbox, InboxChat } from "./types"

export type * from "./types"

const details = new Map(samples.map(detail => [detail.chat.id, detail]))
const listeners = new Set<() => void>()
let inbox: Inbox = { loaded: true, computers, projects, chats: samples.map(detail => detail.chat) }
let sequence = 0
let connection: Connection = { state: "live", hubName: "MacBook Pro" }
const settled = { hasEarlier: false, loadingEarlier: false, queued: [], outbox: [] }

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function publish(id: string, detail?: LoadedChat) {
  const previous = details.get(id)
  if (detail) details.set(id, detail)
  else details.delete(id)
  if (previous?.chat !== detail?.chat) {
    inbox = { loaded: true, computers, projects, chats: Array.from(details.values(), item => item.chat) }
  }
  for (const listener of listeners) listener()
}

export function useInbox(): Inbox {
  const snapshot = () => inbox
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}

export function useConnection(): Connection {
  const snapshot = () => connection
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}

export function useChat(id: string): ChatDetail | undefined {
  const snapshot = () => details.get(id)
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}

function interrupt(turn: ChatTurn): ChatTurn {
  return { ...turn, state: "interrupted", finishedAt: Date.now() }
}

function stream(chat: InboxChat, history: ChatTurn[], turn: ChatTurn, reply: string) {
  const { id } = chat
  publish(id, {
    ...settled, chat: { ...chat, status: "working", action: undefined, updatedAt: Date.now() },
    turns: [...history, turn],
  })

  let length = 0
  function tick() {
    const detail = details.get(id)
    const current = detail?.turns.at(-1)
    // A stop, deletion or newer prompt invalidates this stream.
    if (!detail || current?.id !== turn.id || current.state !== "running") return

    length += 6
    const done = length >= reply.length
    const now = Date.now()
    const next: ChatTurn = {
      ...turn, parts: [...turn.parts, { type: "text", text: reply.slice(0, length) }],
      state: done ? "completed" : "running", finishedAt: done ? now : undefined,
    }
    publish(id, {
      ...settled, chat: done ? { ...detail.chat, status: "review", updatedAt: now } : detail.chat,
      turns: [...history, next],
    })
    if (!done) setTimeout(tick, 120)
  }
  setTimeout(tick, 400)
}

function startTurn(chat: InboxChat, turns: ChatTurn[], prompt: string) {
  const last = turns.at(-1)
  const { agent, model, providerKind } = last ?? codex
  const turn: ChatTurn = {
    id: `turn-${++sequence}`, prompt, agent, model, providerKind, state: "running", startedAt: Date.now(),
    parts: [{ type: "text", phase: "commentary", text: "I’ll check the project context." }], files: [],
  }
  const history = last?.state === "running" ? [...turns.slice(0, -1), interrupt(last)] : turns
  stream(chat, history, turn, "I’ve added your request to this conversation. This is a **sample reply**. No commands ran and no files changed.")
}

function setConnection(next: Connection) {
  connection = next
  for (const listener of listeners) listener()
}

export const hub: HubActions = {
  async pair() { setConnection({ state: "live", hubName: "MacBook Pro" }) },
  async unpair() { setConnection({ state: "unpaired" }) },
  retryConnection() {},
  async refresh() {},
  loadEarlier() {},
  retryMessage() {},
  withdrawMessage: () => undefined,
  setPinned(id, pinned) {
    const detail = details.get(id)
    if (!detail || detail.chat.pinned === pinned) return
    publish(id, { ...detail, chat: { ...detail.chat, pinned } })
  },
  setCompleted(id, completed) {
    const detail = details.get(id)
    if (!detail) return
    const wasCompleted = detail.chat.status === "completed"
    if (completed === wasCompleted) return
    const last = detail.turns.at(-1)
    if (detail.chat.status === "working") return
    const action = detail.approval ? "Review permission" : last?.state === "interrupted" ? "Review paused turn" : undefined
    publish(id, {
      ...detail,
      chat: {
        ...detail.chat, status: completed ? "completed" : action ? "attention" : "idle",
        action: completed ? undefined : action, updatedAt: Date.now(),
      },
    })
  },
  async deleteChat(id) {
    if (details.has(id)) publish(id)
  },
  markRead(id) {
    const detail = details.get(id)
    if (detail?.chat.status !== "review") return
    publish(id, { ...detail, chat: { ...detail.chat, status: "idle" } })
  },
  send(id, prompt) {
    const detail = details.get(id)
    if (detail && prompt.trim()) startTurn(detail.chat, detail.turns, prompt)
  },
  async stop(id) {
    const detail = details.get(id)
    const last = detail?.turns.at(-1)
    if (!detail || last?.state !== "running") return
    publish(id, {
      ...settled, chat: { ...detail.chat, status: "attention", action: "Review paused turn", updatedAt: Date.now() },
      turns: [...detail.turns.slice(0, -1), interrupt(last)],
    })
  },
  async answer(id, answer) {
    const detail = details.get(id)
    const approval = detail?.approval
    const last = detail?.turns.at(-1)
    if (!detail || !approval || !last || approval.id !== answer.id) return
    if (!approval.options?.some(option => option.id === answer.decision)) return
    const reply = answer.decision === "accept"
      ? "The sample suite finished on **Linux VM**. All 42 checks passed."
      : "I skipped the test suite as requested. No commands ran."
    stream(detail.chat, detail.turns.slice(0, -1), last, reply)
  },
  startChat({ projectId, computerId, prompt }) {
    const id = `chat-${++sequence}`
    const chat: InboxChat = {
      id, projectId, computerId, folder: folderFor(projectId), title: prompt.trim().split("\n")[0],
      status: "working", pinned: false, updatedAt: Date.now(),
    }
    startTurn(chat, [], prompt)
    return id
  },
}
