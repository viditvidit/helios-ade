import type { SavedTurn } from "./hub.ts"
import type { RunDelta } from "./runDelta.ts"
import type { Approval, ApprovalAnswer, QueuedRun, RunView } from "./runtime.ts"

// The wire contract between the hub's phone gateway and the phone app. Types only, apart from the constants below.
// HTTP requests other than `pair` send `Authorization: Bearer <token>`. Errors are `{ error, code? }`; 401 means the phone was removed.
//
//   POST /mobile/v1/pair                                 PhonePairRequest -> PhoneCredential
//   GET  /mobile/v1/inbox                                -> PhoneInbox
//   GET  /mobile/v1/chats/:id/turns?before=&limit=       -> PhoneTurnPage
//   POST /mobile/v1/commands                             PhoneCommand -> PhoneReceipt
//   WS   /mobile/v1/ws                                   PhoneClientMessage / PhoneServerMessage
export const PHONE_PATH = "/mobile/v1"
export const PHONE_PROTOCOL = 1
/** The hub sends something at least this often, so a phone can tell a quiet connection from a dead one. */
export const PHONE_HEARTBEAT_MS = 20_000

export function phoneNetwork(address: string) {
  if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(address)) return
  const octets = address.split(".").map(Number)
  if (octets.join(".") !== address || octets.some(value => value > 255)) return
  const [a, b] = octets
  if (a === 100 && b >= 64 && b <= 127) return "tailscale"
  if (a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)) return "lan"
}

/** A pairing link is `helios://pair?url=<gateway origin>&code=<one-time code>&hub=<hub ID>&name=<computer name>`. */
export type PhonePairRequest = { protocol: number; code: string; name: string }
export type PhoneCredential = { hubId: string; hubName: string; phoneId: string; token: string }

export type PhoneComputer = { id: string; name: string; kind: "laptop" | "server"; available: boolean }
export type PhoneProject = { id: string; name: string; computerIds: string[] }
/** `working` means live work only. An open chat whose replies are all read is `idle`. */
export type PhoneChatStatus = "attention" | "working" | "review" | "idle" | "completed"
/** A top-level chat. Work in its side and delegated chats shows on this row. */
export type PhoneChat = {
  id: string; title: string; projectId: string; computerId: string
  /** Name of the folder the chat works in. */
  folder: string
  status: PhoneChatStatus
  /** What the chat needs, such as "Review permission". Set only with the attention status. */
  action?: string
  pinned: boolean
  updatedAt: number
}

/** A position in one hub process's history. A sequence means nothing without the stream it came from. */
export type PhoneCursor = { stream: string; sequence: number }
export type PhoneInbox = { cursor: PhoneCursor; computers: PhoneComputer[]; projects: PhoneProject[]; chats: PhoneChat[] }
/** Settled turns, oldest first. Long tool output arrives shortened. `before` loads the previous page. */
export type PhoneTurnPage = { turns: SavedTurn[]; before: string | null }

export type PhoneClientMessage =
  | { type: "auth"; token: string }
  /** Sent after `hello`. A cursor the hub cannot continue from is answered with a full `inbox`. */
  | { type: "inbox"; after?: PhoneCursor }
  /** Follows one open chat, replacing the previous one. Null follows none. */
  | { type: "chat"; chatId: string | null }
  | { type: "ping"; id: number }

export type PhoneServerMessage =
  | { type: "hello"; hubId: string; hubName: string; protocol: number }
  | { type: "inbox"; inbox: PhoneInbox }
  /** Computers and projects are present only when they changed. */
  | { type: "changes"; cursor: PhoneCursor; chats: PhoneChat[]; removed: string[]; computers?: PhoneComputer[]; projects?: PhoneProject[] }
  /**
   * The open chat's live state. Frame 1 follows each `chat` message and carries the latest run whole, even when settled.
   * Later frames carry the runs that changed, as deltas readable with RunStream. Approvals and queued are always complete.
   */
  | { type: "chat"; chatId: string; frame: number; runs: (RunView | RunDelta)[]; approvals: Approval[]; queued: QueuedRun[] }
  | { type: "pong"; id: number }
  | { type: "heartbeat" }

/**
 * Every command carries an ID the phone creates once and keeps across retries. The hub records the outcome under that ID
 * before replying, so a repeat returns the first receipt and never acts twice. Reusing an ID for other content is an error.
 * The run or queued message a `send` or `start` creates has the command's ID, so the phone can match it to its own message.
 */
export type PhoneCommand = { id: string } & (
  /** Runs on the chat's saved route, or queues behind its current work. */
  | { kind: "send"; chatId: string; prompt: string; createdAt: number }
  /** Creates the chat under the phone's `chatId` with the project's defaults, then sends the prompt. */
  | { kind: "start"; chatId: string; projectId: string; computerId: string; prompt: string; createdAt: number }
  | { kind: "stop"; chatId: string; runId: string }
  | { kind: "answer"; chatId: string; answer: ApprovalAnswer }
  | { kind: "pin"; chatId: string; pinned: boolean }
  | { kind: "complete"; chatId: string; completed: boolean }
  /** Marks replies finished at or before `at` as read. */
  | { kind: "read"; chatId: string; at: number }
  | { kind: "delete"; chatId: string }
)
/**
 * `rejected` is final. `uncertain` means the hub stopped partway and cannot tell what happened; the phone must not resend.
 * Failures worth retrying, such as a chat that is moving, are HTTP 503 and leave no receipt.
 */
export type PhoneReceipt = { id: string; state: "accepted" } | { id: string; state: "rejected" | "uncertain"; reason: string }
