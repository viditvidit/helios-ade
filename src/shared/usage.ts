import type { ProviderKind } from "./runtime.js"

export type UsageLimit = {
  id: string
  label: string
  group?: string
  remaining: number
  resetsAt?: number
}
export type UsageAccount = {
  id: string
  name: string
  provider: ProviderKind
  computer: string
  accountKey?: string
  checkedAt?: number
  resetDate?: string
  details?: { label: string; value: string }[]
  status: "usage-auth" | "read-error" | "checking" | "ready" | "dashboard" | "not-reported" | "included-unavailable" | "sign-in" | "update-required" | "unavailable"
  limits: UsageLimit[]
}

export type UsageSnapshot = { historyVersion?: number; accounts?: UsageAccount[]; checkedAt?: number; refreshing: boolean; error?: string }

export type CursorUsageLogin = { state: "pending" | "connected" | "ended" | "failed"; attemptId?: string; url?: string; error?: string }
export type CursorUsageAction = (id: string, action: "start" | "status" | "cancel", attemptId?: string) => Promise<CursorUsageLogin>

export interface UsageSource {
  history: () => Promise<UsageRun[]>
  getSnapshot: () => UsageSnapshot
  subscribe: (listener: () => void) => () => void
  refreshAccount: (id: string) => void
  cursorLogin: CursorUsageAction
  refresh: () => void
  refreshStale: () => void
}

/** Input includes cache reads and writes. Output already includes reasoning. */
export type TokenCounts = { input: number; output: number; cached: number; written: number }
export type UsageRun = {
  finishedAt: number
  threadId: string
  provider: ProviderKind
  account: string
  accountKey: string
  computerId: string
  computer: string
  tokens?: TokenCounts
  estimatedUsd?: number
}
