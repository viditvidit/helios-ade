import { PHONE_PATH, PHONE_PROTOCOL, type PhoneFile, type PhoneFolder, type PhoneScratchpad, type PhoneChatChanges, type PhoneCommand, type PhoneCredential, type PhoneInbox, type PhoneMatch, type PhoneMentionResult, type PhoneReceipt, type PhoneServerMessage, type PhoneTurnPage } from "@helios/shared/phone"
import type { UsageAccount, UsageSnapshot } from "@helios/shared/usage"
import { randomUUID } from "expo-crypto"
import { useSyncExternalStore } from "react"
import { AppState, Platform } from "react-native"
import { clearAttachmentDrafts } from "@/chat/attachments"
import { HubError, request } from "./api"
import { uploadAttachment } from "./attachments"
import { HubConnection } from "./connection"
import { InboxStore } from "./inbox"
import { isMessage, Outbox, type Message } from "./outbox"
import { clearSavedData, type SavedHub } from "./storage"
import { createUsage } from "./usage"
import { pageSize, Transcript } from "./transcripts"
import type { ChatDetail, Connection, HubActions, Inbox, OutboxMessage } from "./types"

export type * from "./types"

/** How long an accepted message stays visible while its turn is still on the way. */
const handoffMs = 10_000
const openTranscripts = 8

type OpenChat = { transcript: Transcript; listeners: Set<() => void>; detail?: ChatDetail; accepted: Message[] }

const inboxListeners = new Set<() => void>()
const connectionListeners = new Set<() => void>()
const chats = new Map<string, OpenChat>()
/** The open chat, which the hub streams. */
let followed: string | undefined

const inbox = new InboxStore()
const connection: HubConnection = new HubConnection({
  changed() {
    for (const listener of connectionListeners) listener()
    // Unsent messages say whether they are waiting or sending.
    for (const [id, chat] of chats) if (outbox.for(id).length) publishChat(id, chat)
  },
  opened() {
    inbox.confirmed = false
    publish()
    connection.send({ type: "inbox", after: inbox.cursor })
    if (followed) follow(followed)
    outbox.wake()
    usage.check()
  },
  message: receive,
  busy: () => outbox.busy,
})
const outbox: Outbox = new Outbox({
  changed: publish,
  accepted(command) {
    inbox.confirm(command)
    if (command.kind !== "send" && command.kind !== "start") return
    const chat = chats.get(command.chatId)
    if (chat) {
      chat.accepted = [...chat.accepted, { command, attempted: true }]
      setTimeout(() => {
        chat.accepted = chat.accepted.filter(message => message.command !== command)
        publish(command.chatId)
      }, handoffMs)
    }
    // A chat created on this phone had nothing to follow until now.
    if (command.kind === "start" && followed === command.chatId) follow(command.chatId)
  },
  isLive: () => connection.isLive,
  post: command => post(command),
  upload: file => withHub(saved => uploadAttachment(saved, file)),
})

const usage = createUsage(async (query, timeout) => {
  try {
    return await call<UsageAccount[]>(`/usage${query}`, undefined, timeout)
  } catch (error) {
    if (error instanceof HubError && error.status === 404) throw new HubError("Update Helios on your computer to see usage here.", 404)
    throw error
  }
})

function call<T>(path: string, body?: unknown, timeout?: number): Promise<T> {
  return withHub(saved => request<T>(saved, path, body, timeout))
}

async function withHub<T>(send: (saved: SavedHub) => Promise<T>): Promise<T> {
  const { hub } = connection
  if (!hub) throw new HubError("Pair with your computer first.", 401)
  try {
    return await send(hub)
  } catch (error) {
    if (error instanceof HubError && connection.hub === hub) {
      if (error.status === 401) connection.refused()
      // An unanswered request is often the first sign of a dead connection.
      else if (error.status === 0) void connection.check()
    }
    throw error
  }
}

const post = (command: PhoneCommand) => call<PhoneReceipt>("/commands", command)

/** Sends a command that only makes sense now. A lost reply is asked for again under the same ID. */
async function act(command: PhoneCommand) {
  if (!connection.isLive) throw new Error("Connect to your computer first.")
  for (let attempt = 0; ; attempt++) {
    try {
      const receipt = await post(command)
      if (receipt.state !== "accepted") throw new Error(receipt.reason)
      return
    } catch (error) {
      if (!(error instanceof HubError) || !error.temporary || attempt === 2) throw error
      await new Promise(resolve => setTimeout(resolve, 1_000 * 2 ** attempt))
    }
  }
}

function receive(message: PhoneServerMessage) {
  switch (message.type) {
    case "inbox": inbox.confirmed = true; inbox.replace(message.inbox); return publish()
    case "changes": inbox.confirmed = true; inbox.change(message); return publish()
    case "chat": {
      const chat = chats.get(message.chatId)
      if (!chat || message.chatId !== followed) return
      // A missing frame leaves nothing to build on, so follow again from a whole run.
      if (!chat.transcript.read(message)) connection.send({ type: "chat", chatId: message.chatId })
      return message.chat && inbox.setDelegated(message.chat) ? publish(message.chatId) : publishChat(message.chatId, chat)
    }
  }
}

function publish(chatId?: string) {
  const before = inbox.view
  const pending = [...outbox.chatIds].flatMap(id => outbox.for(id))
  const changed = inbox.refresh(pending)
  if (chatId) changed.add(chatId)
  if (inbox.view !== before) for (const listener of inboxListeners) listener()
  for (const id of changed) {
    const chat = chats.get(id)
    if (chat) publishChat(id, chat)
  }
}

function publishChat(chatId: string, chat: OpenChat) {
  chat.detail = describe(chatId, chat)
  for (const listener of chat.listeners) listener()
}

function describe(chatId: string, { transcript, accepted }: OpenChat): ChatDetail | undefined {
  const row = inbox.get(chatId)
  if (!row) return
  const arrived = (id: string) => transcript.has(id) || transcript.queued.some(item => item.id === id)
  const unsent = outbox.for(chatId).filter(isMessage)
  const live = connection.isLive
  const messages = [...accepted.filter(({ command }) => !unsent.some(item => item.command.id === command.id)), ...unsent].filter(({ command }) => !arrived(command.id))
  return {
    canReplace: transcript.canReplace && !messages.length,
    parentId: row.parentId, sideChats: inbox.sideChats(chatId),
    chat: row, turns: transcript.views, hasEarlier: transcript.before !== null, loadingEarlier: transcript.loadingEarlier,
    approval: transcript.approvals[0],
    delegations: transcript.delegations,
    queued: transcript.queued.map(({ id, prompt, attachments, state, reason }) => ({ id, prompt, attachments, held: state === "held", reason })),
    outbox: messages.map(({ command, failed, files, attempted, uncertain, copyFailed }): OutboxMessage => ({
      attachments: files ?? command.attachments, canRetry: !attempted && !copyFailed, canEdit: !uncertain && (!attempted || !!failed),
      id: command.id, prompt: command.prompt, createdAt: command.createdAt, state: failed ? "failed" : live ? "sending" : "waiting", reason: failed,
    })),
  }
}

function open(chatId: string): OpenChat {
  let chat = chats.get(chatId)
  if (!chat) {
    chat = { transcript: new Transcript(chatId), listeners: new Set(), accepted: [] }
    if (!inbox.has(chatId) && outbox.for(chatId).some(({ command }) => command.kind === "start")) chat.transcript.startEmpty()
    chat.detail = describe(chatId, chat)
    chats.set(chatId, chat)
    for (const [id, old] of chats) {
      if (chats.size <= openTranscripts) break
      if (id !== chatId && !old.listeners.size) chats.delete(id)
    }
  }
  return chat
}

/** Loads what was missed and streams the rest. */
function follow(chatId: string) {
  followed = chatId
  if (!connection.isLive || !inbox.has(chatId)) return
  const chat = open(chatId)
  const { transcript } = chat
  transcript.restart()
  if (chat.detail?.canReplace) publishChat(chatId, chat)
  connection.send({ type: "chat", chatId })
  call<PhoneTurnPage>(`/chats/${chatId}/turns?limit=${pageSize}`).then(page => {
    transcript.mergeLatest(page)
    publish(chatId)
  }, () => {})
}

// Navigation keeps the parent mounted when a side chat is pushed.
const subscriptions = new Set<string>()
function subscribeChat(chatId: string, listener: () => void) {
  const chat = open(chatId)
  chat.listeners.add(listener)
  if (chat.listeners.size === 1) {
    subscriptions.add(chatId)
    follow(chatId)
  }
  return () => {
    chat.listeners.delete(listener)
    if (chat.listeners.size) return
    subscriptions.delete(chatId)
    chat.transcript.save()
    if (followed !== chatId) return
    const previous = [...subscriptions].at(-1)
    if (previous) return follow(previous)
    followed = undefined
    connection.send({ type: "chat", chatId: null })
  }
}

function subscribeInbox(listener: () => void) {
  inboxListeners.add(listener)
  return () => { inboxListeners.delete(listener) }
}

function subscribeConnection(listener: () => void) {
  connectionListeners.add(listener)
  return () => { connectionListeners.delete(listener) }
}

const readInbox = () => inbox.view
const readConnection = () => connection.view

export function useInbox(): Inbox {
  return useSyncExternalStore(subscribeInbox, readInbox, readInbox)
}

export function useConnection(): Connection {
  return useSyncExternalStore(subscribeConnection, readConnection, readConnection)
}

export function useUsage(): UsageSnapshot {
  return useSyncExternalStore(usage.subscribe, usage.snapshot, usage.snapshot)
}

/** What this phone already loaded of a chat, without following it. */
export const loadedChat = (chatId: string) => chats.get(chatId)?.detail

const chatSources = new Map<string, { subscribe: (listener: () => void) => () => void; read: () => ChatDetail | undefined }>()
function chatSource(chatId: string) {
  let source = chatSources.get(chatId)
  if (!source) {
    source = { subscribe: listener => subscribeChat(chatId, listener), read: () => open(chatId).detail }
    chatSources.set(chatId, source)
  }
  return source
}

export function useChat(chatId: string): ChatDetail | undefined {
  const { subscribe, read } = chatSource(chatId)
  return useSyncExternalStore(subscribe, read, read)
}

/** False when no system prompt covers the app. */
async function systemPromptAnswered() {
  const settle = () => new Promise(resolve => setTimeout(resolve, 500))
  await settle()
  if (AppState.currentState === "active") return false
  await new Promise<void>(resolve => {
    const subscription = AppState.addEventListener("change", state => {
      if (state !== "active") return
      subscription.remove()
      resolve()
    })
  })
  await settle()
  return true
}

function parsePairingLink(link: string) {
  try {
    const { protocol, hostname, searchParams } = new URL(link.trim())
    const url = new URL(searchParams.get("url") ?? "")
    const code = searchParams.get("code")
    if (protocol === "helios:" && hostname === "pair" && /^https?:$/.test(url.protocol) && code) return { url: url.origin, code, hubId: searchParams.get("hub"), match: searchParams.get("match") === "1" }
  } catch { /* Reported below. */ }
  throw new Error("This isn’t a Helios pairing code. Open Settings → Devices on your computer to show one.")
}

/** Shows the computer's number until someone picks it there. Repeating the request is safe, so a dropped reply is asked for again. */
async function matchNumber(ask: () => Promise<PhoneMatch>, first: PhoneMatch, { onNumber, signal }: Parameters<HubActions["pair"]>[1]): Promise<PhoneCredential> {
  const giveUpAt = Date.now() + 120_000
  for (let answer = first; ;) {
    if (answer.state === "paired") return answer.credential
    onNumber(answer.number)
    await new Promise(resolve => setTimeout(resolve, 1_000))
    if (signal.aborted) throw new Error("Pairing cancelled.")
    try { answer = await ask() } catch (error) {
      if (!(error instanceof HubError) || !error.temporary || Date.now() > giveUpAt) throw error
    }
    if (signal.aborted) throw new Error("Pairing cancelled.")
  }
}

function forgetSavedData() {
  clearAttachmentDrafts()
  outbox.clear()
  inbox.clear()
  chats.clear()
  subscriptions.clear()
  followed = undefined
  chatSources.clear()
  usage.reset()
  clearSavedData()
  publish()
}

function start({ attachments, ...input }: Parameters<HubActions["startChat"]>[0] & { parentId?: string }) {
  const chatId = randomUUID()
  outbox.add({ id: randomUUID(), kind: "start", chatId, createdAt: Date.now(), ...input }, attachments)
  return chatId
}

export const hub: HubActions = {
  async pair(link, options) {
    const { url, code, hubId, match } = parsePairingLink(link)
    const name = Platform.OS !== "ios" ? "Android phone" : Platform.isPad ? "iPad" : "iPhone"
    // iOS fails the first local request while it asks for Local Network access, so ask again once the user has answered.
    const first = <T>(ask: () => Promise<T>) => ask().catch(async error => {
      if (error instanceof HubError && error.status === 0 && await systemPromptAnswered()) return ask()
      throw error
    })
    const body = { protocol: PHONE_PROTOCOL, code, name }
    const scan = { ...body, request: randomUUID() }
    const ask = () => request<PhoneMatch>({ url }, "/pair/match", scan)
    const credential = match
      ? await matchNumber(ask, await first(ask), options)
      : await first(() => request<PhoneCredential>({ url }, "/pair", body))
    if (options.signal.aborted) throw new Error("Pairing cancelled.")
    if (hubId && credential.hubId !== hubId) throw new Error("A different computer answered. Show a new code and try again.")
    // Pairing the same computer again keeps its chats and unsent messages.
    const replaced = Boolean(connection.hub) && connection.hub?.hubId !== credential.hubId
    if (replaced) forgetSavedData()
    connection.pair({ ...credential, url })
    return replaced
  },
  async unpair() {
    await connection.unpair()
    forgetSavedData()
  },
  retryConnection: () => connection.retryNow(),
  checkUsage() { if (connection.isLive) usage.check() },
  refreshUsage(accountId) { if (connection.isLive) usage.refresh(accountId) },
  async refresh() {
    if (connection.isLive) usage.check()
    try {
      inbox.replace(await call<PhoneInbox>("/inbox"))
      publish()
    } catch { /* The connection status shows what is wrong. */ }
  },
  loadEarlier(chatId) {
    const { transcript } = open(chatId)
    if (transcript.before === null || transcript.loadingEarlier || !connection.isLive) return
    transcript.loadingEarlier = true
    publish(chatId)
    call<PhoneTurnPage>(`/chats/${chatId}/turns?limit=${pageSize}&before=${transcript.before}`)
      .then(page => transcript.mergeEarlier(page), () => {})
      .finally(() => {
        transcript.loadingEarlier = false
        publish(chatId)
      })
  },

  setPinned: (chatId, pinned) => outbox.add({ id: randomUUID(), kind: "pin", chatId, pinned }),
  setCompleted(chatId, completed) {
    if (inbox.get(chatId)?.status !== "working") outbox.add({ id: randomUUID(), kind: "complete", chatId, completed })
  },
  markRead(chatId) {
    const row = inbox.get(chatId)
    if (row?.status !== "review") return
    // The hub's own times, so a wrong phone clock cannot mark a later reply as read.
    const finished = chats.get(chatId)?.detail?.turns?.at(-1)?.finishedAt ?? 0
    outbox.add({ id: randomUUID(), kind: "read", chatId, at: Math.max(row.updatedAt, finished) })
  },
  send(chatId, prompt, settings, attachments) {
    if (prompt.trim() || attachments?.length) outbox.add({ id: randomUUID(), kind: "send", chatId, prompt, createdAt: Date.now(), ...settings }, attachments)
  },
  startChat: input => start(input),
  startSideChat({ parentId, ...input }) {
    const parent = inbox.get(parentId)
    if (!parent || parent.parentId) throw new Error("Parent chat unavailable.")
    return start({ ...input, projectId: parent.projectId, parentId })
  },
  listFiles: (chatId, path) => call<PhoneFolder>(`/chats/${encodeURIComponent(chatId)}/files?path=${encodeURIComponent(path)}`),
  readFile: (chatId, path) => call<PhoneFile>(`/chats/${encodeURIComponent(chatId)}/file?path=${encodeURIComponent(path)}`),
  scratchpads: chatId => call<PhoneScratchpad[]>(`/chats/${encodeURIComponent(chatId)}/scratchpads`),
  readScratchpad: (chatId, id) => call(`/chats/${encodeURIComponent(chatId)}/scratchpads/${encodeURIComponent(id)}`),
  searchMentions({ projectId, chatId, query, kind, folder }) {
    const params = new URLSearchParams({ projectId, q: query })
    if (chatId) params.set("chatId", chatId)
    if (kind) params.set("kind", kind)
    if (folder) {
      params.set("hostId", folder.hostId)
      params.set("directory", folder.directory)
      params.set("folder", folder.path)
    }
    return call<PhoneMentionResult>(`/mentions?${params.toString()}`)
  },
  async chatChanges(chatId, turnId, file) {
    if (!turnId) return call<PhoneChatChanges>(`/chats/${chatId}/changes`)
    const query = file ? `?path=${encodeURIComponent(file)}` : ""
    try {
      return await call<PhoneChatChanges>(`/chats/${chatId}/turns/${encodeURIComponent(turnId)}/changes${query}`)
    } catch (error) {
      if (error instanceof HubError && error.status === 404) throw new HubError("Update Helios on your computer to review changes from a reply.", 404)
      throw error
    }
  },
  openDelegation(parentId, { childChatId: id, title, computerId, folder, branch, providerKind, agentId, modelId, reasoningEffort, state, startedAt }) {
    const parent = inbox.get(parentId)
    if (!parent || inbox.has(id)) return
    // The card already says enough to open the chat at once. Following it brings the hub's own row.
    inbox.setDelegated({
      id, parentId, delegated: true, title, projectId: parent.projectId, computerId, folder, branch, providerKind, agentId, modelId, reasoningEffort,
      status: ["queued", "preparing", "starting", "running"].includes(state) ? "working" : "idle", pinned: false, updatedAt: startedAt ?? 0,
    })
    publish(id)
  },
  artifactSource(hash) {
    const saved = connection.hub
    if (!saved || !/^[a-f0-9]{64}$/.test(hash)) return undefined
    return { uri: `${saved.url}${PHONE_PATH}/artifacts/${hash}`, headers: { Authorization: `Bearer ${saved.token}` } }
  },
  chatImageSource(chatId, path) {
    const saved = connection.hub
    const trimmed = path.trim()
    if (!saved || !chatId || !trimmed) return undefined
    return {
      uri: `${saved.url}${PHONE_PATH}/chats/${encodeURIComponent(chatId)}/image?path=${encodeURIComponent(trimmed)}`,
      headers: { Authorization: `Bearer ${saved.token}` },
    }
  },
  retryMessage: (_chatId, messageId) => outbox.retry(messageId),
  withdrawMessage: (_chatId, messageId) => outbox.withdraw(messageId),

  replaceMessage: (chatId, turnId, prompt) => act({ id: randomUUID(), kind: "replace", chatId, turnId, prompt }),
  async stop(chatId) {
    const turn = chats.get(chatId)?.detail?.turns?.at(-1)
    if (turn) await act({ id: randomUUID(), kind: "stop", chatId, runId: turn.id })
  },
  answer: (chatId, answer) => act({ id: randomUUID(), kind: "answer", chatId, answer }),
  async deleteChat(chatId) {
    // A chat that never reached the hub exists only here.
    const unsent = !inbox.has(chatId) && !outbox.for(chatId).some(entry => entry.attempted && !entry.failed)
    if (!unsent) await act({ id: randomUUID(), kind: "delete", chatId })
    outbox.removeChat(chatId)
    inbox.remove(chatId)
    publish(chatId)
  },
}

// The system can end the app in the background without telling it.
AppState.addEventListener("change", state => {
  if (state === "background" && followed) chats.get(followed)?.transcript.save()
})
publish()
connection.start()
