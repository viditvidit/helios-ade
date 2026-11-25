import type { DeviceKind } from "./devices.js"
import type { ChatOperation, CodexPermission, Mode, Model, TranscriptPart } from "./runner.js"
import type { ChatAttachment } from "./chatAttachments.js"
import type { SavedTurn } from "./hub.js"

export type ProviderKind = "codex" | "cursor" | "antigravity"
export function participantLabel(name?: string, provider?: ProviderKind) {
  const label = provider === "cursor" ? "Cursor" : provider === "antigravity" ? "Antigravity" : "Codex"
  // Older ACP turns used the automatically assigned Codex label.
  return !name ? label : label !== "Codex" ? name.replace(/^Codex(?= *(?:[2-9]|[1-9]\d+)?$)/, label) : name
}

export type AgentMode = { id: string; name: string }
export type AgentCommand = { name: string; description: string }
export const antigravityPlanCommand = { name: "plan", description: "Draft an implementation plan with Antigravity" } satisfies AgentCommand
export type ProviderCapabilities = { autoReview?: boolean; readOnlyPlan?: boolean; nativeChatOperations?: boolean; skills?: boolean; modes: AgentMode[]; commands?: AgentCommand[]; steer?: boolean; images?: boolean; audio?: boolean; embeddedContext?: boolean }
export type SteerRequest = { id: string; runId: string; prompt: string }
export type RunSteer = { id: string; prompt: string; state: "sending" | "accepted" | "uncertain"; position?: { part: number; offset: number } }

export function steerPosition(parts: TranscriptPart[]): NonNullable<RunSteer["position"]> {
  const last = parts.at(-1)
  return last?.type === "text" ? { part: parts.length - 1, offset: last.text.length } : { part: parts.length, offset: 0 }
}
export type ApprovalAnswer = { id: string; decision?: string; answers?: Record<string, { answers: string[] }> }
export const codexPermissionRequest = "item/permissions/requestApproval"
export const cursorPlanRequest = "cursor/create_plan"

export type RunRequest = { id: string; replacesTurnId?: string; resumeOf?: string; threadId: string; computerId?: string; projectFolder?: string; participantId?: string; directory: string; prompt: string; mode: Mode; modelId: string; reasoningEffort?: string; agentMode?: string; permission?: CodexPermission; attachments?: ChatAttachment[]; serviceTier?: "priority" | "default"; operation?: ChatOperation }
export type RunState = "starting" | "running" | "completed" | "interrupted" | "failed" | "uncertain"
export type RunView = { projectDirectory?: string; modelId?: string; branch?: string; runtimeHostId?: string; hostId?: string; executionDirectory?: string; assignmentId?: string; sideChat?: true; participantId?: string; participantName?: string; contextStatus?: "preparing" | "ready" | "delivered"; id: string; threadId: string; accountId: string; nativeThreadId?: string; nativeTurnId?: string; agentMode?: string; state: RunState; stoppedBeforeDispatch?: true; turn: SavedTurn; sequence: number }
export type Approval = { participantId?: string; participantName?: string; id: string; runId: string; threadId: string; method: string; details: string; providerKind?: ProviderKind; options?: { id: string; label: string }[]; questions?: { id: string; question: string; isSecret?: boolean; multiple?: boolean; options?: { id?: string; label: string; description?: string }[] | null }[] }
export type QueuedRun = { id: string; threadId: string; prompt: string; state: "waiting" | "ready" | "held"; reason?: string; steerRunId?: string }
export type QueuedRunAction = { id: string; action: "resume" | "discard" } | { id: string; action: "edit"; prompt: string } | { id: string; action: "steer"; runId: string }
export type RuntimeView = { runs: RunView[]; approvals: Approval[]; queued?: QueuedRun[]; delegations?: import("./delegation.js").DelegationView[] }
export type AgentLogin = { verificationUrl?: string; userCode?: string; needsCode?: boolean; loopback?: boolean }
export type LoginStatus = { state: "pending" | "connected" | "ended" }

export type AccountView = { providerKind?: ProviderKind; capabilities?: ProviderCapabilities; binary?: string; authMethod?: string; cloudProject?: string; cloudLocation?: string; keySaved?: boolean; hostId?: string; hostName?: string; id: string; name: string; home: string; source: "detected" | "managed"; identity?: string; usageAccountKey?: string; authRequired?: boolean; plan?: string; error?: string }
export const CATALOG_VERSION = 12
export type Catalog = { deviceKind?: DeviceKind; version?: number; removedAccounts?: AccountView[]; accounts: AccountView[]; models: Model[]; detection?: { binary: string; codexVersion?: string; codexUpdate?: string; antigravity?: boolean; error?: string; homeFound: boolean } }
export const activeRun = (state: RunState) => state === "starting" || state === "running" || state === "uncertain"
export function delegationHoldsChat(task: Pick<import("./delegation.js").DelegationView, "state" | "continuation">) {
  return task.state === "queued" || task.state === "preparing" || activeRun(task.state) || task.continuation === "ready" || task.continuation === "held"
}

export type NativeItem = { editedPaths?: string[]; childAgent?: boolean; backgroundWork?: boolean; agentsStates?: unknown; id: string; type: string; text?: string; phase?: string; summary?: string[]; command?: string; status?: string; exitCode?: number | null; aggregatedOutput?: string | null; error?: { message: string } | null; tool?: string; result?: unknown; changes?: unknown; arguments?: unknown; query?: string; review?: string; commandActions?: { type: string; name?: string; query?: string | null }[] }
export const proposedPlanTag = /<proposed_plan>([\s\S]*?)<\/proposed_plan>/g
export const proposedPlanText = (markdown: string) => `<proposed_plan>\n${markdown}\n</proposed_plan>`

function activityTitle(item: NativeItem): string {
  if (item.type === "commandExecution") {
    const action = item.commandActions?.find(action => action.type !== "unknown")
    if (action?.type === "read") return action.name ? `Reading ${action.name}` : "Reading files…"
    if (action?.type === "listFiles") return "Listing files…"
    if (action?.type === "search") return action.query ? `Searching for “${action.query}”` : "Searching files…"
    return "Running a command…"
  }
  if (item.type === "fileChange") return "Applying file changes…"
  if (item.type === "webSearch") return item.query ? `Searching the web for “${item.query}”` : "Searching the web…"
  if (item.arguments && typeof item.arguments === "object") {
    const args = item.arguments as Record<string, unknown>
    const title = [args.title, args.description].find(value => typeof value === "string" && value.trim())
    if (typeof title === "string") return title.trim().split("\n", 1)[0]
  }
  return item.tool ? `Running ${item.tool.replaceAll("_", " ")}…` : "Calling a tool…"
}

function itemPart(item: NativeItem): TranscriptPart | undefined {
  if (item.type === "exitedReviewMode" && item.status === "completed" && item.review) return { type: "text", text: item.review }
  if (item.type === "contextCompaction") return item.status === "inProgress"
    ? { type: "tool", name: "Context compaction", status: item.status, output: "", activity: "Compacting context…" }
    : { type: "text", text: "Context compacted." }
  if (item.type === "collabAgentToolCall") return {
    type: "tool", name: item.tool ? `Codex subagent · ${item.tool}` : "Codex subagent", status: item.status ?? "",
    output: item.agentsStates ? JSON.stringify(item.agentsStates, null, 2) : "",
  }
  if (item.type === "agentMessage") return { type: "text", text: item.text ?? "", ...(item.phase === "commentary" ? { phase: "commentary" } : {}) }
  if (item.type === "plan" && typeof item.text === "string" && item.text.trim()) return { type: "text", text: proposedPlanText(item.text) }
  if (item.type === "reasoning" && Array.isArray(item.summary)) return { type: "text", text: item.summary.filter(s => typeof s === "string").join("\n\n"), phase: "reasoning" }
  if (item.type === "commandExecution" && typeof item.exitCode === "number") return {
    type: "tool", name: item.command ?? "Command", status: item.exitCode !== 0 ? "failed" : item.status ?? "completed",
    output: [`Exit code ${item.exitCode}`, item.aggregatedOutput].filter(Boolean).join("\n"),
  }
  if (["approval", "commandExecution", "fileChange", "mcpToolCall", "webSearch", "dynamicToolCall"].includes(item.type)) return {
    type: "tool", name: item.command ?? item.tool ?? item.type, status: item.status ?? "completed",
    output: item.aggregatedOutput ?? item.error?.message ?? (item.result != null ? JSON.stringify(item.result) : item.changes !== undefined ? JSON.stringify(item.changes) : ""),
    ...(item.editedPaths?.length ? { editedPaths: item.editedPaths } : {}),
    ...(item.status === "inProgress" ? { activity: activityTitle(item) } : {}),
  }
}

export function itemParts(items: NativeItem[]): TranscriptPart[] {
  return items.flatMap(item => {
    const part = itemPart(item)
    return part ? [part] : []
  })
}
