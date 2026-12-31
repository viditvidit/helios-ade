import type { ChatAttachment } from "./chatAttachments.js"
import type { SaveScratchpadInput, Scratchpad, ScratchpadMention } from "./scratchpads.js"

export type Mode = "plan" | "build"
export const chatPermissions = ["workspace-auto", "ask", "auto-review", "auto", "full"] as const
export type ChatPermission = typeof chatPermissions[number]

export type Model = { id: string; name: string; provider?: string; providerKind?: import("./runtime.js").ProviderKind; agentId?: string; capabilities?: import("./runtime.js").ProviderCapabilities; reasoningEfforts?: readonly string[]; reasoningEffortLabels?: Record<string, string>; defaultReasoningEffort?: string; supportsFast?: boolean; defaultFast?: boolean }
export type AcpModelOptions = Pick<Model, "capabilities" | "reasoningEfforts" | "reasoningEffortLabels" | "defaultReasoningEffort">
export type Skill = { name: string; description: string }
export type AppMention = { slug: string; name: string; accounts: string[]; defaultAccount?: string }
export type ChatOperation = { kind: "compact" | "goal" } | { kind: "review"; baseBranch?: string }
export type ComposerOperation = ChatOperation | { kind: "fresh" }
export type SendPrompt = (prompt: string, mode?: Mode, operation?: ComposerOperation, keepDraft?: boolean, attachments?: ChatAttachment[], resumeOf?: string, temporary?: boolean, background?: boolean) => Promise<void>
export type SendCompare = (prompt: string, modelIds: string[], attachments?: ChatAttachment[]) => Promise<void>

export function resolveReasoningEffort(model?: Model, preferred?: string) {
  return preferred && model?.reasoningEfforts?.includes(preferred) ? preferred : model?.defaultReasoningEffort
}

export function modelTurnSettings(model: Model | undefined, selection: { reasoningEffort?: string; fast?: boolean }) {
  const serviceTier: "priority" | "default" | undefined = model?.supportsFast && selection.fast !== undefined
    ? (selection.fast ? "priority" : "default") : undefined
  const reasoningEffort = model?.providerKind === "acp"
    ? model.reasoningEfforts?.includes(selection.reasoningEffort ?? "") ? selection.reasoningEffort : undefined
    : resolveReasoningEffort(model, selection.reasoningEffort)
  return { reasoningEffort, serviceTier }
}

export type Change = {
  file: string
  patch: string
  status: "added" | "modified" | "deleted"
  additions: number
  deletions: number
}

export type TurnFileChange = { path: string; additions?: number; deletions?: number; patch?: { runId: string; hash: string } }

export const toolActionKinds = ["read", "edit", "delete", "move", "execute", "list", "search", "fetch"] as const
export type ToolAction = { kind: typeof toolActionKinds[number]; targets: string[] }
export type ToolPart = { type: "tool"; name: string; status: string; output: string; activity?: string; editedPaths?: string[]; toolCallId?: string; locations?: string[]; action?: ToolAction
  /** Set on a transcript page that sent only the start and end of this output; read the full text from the hub. */
  outputOmitted?: { turnId: string; position: number; length: number } }

export type TranscriptPart =
  | { type: "text"; text: string; phase?: "commentary" | "reasoning" }
  | ToolPart

export type RunnerUpdate = TranscriptPart | { type: "changes"; files: Change[] } | { type: "turn"; turn: import("./hub.js").SavedTurn }

export interface WorkspaceRunner {
  /** Pages of hub-owned turns, ordered from oldest to newest within each page. */
  readToolOutput?: (threadId: string, turnId: string, position: number) => Promise<string>
  readThreadPage?: (threadId: string, before?: string, signal?: AbortSignal, limit?: number) => Promise<{ turns: import("./hub.js").SavedTurn[]; before: string | null }>
  forgetThreadHistory?: (threadId: string) => void
  /** Drops the stored turn of settled runs in unloaded chats; their transcripts reload from hub history. */
  releaseRunTurns?: (threadIds: Iterable<string>) => import("./runtime.js").RunView[] | undefined
  canUnloadThreadHistory?: (threadId: string, turns: import("./hub.js").SavedTurn[]) => boolean
  writePullRequest?: (modelId: string, evidence: string) => Promise<{ title: string; body: string }>
  checkoutInUse?: (computerId: string, directory: string) => boolean
  usage?: import("./usage.js").UsageSource
  lastCheckout?: (threadId: string, computerId: string, folders: readonly string[]) => string | undefined
  /** The chat's own Git worktree, when it started in one. */
  runSetup?: (threadId: string) => Promise<void>
  chatWorktree?: (threadId: string) => import("./runtime.js").ChatWorktreeView | undefined
  removeChatWorktree?: (threadId: string, terminals: string[]) => Promise<void>
  recentFileChanges?: (threadId: string) => import("./projectReference.js").ProjectReference[]
  resolvePreview?: (projectId: string, route: import("./previewPorts.js").PreviewRoute) => Promise<string>
  previewRunRoot?: (chatId: string, runId: string) => { computerId: string; directory: string } | undefined
  /** Reads a PR, issue, or commit through the GitHub CLI login on the checkout's computer. */
  readGitHub?: (request: import("./github.js").GitHubRequest, signal?: AbortSignal) => Promise<import("./github.js").GitHubView | import("./github.js").GitHubPage<import("./github.js").GitHubFile> | import("./github.js").GitHubImage>
  lastChatRun?: (id: string) => { hostId?: string; access?: import("./hosts.js").WorkspaceAccess; device: string; directory?: string; branch?: string; model?: string; agentId?: string; reasoningEffort?: string; provider?: import("./runtime.js").ProviderKind } | undefined
  remoteExecutionHost?: (directory: string, threadId: string, participantId?: string, modelId?: string, computer?: import("./hosts.js").WorkspaceComputer) => string | undefined
  computerName?: (id: string) => string | undefined
  computers?: (projectId: string, checkHostId?: string) => Promise<import("./hosts.js").WorkspaceComputer[]>
  probeHost?: (hostId: string) => Promise<void>
  contextFor?: (threadId: string, model: Model, participantId?: string, computer?: import("./hosts.js").WorkspaceComputer) => import("./runtime.js").RunView | undefined
  commandsFor?: (directory: string, threadId: string, modelId: string, participantId?: string, computer?: import("./hosts.js").WorkspaceComputer) => import("./runtime.js").AgentCommand[] | undefined
  acpModelOptions?: (modelId: string) => Promise<AcpModelOptions>
  refreshModels?: (accountId?: string) => Promise<void>
  computerFor?: (directory: string, threadId: string, participantId?: string, modelId?: string) => Promise<import("./hosts.js").WorkspaceComputer>
  workspaceFor?: (threadId: string, participantId?: string, modelId?: string, computer?: import("./hosts.js").WorkspaceComputer) => import("./hosts.js").WorkspaceAccess
  delegations?: import("./delegation.js").DelegationAccess
  chatMoves?: import("./chatMove.js").ChatMoveAccess
  simulator?: import("./simulator.js").SimulatorClient
  simulatorBinding?: (threadId: string) => import("./simulator.js").SimulatorChatBinding | undefined
  /** Moves added native chats into the sidebar. */
  showImported?: (threadIds: string[]) => Promise<void>
  resumeSource?: (threadId: string, modelId?: string) => Promise<import("./imports.js").SourceContinuation>
  subscribe?: (listener: (runs: import("./runtime.js").RunView[]) => void) => () => void
  queueFollowUp?: (id: string, runId: string, prompt: string, settings?: import("./runtime.js").QueuedTurnSettings, attachments?: import("./chatAttachments.js").ChatAttachment[]) => Promise<void>
  steer?: (request: import("./runtime.js").SteerRequest) => Promise<void>
  stop?: (threadId: string) => Promise<void>
  skills?: (threadId: string, modelId: string, computerId?: string, projectFolder?: string, projectId?: string, native?: boolean) => Promise<Skill[]>
  /** Connected apps enabled for a project, offered as `@app:` mentions. */
  apps?: (projectId: string) => Promise<AppMention[]>
  /** Saved per-project scratchpads for workbench listing and `@scratchpad:` mentions. */
  scratchpads?: (projectId: string) => Promise<Scratchpad[]>
  scratchpadMentions?: (projectId: string) => Promise<ScratchpadMention[]>
  saveScratchpad?: (input: SaveScratchpadInput) => Promise<Scratchpad>
  deleteScratchpad?: (projectId: string, id: string) => Promise<void>
  uploadAttachment?: (file: Blob, name: string, mimeType: ChatAttachment["mimeType"]) => Promise<ChatAttachment>
  readAttachment?: (hash: string, signal?: AbortSignal) => Promise<Blob>
  readTurnPatch?: (runId: string, hash: string) => Promise<string>
  modelCatalogReady?: boolean
  models?: readonly Model[]
  run(
    request: { freshSession?: true; worktree?: boolean; mentionedChatIds?: string[]; computerId?: string; projectFolder?: string; directory: string; sessionId: string; participantId?: string; turnId?: string; replacesTurnId?: string; resumeOf?: string; prompt: string; mode: Mode; modelId?: string; reasoningEffort?: string; agentMode?: string; permission?: ChatPermission; attachments?: ChatAttachment[]; fast?: boolean; operation?: ChatOperation },
    options: { signal: AbortSignal; onUpdate: (update: RunnerUpdate) => void },
  ): Promise<void>
}
