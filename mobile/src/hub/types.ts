import type { ChatAttachment } from "@helios/shared/chatAttachments"
import type { PhoneChangeFile, PhoneChat, PhoneChatChanges, PhoneChatStatus, PhoneComputer, PhoneDelegation, PhoneMentionItem, PhoneMentionResult, PhoneModel, PhoneProject, PhoneProjectFolder, PhoneTurnSettings } from "@helios/shared/phone"
import type { ReplyMedia } from "@helios/shared/replyMedia"
import type { TranscriptPart, TurnFileChange } from "@helios/shared/runner"
import type { Approval, ApprovalAnswer, ProviderKind, RunState } from "@helios/shared/runtime"
import type { SidebarRowLayout } from "@helios/shared/sidebarLayout"

export type Computer = PhoneComputer
export type Model = PhoneModel
export type Project = PhoneProject
export type ProjectFolder = PhoneProjectFolder
export type InboxChat = PhoneChat
export type InboxStatus = PhoneChatStatus
export type MentionItem = PhoneMentionItem
export type MentionResult = PhoneMentionResult
export type TurnSettings = PhoneTurnSettings
export type ChangeFile = PhoneChangeFile
export type ChatChanges = PhoneChatChanges
export type Delegation = PhoneDelegation
/** Idle chats have no tile. */
export type TileStatus = Exclude<InboxStatus, "idle">
/** `loaded` is false until a saved or live inbox is available. */
export type Inbox = { loaded: boolean; computers: Computer[]; projects: Project[]; chats: InboxChat[]; models: Model[]; defaultModel?: string; sidebarLayout?: SidebarRowLayout }

export type ChatTurn = {
  id: string
  prompt: string
  providerKind?: ProviderKind
  agent?: string
  modelId?: string
  model?: string
  reasoningEffort?: string
  handoffFrom?: string
  skillNames?: string[]
  images?: string[]
  attachments?: ChatAttachment[]
  media?: ReplyMedia[]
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
  delegations: Delegation[]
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
  send(chatId: string, prompt: string, settings?: TurnSettings): void
  /** Returns the new chat's ID, which opens at once. */
  startChat(input: { projectId: string; computerId: string; prompt: string } & Omit<TurnSettings, "computerId">): string
  /** Searches files, folders, apps, scratchpads, commands, and skills for mentions on the hub. */
  searchMentions(input: {
    projectId: string
    chatId?: string
    query: string
    kind?: string
    folder?: { hostId: string; directory: string; path: string }
  }): Promise<MentionResult>
  /** Fetches changed files and unified diffs for a chat's active checkout. */
  chatChanges(chatId: string): Promise<ChatChanges>
  /** Fetches settled turns for a delegated child chat. */
  delegationTurns(childChatId: string): Promise<ChatTurn[]>
  /** Authenticated image/artifact URL for React Native `<Image source={...} />`, or undefined when unpaired. */
  artifactSource(hash: string): { uri: string; headers: { Authorization: string } } | undefined
  /** Authenticated workspace/attachment image URL for a chat, or undefined when unpaired. */
  chatImageSource(chatId: string, path: string): { uri: string; headers: { Authorization: string } } | undefined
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
