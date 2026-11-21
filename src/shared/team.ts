import type { Mode } from "./runner.js"
export type AssignmentState = "queued" | "preparing" | "running" | "cancelling" | "review" | "integrating" | "integrated" | "cancelled" | "failed" | "uncertain"
export type AssignmentInput = { id: string; threadId: string; leadId: string; workerId: string; prompt: string; mode: Mode; computerId?: string }
export type Assignment = AssignmentInput & { parentRunId?: string; runtimeHostId?: string; executionHostId?: string; deviceDirectory?: string; integrationHostId?: string; integrationDirectory?: string; senderId?: string; senderName?: string; rootId?: string; depth?: number; state: AssignmentState; directory: string; workspace?: string; base?: string; tree?: string; patch?: string; summary?: string; error?: string; createdAt: number }
export type TeamAccess = {
  list(threadId: string): Promise<Assignment[]>
  message(input: { id: string; threadId: string; recipientId: string; prompt: string }): Promise<Assignment[]>
  assign(input: AssignmentInput): Promise<Assignment[]>
  action(id: string, action: "cancel" | "review" | "integrate" | "reconcile"): Promise<{ assignments: Assignment[]; patch?: string }>
}
