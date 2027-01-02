import type { ChatAttachment } from "./chatAttachments.ts"
import type { SavedTurn } from "./hub.ts"
import type { RunDelta } from "./runDelta.ts"
import type { ChatPermission, Mode } from "./runner.ts"
import type { AgentMode, Approval, ApprovalAnswer, ProviderKind, QueuedRun, RunState, RunView } from "./runtime.ts"
import type { SidebarRowLayout } from "./sidebarLayout.ts"

// The wire contract between the hub's phone gateway and the phone app. Types only, apart from the constants below.
// HTTP requests other than `pair` send `Authorization: Bearer <token>`. Errors are `{ error, code? }`; 401 means the phone was removed.
//
//   POST /mobile/v1/pair                                 PhonePairRequest -> PhoneCredential
//   POST /mobile/v1/pair/match                           PhoneMatchRequest -> PhoneMatch
//   GET  /mobile/v1/inbox                                -> PhoneInbox
//   GET  /mobile/v1/chats/:id/turns?before=&limit=       -> PhoneTurnPage
//   GET  /mobile/v1/chats/:id/changes                    -> PhoneChatChanges
//   GET  /mobile/v1/chats/:id/turns/:turn/changes?path=  -> PhoneChatChanges
//   GET  /mobile/v1/chats/:id/files?path=                -> PhoneFolder
//   GET  /mobile/v1/chats/:id/file?path=                 -> PhoneFile
//   GET  /mobile/v1/chats/:id/scratchpads                -> PhoneScratchpad[]
//   GET  /mobile/v1/chats/:id/scratchpads/:pad           -> { name, content }
//   POST /mobile/v1/attachments?name=                    binary -> ChatAttachment
//   GET  /mobile/v1/mentions?projectId=&q=...            -> PhoneMentionResult
//   GET  /mobile/v1/usage?accountId=                   -> UsageAccount[]
//   GET  /mobile/v1/artifacts/:hash                      -> binary artifact
//   POST /mobile/v1/commands                             PhoneCommand -> PhoneReceipt
//   WS   /mobile/v1/ws                                   PhoneClientMessage / PhoneServerMessage
export const PHONE_PATH = "/mobile/v1"
export const PHONE_PROTOCOL = 2
export const PHONE_PAIR_SERVICE = "helios-pair"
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

/**
 * A pairing link is `helios://pair?url=<gateway origin>&code=<one-time code>&hub=<hub ID>&name=<computer name>&match=1`.
 * `match` means the code goes to `/pair/match`. `/pair` takes the eight digits typed by hand.
 */
export type PhonePairRequest = { protocol: number; code: string; name: string }
export type PhoneCredential = { hubId: string; hubName: string; phoneId: string; token: string }
/** `request` is a secret the phone creates once per scan and repeats until the computer has picked its number. */
export type PhoneMatchRequest = PhonePairRequest & { request: string }
export type PhoneMatch = { state: "waiting"; number: number } | { state: "paired"; credential: PhoneCredential }

export type PhoneComputer = { id: string; name: string; kind: "laptop" | "server"; available: boolean; warning?: string }
export type PhoneProjectFolder = { computerId: string; name: string; directory: string }
export type PhoneModel = {
  id: string
  name: string
  computerId: string
  providerKind?: ProviderKind
  provider?: string
  agentId?: string
  autoReview?: boolean
  modes?: AgentMode[]
  reasoningEfforts?: readonly string[]
  reasoningEffortLabels?: Record<string, string>
  defaultReasoningEffort?: string
}
export type PhoneProject = { id: string; name: string; computerIds: string[]; folders?: PhoneProjectFolder[]; defaultModels?: Record<string, string>; defaultMode?: Mode }
/** `working` means live work only. An open chat whose replies are all read is `idle`. */
export type PhoneChatStatus = "attention" | "working" | "review" | "idle" | "completed"
export type PhoneChatAgent = { providerKind: ProviderKind; agentId?: string; label: string }
export type PhoneFolder = { entries: { name: string; path: string; kind: "file" | "folder" }[]; truncated?: boolean }
export type PhoneFile = { path: string; content: string; truncated?: boolean }
export type PhoneScratchpad = { id: string; name: string; updatedAt: number }

/** Side rows share the cursor with roots. Only roots appear in the inbox. A delegated chat's row comes with its own frames. */
export type PhoneChat = {
  id: string; title: string; projectId: string; computerId: string
  parentId?: string
  /** Set on a chat another agent started. It keeps its computer and folder. */
  delegated?: boolean
  /** Name of the folder the chat works in. */
  folder: string
  status: PhoneChatStatus
  /** What the chat needs, such as "Review permission". Set only with the attention status. */
  action?: string
  pinned: boolean
  updatedAt: number
  /** Start of the current turn, set while the chat works or needs an answer. */
  startedAt?: number
  /** How the latest turn ended, when it did not finish normally. */
  ended?: "failed" | "stopped"
  preview?: string
  branch?: string
  inWorktree?: boolean
  worktrees?: number
  agents?: PhoneChatAgent[]
  pullRequests?: string[]
  modelId?: string
  mode?: Mode
  permission?: ChatPermission
  agentMode?: string
  reasoningEffort?: string
  providerKind?: ProviderKind
  agentId?: string
}

/** A position in one hub process's history. A sequence means nothing without the stream it came from. */
export type PhoneCursor = { stream: string; sequence: number }
export type PhoneInbox = { cursor: PhoneCursor; computers: PhoneComputer[]; projects: PhoneProject[]; chats: PhoneChat[]; models?: PhoneModel[]; defaultModel?: string; sidebarLayout?: SidebarRowLayout
  /** A desktop window is connected. The phone suppresses chat alerts. */
  computerActive?: boolean }
/** Settled turns, oldest first. Long tool output arrives shortened. `before` loads the previous page. */
export type PhoneTurnPage = { turns: SavedTurn[]; before: string | null }
export type PhoneChangeFile = {
  path: string
  status?: "modified" | "added" | "deleted" | "renamed" | "untracked"
  additions?: number
  deletions?: number
  patch?: string
  truncated?: boolean
}
export type PhoneChatChanges = {
  /** A copied transcript can outlive the checkout that produced it. */
  computerId?: string
  folder?: string
  branch?: string
  inWorktree?: boolean
  files: PhoneChangeFile[]
  source: "turn" | "git"
  error?: string
}
/** The card for one delegated request. Opening it shows the child as a normal chat. */
export type PhoneDelegation = {
  id: string
  parentRunId: string
  childChatId: string
  /** The start of the request, on one line. */
  title: string
  computerId: string
  /** Set when the task runs on another computer than the turn that started it. */
  elsewhere?: boolean
  folder: string
  branch?: string
  providerKind?: ProviderKind
  agentId?: string
  modelId?: string
  reasoningEffort?: string
  /** Named only when the task does not run in Auto. */
  permission?: string
  state: RunState | "queued" | "preparing"
  /** The child waits for an approval or an answer. */
  asking?: boolean
  continuation?: "ready" | "held" | "sent" | "discarded" | "stopped"
  error?: string
  additions?: number
  deletions?: number
  startedAt?: number
  finishedAt?: number
}
export type PhoneMentionItem = {
  kind: "file" | "folder" | "app" | "scratchpad" | "skill" | "command"
  label: string
  detail: string
  token: string
  group?: string
  hint?: string
  path?: string
  change?: string
  folder?: { hostId: string; directory: string; path: string }
}
export type PhoneMentionResult = { items: PhoneMentionItem[]; partial?: boolean }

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
  /** Computers, projects, models, sidebar layout, and computer use are present only when they changed. */
  | { type: "changes"; cursor: PhoneCursor; chats: PhoneChat[]; removed: string[]; computers?: PhoneComputer[]; projects?: PhoneProject[]; models?: PhoneModel[]; defaultModel?: string; sidebarLayout?: SidebarRowLayout; computerActive?: boolean }
  /**
   * The open chat's live state. Frame 1 follows each `chat` message and carries the latest run whole, even when settled.
   * Later frames carry the runs that changed, as deltas readable with RunStream. Approvals and queued are always complete.
   */
  | { type: "chat"; chatId: string; frame: number; runs: (RunView | RunDelta)[]; approvals: Approval[]; queued: QueuedRun[]; canReplace?: boolean; delegations?: PhoneDelegation[]; chat?: PhoneChat }
  | { type: "pong"; id: number }
  | { type: "heartbeat" }

export type PhoneTurnSettings = {
  computerId?: string
  modelId?: string
  mode?: Mode
  permission?: ChatPermission
  agentMode?: string
  reasoningEffort?: string
}

/**
 * Every command carries an ID the phone creates once and keeps across retries. The hub records the outcome under that ID
 * before replying, so a repeat returns the first receipt and never acts twice. Reusing an ID for other content is an error.
 * The run or queued message a `send` or `start` creates has the command's ID, so the phone can match it to its own message.
 */
export type PhoneCommand = { id: string } & (
  /** Runs on the chat's saved route, or queues behind its current work. */
  | ({ kind: "send"; chatId: string; prompt: string; attachments?: ChatAttachment[]; createdAt: number } & PhoneTurnSettings)
  /** Creates the chat under the phone's `chatId` with the project's defaults (or selected settings), then sends the prompt. */
  | ({ kind: "start"; chatId: string; parentId?: string; projectId: string; computerId: string; prompt: string; attachments?: ChatAttachment[]; createdAt: number } & Omit<PhoneTurnSettings, "computerId">)
  /** Live only, when the followed chat advertises canReplace. Omit prompt to retry with the saved text. */
  | { kind: "replace"; chatId: string; turnId: string; prompt?: string }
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
