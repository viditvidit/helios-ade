import { createContext } from "react"
import type { Approval } from "@/shared/runtime"

export type ApprovalActivity = { approval: Approval; sending: boolean }
export const PendingApprovals = createContext<ReadonlyMap<string, ApprovalActivity>>(new Map())
