import type { DeviceKind } from "./devices.js"
import type { Mode, Model, TranscriptPart } from "./runner.js"
import type { SavedTurn } from "./hub.js"

export type ProviderKind = "codex" | "cursor" | "antigravity"
export type AgentMode = { id: string; name: string }
export type AgentCommand = { name: string; description: string }
export type ProviderCapabilities = { modes: AgentMode[]; commands?: AgentCommand[]; steer?: boolean; images?: boolean; audio?: boolean; embeddedContext?: boolean }
export type SteerRequest = { id: string; runId: string; prompt: string }
export type RunSteer = { id: string; prompt: string; state: "sending" | "accepted" | "uncertain" }
export type ApprovalAnswer = { id: string; decision?: string; answers?: Record<string, { answers: string[] }> }

export type RunRequest = { id: string; threadId: string; computerId?: string; participantId?: string; directory: string; prompt: string; mode: Mode; modelId: string; reasoningEffort?: string; agentMode?: string }
export type RunState = "starting" | "running" | "completed" | "interrupted" | "failed" | "uncertain"
export type RunView = { runtimeHostId?: string; hostId?: string; executionDirectory?: string; assignmentId?: string; participantId?: string; participantName?: string; contextStatus?: "preparing" | "ready" | "delivered"; id: string; threadId: string; accountId: string; nativeThreadId?: string; nativeTurnId?: string; state: RunState; turn: SavedTurn; sequence: number }
export type Approval = { participantId?: string; participantName?: string; id: string; runId: string; threadId: string; method: string; details: string; providerKind?: ProviderKind; options?: { id: string; label: string }[]; questions?: { id: string; question: string; isSecret?: boolean; multiple?: boolean; options?: { id?: string; label: string; description?: string }[] | null }[] }
export type RuntimeView = { runs: RunView[]; approvals: Approval[] }
export type AccountView = { providerKind?: ProviderKind; capabilities?: ProviderCapabilities; binary?: string; authMethod?: string; cloudProject?: string; cloudLocation?: string; keySaved?: boolean; hostId?: string; hostName?: string; id: string; name: string; home: string; source: "detected" | "managed"; identity?: string; plan?: string; error?: string }
export const CATALOG_VERSION = 3
export type Catalog = { deviceKind?: DeviceKind; version?: number; removedAccounts?: AccountView[]; accounts: AccountView[]; models: Model[]; detection?: { binary: string; error?: string; homeFound: boolean } }
export const activeRun = (state: RunState) => state === "starting" || state === "running" || state === "uncertain"
export type NativeItem = { id: string; type: string; text?: string; phase?: string; summary?: string[]; command?: string; status?: string; aggregatedOutput?: string; tool?: string; result?: unknown; changes?: unknown }
export const proposedPlanText = (markdown: string) => `<proposed_plan>\n${markdown}\n</proposed_plan>`

function itemPart(item: NativeItem): TranscriptPart | undefined {
  if (item.type === "agentMessage") return { type: "text", text: item.text ?? "", ...(item.phase === "commentary" ? { phase: "commentary" } : {}) }
  if (item.type === "plan" && typeof item.text === "string" && item.text.trim()) return { type: "text", text: proposedPlanText(item.text) }
  if (item.type === "reasoning" && Array.isArray(item.summary)) return { type: "text", text: item.summary.filter(s => typeof s === "string").join("\n\n"), phase: "reasoning" }
  if (["commandExecution", "fileChange", "mcpToolCall", "webSearch", "dynamicToolCall"].includes(item.type)) return {
    type: "tool", name: item.command ?? item.tool ?? item.type, status: item.status ?? "completed",
    output: item.aggregatedOutput ?? (item.result !== undefined ? JSON.stringify(item.result) : item.changes !== undefined ? JSON.stringify(item.changes) : ""),
  }
}

export function itemParts(items: NativeItem[]): TranscriptPart[] {
  return items.flatMap(item => {
    const part = itemPart(item)
    return part ? [part] : []
  })
}
