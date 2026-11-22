export type Mode = "plan" | "build"

export type Model = { id: string; name: string; provider?: string; providerKind?: import("./runtime.js").ProviderKind; capabilities?: import("./runtime.js").ProviderCapabilities; reasoningEfforts?: readonly string[]; defaultReasoningEffort?: string; supportsFast?: boolean; defaultFast?: boolean }
export type Skill = { name: string; description: string }
export type ChatOperation = { kind: "compact" | "goal" } | { kind: "review"; baseBranch?: string }
export type SendPrompt = (prompt: string, mode?: Mode, operation?: ChatOperation, keepDraft?: boolean) => Promise<void>

export function resolveReasoningEffort(model?: Model, preferred?: string) {
  return preferred && model?.reasoningEfforts?.includes(preferred) ? preferred : model?.defaultReasoningEffort
}

export type Change = {
  file: string
  patch: string
  status: "added" | "modified" | "deleted"
  additions: number
  deletions: number
}

export type TranscriptPart =
  | { type: "text"; text: string; phase?: "commentary" | "reasoning" }
  | { type: "tool"; name: string; status: string; output: string; activity?: string }

export type RunnerUpdate = TranscriptPart | { type: "changes"; files: Change[] } | { type: "turn"; turn: import("./hub.js").SavedTurn }

export interface WorkspaceRunner {
  remoteExecutionHost?: (directory: string, threadId: string, participantId?: string, modelId?: string, computer?: import("./hosts.js").WorkspaceComputer) => string | undefined
  computerName?: (id: string) => string | undefined
  computers?: (directory: string) => Promise<import("./hosts.js").WorkspaceComputer[]>
  commandsFor?: (directory: string, threadId: string, modelId: string, participantId?: string, computer?: import("./hosts.js").WorkspaceComputer) => import("./runtime.js").AgentCommand[] | undefined
  computerFor?: (directory: string, threadId: string, participantId?: string, modelId?: string) => Promise<import("./hosts.js").WorkspaceComputer>
  workspaceFor?: (threadId: string, participantId?: string, modelId?: string, computer?: import("./hosts.js").WorkspaceComputer) => import("./hosts.js").WorkspaceAccess
  delegations?: import("./delegation.js").DelegationAccess
  team?: import("./team.js").TeamAccess
  resumeSource?: (threadId: string, modelId?: string) => Promise<import("./imports.js").SourceContinuation>
  subscribe?: (listener: (runs: import("./runtime.js").RunView[]) => void) => () => void
  queueFollowUp?: (id: string, runId: string, prompt: string) => Promise<void>
  steer?: (request: import("./runtime.js").SteerRequest) => Promise<void>
  stop?: (threadId: string) => Promise<void>
  skills?: (threadId: string, modelId: string, computerId?: string, projectFolder?: string) => Promise<Skill[]>
  modelCatalogReady?: boolean
  models?: readonly Model[]
  run(
    request: { computerId?: string; projectFolder?: string; directory: string; sessionId: string; participantId?: string; turnId?: string; prompt: string; mode: Mode; modelId?: string; reasoningEffort?: string; agentMode?: string; fast?: boolean; operation?: ChatOperation },
    options: { signal: AbortSignal; onUpdate: (update: RunnerUpdate) => void },
  ): Promise<void>
}
