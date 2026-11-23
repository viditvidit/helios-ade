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
  status: "checking" | "ready" | "dashboard" | "not-reported" | "sign-in" | "update-required" | "unavailable"
  limits: UsageLimit[]
}

export type UsageSnapshot = { accounts?: UsageAccount[]; checkedAt?: number; refreshing: boolean; error?: string }

export interface UsageSource {
  getSnapshot: () => UsageSnapshot
  subscribe: (listener: () => void) => () => void
  refresh: () => void
}
