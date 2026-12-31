import type { PhoneInbox, PhoneServerMessage } from "@helios/shared/phone"
import { cache, type OutboxCommand, type OutboxEntry } from "./storage"
import type { Inbox, InboxChat } from "./types"

const cacheKey = "inbox"
const saveDelayMs = 1_000

const same = <T extends object>(a: T | undefined, b: T) => a !== undefined && Object.keys({ ...a, ...b }).every(key => a[key as keyof T] === b[key as keyof T])

/** The row a chat will have once the hub applies this command. */
function apply(chat: InboxChat, command: OutboxCommand): InboxChat {
  switch (command.kind) {
    case "pin": return { ...chat, pinned: command.pinned }
    case "complete":
      if (chat.status === "working" || (chat.status === "completed") === command.completed) return chat
      return { ...chat, status: command.completed ? "completed" : "idle", action: undefined }
    case "read": return chat.status === "review" && chat.updatedAt <= command.at ? { ...chat, status: "idle" } : chat
    default: return chat
  }
}

function newChat(command: Extract<OutboxCommand, { kind: "start" }>): InboxChat {
  const { chatId, projectId, computerId, prompt, createdAt, modelId, mode, permission, agentMode, reasoningEffort } = command
  return {
    id: chatId, parentId: command.parentId, title: prompt.trim().split("\n")[0].slice(0, 120) || command.attachments?.[0]?.name || "New chat", projectId, computerId, folder: "", status: "idle", pinned: false, updatedAt: createdAt,
    ...(modelId ? { modelId } : {}), ...(mode ? { mode } : {}), ...(permission ? { permission } : {}),
    ...(agentMode ? { agentMode } : {}), ...(reasoningEffort ? { reasoningEffort } : {}),
  }
}

/** The hub's chat list with this phone's unconfirmed changes on top. Rows keep their identity until they change. */
export class InboxStore {
  confirmed = false
  private server = cache.load<PhoneInbox>(cacheKey)
  private chats = new Map(this.server?.chats.map(chat => [chat.id, chat]))
  /** Delegated chats opened here. The hub sends their rows only while they are followed. */
  private delegated = new Map<string, InboxChat>()
  private shown = new Map<string, InboxChat>()
  private saving?: ReturnType<typeof setTimeout>
  view: Inbox = { loaded: false, computers: [], projects: [], chats: [], models: [] }

  get cursor() { return this.server?.cursor }
  get(chatId: string) { return this.shown.get(chatId) }
  sideChats(parentId: string) {
    return [...this.shown.values()].filter(chat => chat.parentId === parentId && !chat.delegated).sort((a, b) => b.updatedAt - a.updatedAt)
  }
  /** Whether the hub has this chat, as opposed to one still waiting to be created. */
  has(chatId: string) { return this.chats.has(chatId) || this.delegated.has(chatId) }
  /** Keeps a delegated chat's row. False when nothing changed. */
  setDelegated(chat: InboxChat) {
    if (JSON.stringify(this.delegated.get(chat.id)) === JSON.stringify(chat)) return false
    this.delegated.set(chat.id, chat)
    return true
  }

  replace(inbox: PhoneInbox) {
    const { cursor } = this
    // A reply to an older request can arrive after newer live changes.
    if (cursor?.stream === inbox.cursor.stream && inbox.cursor.sequence < cursor.sequence) return
    this.server = inbox
    this.chats = new Map(inbox.chats.map(chat => [chat.id, this.keep(chat)]))
    this.save()
  }

  change({ cursor, chats, removed, computers, projects, models, defaultModel, sidebarLayout, computerActive }: Extract<PhoneServerMessage, { type: "changes" }>) {
    if (!this.server) return
    this.server = {
      ...this.server, cursor,
      computers: computers ?? this.server.computers,
      projects: projects ?? this.server.projects,
      models: models ?? this.server.models,
      defaultModel: models !== undefined ? defaultModel : this.server.defaultModel,
      sidebarLayout: sidebarLayout !== undefined ? sidebarLayout : this.server.sidebarLayout,
      computerActive: computerActive ?? this.server.computerActive,
    }
    for (const chat of chats) this.chats.set(chat.id, this.keep(chat))
    for (const id of removed) this.chats.delete(id)
    this.save()
  }

  /** Applies a confirmed command now, so the row does not flicker back before the hub's own update arrives. */
  confirm(command: OutboxCommand) {
    const rows = this.delegated.has(command.chatId) ? this.delegated : this.chats
    const chat = rows.get(command.chatId)
    if (chat) rows.set(chat.id, apply(chat, command))
    else if (command.kind === "start") this.chats.set(command.chatId, newChat(command))
  }

  remove(chatId: string) {
    this.chats.delete(chatId)
    this.save()
  }

  clear() {
    clearTimeout(this.saving)
    this.confirmed = false
    this.server = undefined
    this.chats.clear()
    this.delegated.clear()
  }

  /** Rebuilds the visible list. Returns the chats whose row changed. */
  refresh(pending: Iterable<OutboxEntry>): Set<string> {
    const next = new Map([...this.chats, ...this.delegated])
    for (const { command } of pending) {
      const chat = next.get(command.chatId)
      if (chat) next.set(chat.id, apply(chat, command))
      else if (command.kind === "start") next.set(command.chatId, newChat(command))
    }
    const changed = new Set<string>()
    for (const [id, chat] of next) {
      const before = this.shown.get(id)
      if (before && same(before, chat)) next.set(id, before)
      else changed.add(id)
    }
    for (const id of this.shown.keys()) if (!next.has(id)) changed.add(id)
    for (const id of [...changed]) {
      const parentId = next.get(id)?.parentId ?? this.shown.get(id)?.parentId
      if (parentId) changed.add(parentId)
    }
    this.shown = next
    const computers = this.server?.computers ?? [], projects = this.server?.projects ?? [], models = this.server?.models ?? [], defaultModel = this.server?.defaultModel, sidebarLayout = this.server?.sidebarLayout, computerActive = this.confirmed ? this.server?.computerActive : undefined, loaded = this.server !== undefined
    if (changed.size || loaded !== this.view.loaded || computers !== this.view.computers || projects !== this.view.projects || models !== this.view.models || defaultModel !== this.view.defaultModel || sidebarLayout !== this.view.sidebarLayout || computerActive !== this.view.computerActive) {
      this.view = { loaded, computers, projects, models, defaultModel, sidebarLayout, computerActive, chats: [...next.values()].filter(chat => !chat.parentId) }
    }
    return changed
  }

  private keep(chat: InboxChat) {
    const old = this.chats.get(chat.id)
    return old && same(old, chat) ? old : chat
  }

  private save() {
    this.saving ??= setTimeout(() => {
      this.saving = undefined
      if (this.server) cache.save(cacheKey, JSON.stringify({ ...this.server, chats: [...this.chats.values()] }))
    }, saveDelayMs)
  }
}
