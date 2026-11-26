import type { SavedThread } from "./hub.js"
import type { RunState } from "./runtime.js"

export const delegationContinuationId = (id: string) => `${id}-result`

export type DelegationInput = {
  id: string
  threadId: string
  prompt: string
  computerId?: string
  projectFolder?: string
  modelId?: string
  reasoningEffort?: string
  mode?: "plan" | "build"
  worktree?: boolean
}

export type DelegationView = {
  id: string
  parentThreadId: string
  parentRunId: string
  prompt?: string
  finishedAt?: number
  projectDirectory: string
  child: SavedThread
  computerId: string
  directory: string
  worktree: boolean
  base?: string
  state: RunState | "queued" | "preparing"
  error?: string
  result?: string
  continuation?: "ready" | "held" | "sent" | "discarded"
  continuationError?: string
}

export type DelegationAction = "stop" | "reconcile" | "resume" | "discard"
export type DelegationAccess = {
  views: () => DelegationView[]
  run: (task: DelegationView) => import("./runtime.js").RunView | undefined
  action: (id: string, action: DelegationAction) => Promise<unknown>
}
