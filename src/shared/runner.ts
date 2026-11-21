export type Mode = "plan" | "build"

export type Model = { id: string; name: string; provider?: string; providerKind?: import("./runtime.js").ProviderKind; capabilities?: import("./runtime.js").ProviderCapabilities; reasoningEfforts?: readonly string[]; defaultReasoningEffort?: string }

export type Change = {
  file: string
  patch: string
  status: "added" | "modified" | "deleted"
  additions: number
  deletions: number
}

export type TranscriptPart =
  | { type: "text"; text: string; phase?: "commentary" | "reasoning" }
  | { type: "tool"; name: string; status: string; output: string }

export type RunnerUpdate = TranscriptPart | { type: "changes"; files: Change[] } | { type: "turn"; turn: import("./hub.js").SavedTurn }

export interface WorkspaceRunner {
  remoteExecutionHost?: (directory: string, threadId: string, participantId?: string, modelId?: string, computer?: import("./hosts.js").WorkspaceComputer) => string | undefined
  computers?: (directory: string) => Promise<import("./hosts.js").WorkspaceComputer[]>
  workspaceFor?: (threadId: string, participantId?: string, modelId?: string, computer?: import("./hosts.js").WorkspaceComputer) => import("./hosts.js").WorkspaceAccess
  team?: import("./team.js").TeamAccess
  participants?: import("./participants.js").ParticipantAccess
  subscribe?: (listener: (runs: import("./runtime.js").RunView[]) => void) => () => void
  steer?: (request: import("./runtime.js").SteerRequest) => Promise<void>
  stop?: (threadId: string) => Promise<void>
  models?: readonly Model[]
  run(
    request: { computerId?: string; directory: string; sessionId: string; participantId?: string; turnId?: string; prompt: string; mode: Mode; modelId?: string; reasoningEffort?: string; agentMode?: string },
    options: { signal: AbortSignal; onUpdate: (update: RunnerUpdate) => void },
  ): Promise<void>
}
