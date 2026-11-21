import type { Mode } from "./runner.js"
export type AssignmentState = "queued" | "preparing" | "running" | "cancelling" | "review" | "integrating" | "integrated" | "cancelled" | "failed" | "uncertain"
export type AssignmentInput = { id: string; threadId: string; leadId: string; workerId: string; prompt: string; mode: Mode }
export type Assignment = AssignmentInput & { state: AssignmentState; directory: string; workspace?: string; base?: string; tree?: string; patch?: string; summary?: string; error?: string; createdAt: number }
export type TeamAccess = {
  list(threadId: string): Promise<Assignment[]>
  assign(input: AssignmentInput): Promise<Assignment[]>
  action(id: string, action: "cancel" | "review" | "integrate" | "reconcile"): Promise<{ assignments: Assignment[]; patch?: string }>
}
