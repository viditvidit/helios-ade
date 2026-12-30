import type { TranscriptPart, TurnFileChange } from "@helios/shared/runner"
import type { ApprovalAnswer, ProviderKind, RunState } from "@helios/shared/runtime"

export type Computer = { id: string; name: string; kind: "laptop" | "server"; available: boolean }
export type Project = { id: string; name: string }

/** What a chat is doing. Working means live work only. An open chat whose replies are all read is idle, which has no tile. */
export type InboxStatus = "attention" | "working" | "review" | "idle" | "completed"
export type TileStatus = Exclude<InboxStatus, "idle">

/** One top-level chat. Delegated and side chats surface on their parent's row. */
export type InboxChat = {
  id: string
  title: string
  projectId: string
  computerId: string
  /** Name of the folder the chat works in. */
  folder: string
  status: InboxStatus
  /** What the chat needs, such as "Review permission". Set only with the attention status. */
  action?: string
  pinned: boolean
  updatedAt: number
}

export type Inbox = { computers: Computer[]; projects: Project[]; chats: InboxChat[] }

export type ChatTurn = {
  id: string
  prompt: string
  providerKind: ProviderKind
  agent: string
  model: string
  state: RunState
  startedAt: number
  finishedAt?: number
  parts: TranscriptPart[]
  files: TurnFileChange[]
}

export type PendingApproval = {
  id: string
  title: string
  /** The command or action being requested, shown verbatim. */
  details: string
  options: { id: string; label: string }[]
}

export type ChatDetail = { chat: InboxChat; turns: ChatTurn[]; approval?: PendingApproval }

export type HubActions = {
  setPinned(chatId: string, pinned: boolean): void
  /** Does nothing while the chat is working. */
  setCompleted(chatId: string, completed: boolean): void
  deleteChat(chatId: string): void
  /** Marks a finished reply as read, which moves the chat out of Review. */
  markRead(chatId: string): void
  send(chatId: string, prompt: string): void
  stop(chatId: string): void
  answer(chatId: string, answer: ApprovalAnswer): void
  /** Returns the new chat's ID. */
  startChat(input: { projectId: string; computerId: string; prompt: string }): string
}
