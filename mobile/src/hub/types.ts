import type { TranscriptPart, TurnFileChange } from "@helios/shared/runner"
import type { PhoneChat, PhoneChatStatus, PhoneComputer, PhoneProject } from "@helios/shared/phone"
import type { Approval, ApprovalAnswer, ProviderKind, RunState } from "@helios/shared/runtime"

export type Computer = PhoneComputer
export type Project = PhoneProject
export type InboxChat = PhoneChat
export type InboxStatus = PhoneChatStatus
/** Idle chats have no tile. */
export type TileStatus = Exclude<InboxStatus, "idle">
/** `loaded` is false until a saved or live inbox is available. */
export type Inbox = { loaded: boolean; computers: Computer[]; projects: Project[]; chats: InboxChat[] }

export type ChatTurn = {
  id: string
  prompt: string
  providerKind?: ProviderKind
  agent?: string
  model?: string
  state: RunState
  startedAt: number
  finishedAt?: number
  error?: string
  parts: TranscriptPart[]
  files: TurnFileChange[]
}

/** A message saved on the phone that the hub has not confirmed. */
export type OutboxMessage = {
  id: string
  prompt: string
  createdAt: number
  /** `waiting` has no connection, `sending` is in flight or retrying, `failed` needs the user. */
  state: "waiting" | "sending" | "failed"
  /** Why it failed. */
  reason?: string
}

/** A message the hub holds behind the chat's current work. */
export type QueuedMessage = { id: string; prompt: string; held: boolean; reason?: string }

export type ChatDetail = {
  chat: InboxChat
  /** Undefined until a saved or live transcript is available. Turn objects keep their identity until they change. */
  turns?: ChatTurn[]
  hasEarlier: boolean
  loadingEarlier: boolean
  approval?: Approval
  queued: QueuedMessage[]
  outbox: OutboxMessage[]
}

/** The connection to the paired computer, kept apart from whether chats are loaded. */
export type Connection =
  | { state: "unpaired" }
  | { state: "connecting"; hubName: string }
  | { state: "live"; hubName: string }
  /** `retryAt` is set while an automatic retry is scheduled. */
  | { state: "offline"; hubName: string; reason: "network" | "unreachable"; retryAt?: number }
  /** Needs the user: the phone was removed on the computer, or one of the apps is too old. */
  | { state: "blocked"; hubName: string; reason: "removed" | "version" }

/** Resolves when the hub confirms, and throws an Error with a message to show when it does not. */
type Confirmed = Promise<void>

export type Withdrawn = { prompt: string; newChat: boolean }

export type HubActions = {
  /** `link` is the scanned or pasted `helios://pair` link. Resolves true when it replaced a different computer. */
  pair(link: string): Promise<boolean>
  /** Forgets the computer and deletes its saved chats, drafts and unsent messages from the phone. */
  unpair(): Promise<void>
  retryConnection(): void
  /** Reloads the inbox for pull to refresh. */
  refresh(): Promise<void>
  loadEarlier(chatId: string): void

  // Saved on the phone and delivered later when offline.
  setPinned(chatId: string, pinned: boolean): void
  /** Does nothing while the chat is working. */
  setCompleted(chatId: string, completed: boolean): void
  /** Marks a finished reply as read, which moves the chat out of Review. */
  markRead(chatId: string): void
  send(chatId: string, prompt: string): void
  /** Returns the new chat's ID, which opens at once. */
  startChat(input: { projectId: string; computerId: string; prompt: string }): string
  retryMessage(chatId: string, messageId: string): void
  /**
   * Removes an unsent message and returns its text for the draft. Undefined once it may have been sent.
   * `newChat` means it would have created the chat, so the chat and everything typed after it are withdrawn too.
   */
  withdrawMessage(chatId: string, messageId: string): Withdrawn | undefined

  // Need a live connection and are never saved for later.
  stop(chatId: string): Confirmed
  answer(chatId: string, answer: ApprovalAnswer): Confirmed
  deleteChat(chatId: string): Confirmed
}
