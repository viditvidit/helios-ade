import type { DeviceKind } from "./devices.js"
import type { ChatOperation, ChatPermission, Mode, Model, ToolAction, TranscriptPart } from "./runner.js"
import type { ChatAttachment } from "./chatAttachments.js"
import type { SavedTurn } from "./hub.js"

export type ProviderKind = "codex" | "cursor" | "antigravity" | "claude" | "acp"
export type AcpProviderKind = Exclude<ProviderKind, "codex">
export const isAcpKind = (kind: ProviderKind | undefined): kind is AcpProviderKind =>
  kind === "cursor" || kind === "antigravity" || kind === "claude" || kind === "acp"

export function turnPermission(model: Model | undefined, saved: ChatPermission = "workspace-auto"): ChatPermission {
  if (model?.providerKind === "acp") return "ask"
  if (saved === "workspace-auto" || saved === "ask") return saved
  if (isAcpKind(model?.providerKind) || (saved === "auto-review" && !model?.capabilities?.autoReview)) return "ask"
  return saved
}
export function participantLabel(name?: string, provider?: ProviderKind) {
  if (provider === "acp") return name || "ACP"
  const label = provider === "cursor" ? "Cursor" : provider === "antigravity" ? "Antigravity" : provider === "claude" ? "Claude Code" : "Codex"
  // Older ACP turns used the automatically assigned Codex label.
  return !name ? label : label !== "Codex" ? name.replace(/^Codex(?= *(?:[2-9]|[1-9]\d+)?$)/, label) : name
}

/** The agent name shown to people. The hub numbers further sessions of one agent in a chat ("Codex 2") only to keep participant identities unique. */
export function participantDisplayLabel(name?: string, provider?: ProviderKind) {
  return participantLabel(name, provider).replace(/^(Codex|Cursor|Antigravity|Claude Code) [1-9]\d*$/, "$1")
}

export type AgentMode = { id: string; name: string; description?: string }
export type AgentCommand = { name: string; description: string; hint?: string }
export const agentCommandName = /^[\w-](?:[\w.:-]{0,78}[\w-])?$/
export function leadingSlashCommand(prompt: string): { name: string; text: string } | undefined {
  const trimmed = prompt.trimStart()
  // Dotted or namespaced commands only dispatch natively when inserted by the picker (`/$`), so typed paths like `/a.b` stay normal prompts.
  const marked = /^\/\$([\w-](?:[\w.:-]{0,78}[\w-])?)(?=\s|$)/.exec(trimmed)
  if (marked) return { name: marked[1], text: "/" + trimmed.slice(2) }
  const plain = /^\/([\w-]{1,80})(?=\s|$)/.exec(trimmed)
  if (plain) return { name: plain[1], text: trimmed }
}
export const antigravityPlanCommand = { name: "plan", description: "Draft an implementation plan with Antigravity" } satisfies AgentCommand
export type ProviderCapabilities = { autoReview?: boolean; readOnlyPlan?: boolean; nativeChatOperations?: boolean; skills?: boolean; modes: AgentMode[]; currentMode?: string; commands?: AgentCommand[]; steer?: boolean; images?: boolean; audio?: boolean; embeddedContext?: boolean }
export type SteerRequest = { id: string; runId: string; prompt: string; attachments?: import("./chatAttachments.js").ChatAttachment[] }
export type RunSteer = { id: string; prompt: string; attachments?: import("./chatAttachments.js").ChatAttachment[]; state: "sending" | "accepted" | "uncertain"; position?: { part: number; offset: number } }

export function steerPosition(parts: TranscriptPart[]): NonNullable<RunSteer["position"]> {
  const last = parts.at(-1)
  return last?.type === "text" ? { part: parts.length - 1, offset: last.text.length } : { part: parts.length, offset: 0 }
}
export type ApprovalAnswer = { id: string; decision?: string; answers?: Record<string, { answers: string[] }> }
export const codexPermissionRequest = "item/permissions/requestApproval"
export const codexAsyncUserInputRequest = "codex/asyncUserInput"
export const cursorPlanRequest = "cursor/create_plan"

/** How strongly a turn asks the agent for generative UI components in its reply. */
export type VisualReplies = "off" | "auto" | "prefer"
export const visualRepliesModes: readonly VisualReplies[] = ["off", "auto", "prefer"]
export type RunRequest = { /** Written by an agent, so a leading slash is not a native command. */ delegated?: true; freshSession?: true; id: string; visualReplies?: VisualReplies; mentionedChatIds?: string[]; replacesTurnId?: string; resumeOf?: string; threadId: string; computerId?: string; projectFolder?: string; participantId?: string; directory: string; prompt: string; mode: Mode; modelId: string; reasoningEffort?: string; agentMode?: string; permission?: ChatPermission; attachments?: ChatAttachment[]; serviceTier?: "priority" | "default"; operation?: ChatOperation }
export type QueuedTurnSettings = Pick<RunRequest, "modelId" | "mode" | "agentMode" | "permission" | "reasoningEffort" | "serviceTier" | "projectFolder"> & { computerId: string }
type AgentSettings = Omit<QueuedTurnSettings, "computerId" | "projectFolder">
export function sameAgentSettings(a: AgentSettings, b: AgentSettings) {
  return a.modelId === b.modelId && a.mode === b.mode && (a.permission ?? "ask") === (b.permission ?? "ask") &&
    a.agentMode === b.agentMode && a.reasoningEffort === b.reasoningEffort && a.serviceTier === b.serviceTier
}
export type RunState = "starting" | "running" | "completed" | "interrupted" | "failed" | "uncertain"
/** A run as the hub holds it, with its whole turn. */
export type HubRunView = { contextUsage?: { usedTokens: number; maxTokens?: number; updatedAt?: number }; projectDirectory?: string; modelId?: string; branch?: string; runtimeHostId?: string; hostId?: string; executionDirectory?: string; workspaceRoots?: string[]; assignmentId?: string; sideChat?: true; participantId?: string; participantName?: string; contextStatus?: "preparing" | "ready" | "delivered"; id: string; threadId: string; accountId: string; nativeThreadId?: string; replacedNativeThreadId?: string; nativeTurnId?: string; agentMode?: string; state: RunState; stoppedBeforeDispatch?: true; turn: SavedTurn; sequence: number }
/** A run as the desktop receives it. A snapshot leaves out the turn of a settled run, since its transcript loads with the chat; unfinished runs and deltas keep it. The other fields carry what the desktop reads without the turn: `commands` only on the latest run of a native session, `fileChanges` only on completed runs. */
export type RunView = Omit<HubRunView, "turn"> & { replacesTurnId?: string; turn?: SavedTurn; providerKind?: ProviderKind; continuationOf?: string; finishedAt?: number; reasoningEffort?: string; fileChanges?: import("./runner.ts").TurnFileChange[]; commands?: AgentCommand[] }
export type Approval = { participantId?: string; participantName?: string; id: string; runId: string; threadId: string; method: string; details: string; providerKind?: ProviderKind; options?: { id: string; label: string }[]; questions?: { id: string; question: string; isSecret?: boolean; multiple?: boolean; allowsOther?: boolean; options?: { id?: string; label: string; description?: string }[] | null }[] }
export type QueuedRun = { id: string; threadId: string; prompt: string; attachments?: import("./chatAttachments.js").ChatAttachment[]; state: "waiting" | "ready" | "held"; reason?: string; unavailable?: boolean; steerRunId?: string }
export type QueuedRunAction = { id: string; action: "resume" | "discard" } | { id: string; action: "edit"; prompt: string } | { id: string; action: "steer"; runId: string }
/** A chat's own Git worktree, created from `checkout` on its first send. */
export type ChatWorktreeView = { threadId: string; computerId: string; checkout: string; directory: string; branch: string; base: string; state: "preparing" | "ready" | "uncertain"; error?: string }
export type HubRuntimeView = Omit<RuntimeView, "runs"> & { runs: HubRunView[] }
export type RuntimeView = { removedTrees?: import("./worktrees.js").RetainedTree[]; setups?: SetupView[]; runs: RunView[]; approvals: Approval[]; queued?: QueuedRun[]; delegations?: import("./delegation.js").DelegationView[]; delegationsVersion?: string; worktrees?: ChatWorktreeView[]; moves?: import("./chatMove.js").ChatMoveView[]; simulators?: import("./simulator.js").SimulatorChatBinding[] }
type CommandRef = { commandSet?: number }
export type RuntimeSnapshot = Omit<RuntimeView, "runs"> & {
  runs: (RunView & CommandRef & { turn?: SavedTurn & CommandRef })[]
  commandSets?: AgentCommand[][]
}
export type AgentLogin = { terminal?: boolean; verificationUrl?: string; userCode?: string; needsCode?: boolean; loopback?: boolean }
export type LoginStatus = { state: "pending" | "connected" | "ended" }

export type AcpAuthMethod = { id: string; name: string; type: "agent" | "terminal" | "env_var"; description?: string; envVarNames?: string[]; link?: string }
export type AccountView = { acpArgs?: string[]; registryId?: string; registryVersion?: string; acpAuthMethods?: AcpAuthMethod[]; providerKind?: ProviderKind; capabilities?: ProviderCapabilities; binary?: string; authMethod?: string; cloudProject?: string; cloudLocation?: string; keySaved?: boolean; hostId?: string; hostName?: string; id: string; name: string; home: string; source: "detected" | "managed"; identity?: string; usageAccountKey?: string; authRequired?: boolean; plan?: string; error?: string }
export const CATALOG_VERSION = 19
export type Catalog = { simulators?: boolean; deviceKind?: DeviceKind; version?: number; removedAccounts?: AccountView[]; accounts: AccountView[]; models: Model[]; detection?: { binary: string; codexVersion?: string; codexUpdate?: string; antigravity?: boolean; error?: string; homeFound: boolean } }
// Runtime updates replace the array. Share its admission-order index across the desktop and sidebar.
const threadIndexes = new WeakMap<RunView[], Map<string, RunView[]>>()
export function runsByThread(runs: RunView[]): ReadonlyMap<string, readonly RunView[]> {
  let index = threadIndexes.get(runs)
  if (!index) {
    index = new Map<string, RunView[]>()
    for (const run of runs) {
      const group = index.get(run.threadId)
      if (group) group.push(run)
      else index.set(run.threadId, [run])
    }
    threadIndexes.set(runs, index)
  }
  return index
}

export const activeRun = (state: RunState) => state === "starting" || state === "running" || state === "uncertain"
export function delegationHoldsChat(task: Pick<import("./delegation.js").DelegationView, "state" | "continuation">) {
  return task.state === "queued" || task.state === "preparing" || activeRun(task.state) || task.continuation === "ready" || task.continuation === "held"
}

export type AsyncUserInputQuestion = { title: string; options?: string[] | null }
export type NativeItem = { toolAction?: ToolAction; locations?: string[]; action?: { type: string; url?: string; query?: string; queries?: string[] }; editedPaths?: string[]; childAgent?: boolean; backgroundWork?: boolean; agentsStates?: unknown; id: string; type: string; text?: string; phase?: string; delivery?: string | null; questions?: AsyncUserInputQuestion[] | null; summary?: string[]; command?: string; status?: string; exitCode?: number | null; aggregatedOutput?: string | null; error?: { message: string } | null; tool?: string; result?: unknown; changes?: unknown; arguments?: unknown; query?: string; review?: string; commandActions?: { type: string; name?: string; path?: string | null; query?: string | null }[] }
export const proposedPlanTag = /<proposed_plan>([\s\S]*?)<\/proposed_plan>/g
export const proposedPlanText = (markdown: string) => `<proposed_plan>\n${markdown}\n</proposed_plan>`

export function nativeToolAction(item: NativeItem): ToolAction | undefined {
  if (item.toolAction) return item.toolAction
  if (item.type === "commandExecution") {
    const actions = item.commandActions ?? []
    const type = actions[0]?.type
    if (actions.length && actions.every(action => action.type === type)) {
      const kind = type === "listFiles" ? "list" : type
      if (kind === "read" || kind === "list" || kind === "search") {
        const targets = actions.map(action => kind === "search" ? action.query : action.path ?? action.name)
        return { kind, targets: targets.filter((target): target is string => typeof target === "string" && !!target) }
      }
    }
    return { kind: "execute", targets: item.command ? [item.command] : [] }
  }
  if (item.type === "fileChange") {
    const targets = Array.isArray(item.changes) ? item.changes.flatMap(change => typeof change?.path === "string" ? [change.path] : []) : []
    return { kind: "edit", targets }
  }
  if (item.type === "webSearch") {
    const action = item.action
    if (action?.type === "openPage" && action.url) return { kind: "fetch", targets: [action.url] }
    const query = action?.query || item.query
    return { kind: "search", targets: query ? [query] : action?.queries ?? [] }
  }
  if (item.arguments && typeof item.arguments === "object") {
    const args = item.arguments as Record<string, unknown>
    if (item.tool === "helios_project_read") {
      const kind = args.operation === "file" || args.operation === "diff" ? "read" : args.operation
      if (kind === "read" || kind === "list" || kind === "search") {
        const target = kind === "search" ? args.query : args.path || args.directory
        return { kind, targets: typeof target === "string" ? [target] : [] }
      }
    }
    if (item.tool === "helios_project_exec" && Array.isArray(args.command) && args.command.every(arg => typeof arg === "string")) {
      const command = args.command.map(arg => /^[\w./=-]+$/.test(arg) ? arg : JSON.stringify(arg)).join(" ")
      return { kind: "execute", targets: [command] }
    }
  }
}

function toolTitle(item: NativeItem) {
  if (item.arguments && typeof item.arguments === "object") {
    const args = item.arguments as Record<string, unknown>
    const title = [args.title, args.description].find(value => typeof value === "string" && value.trim())
    if (typeof title === "string") return title.trim().split("\n", 1)[0]
  }
}

function itemPart(item: NativeItem): TranscriptPart | undefined {
  if (item.type === "exitedReviewMode" && item.status === "completed" && item.review) return { type: "text", text: item.review }
  if (item.type === "contextCompaction") return item.status === "inProgress"
    ? { type: "tool", toolCallId: item.id, name: "Context compaction", status: item.status, output: "", activity: "Compacting context…" }
    : { type: "text", text: "Context compacted." }
  if (item.type === "collabAgentToolCall") return {
    type: "tool", toolCallId: item.id, name: item.tool ? `Codex subagent · ${item.tool}` : "Codex subagent", status: item.status ?? "",
    output: item.agentsStates ? JSON.stringify(item.agentsStates, null, 2) : "",
  }
  if (item.type === "agentMessage") return { type: "text", text: item.text ?? "", ...(item.phase === "commentary" ? { phase: "commentary" } : {}) }
  if (item.type === "plan" && typeof item.text === "string" && item.text.trim()) return { type: "text", text: proposedPlanText(item.text) }
  if (item.type === "reasoning" && Array.isArray(item.summary)) return { type: "text", text: item.summary.filter(s => typeof s === "string").join("\n\n"), phase: "reasoning" }
  if (["approval", "commandExecution", "fileChange", "mcpToolCall", "webSearch", "dynamicToolCall"].includes(item.type)) {
    const exited = item.type === "commandExecution" && typeof item.exitCode === "number"
    const output = item.aggregatedOutput ?? item.error?.message ?? (item.result != null ? JSON.stringify(item.result) : item.changes !== undefined ? JSON.stringify(item.changes) : "")
    return {
      type: "tool", toolCallId: item.id, action: nativeToolAction(item), locations: item.locations,
      name: item.command ?? toolTitle(item) ?? item.tool ?? item.type,
      status: exited && item.exitCode !== 0 ? "failed" : item.status ?? "completed",
      output: exited ? [`Exit code ${item.exitCode}`, output].filter(Boolean).join("\n") : output,
      ...(item.editedPaths?.length ? { editedPaths: item.editedPaths } : {}),
    }
  }
}

// Deltas can mutate an item (including individual reasoning summaries) in place.
// Keep the JSON fields, including nested boundaries, without copying large strings.
export function projectionFields(value: NativeItem | TranscriptPart) {
  const fields: unknown[] = []
  function visit(value: unknown) {
    if (!value || typeof value !== "object") { fields.push(value); return }
    const keys = Object.keys(value)
    if (Array.isArray(value)) fields.push(Array, value.length, keys.length)
    else fields.push(Object, keys.length)
    for (const key of keys) {
      fields.push(key)
      visit((value as Record<string, unknown>)[key])
    }
  }
  visit(value)
  return fields
}

export function sameFields(previous: unknown[] | undefined, fields: unknown[]) {
  return previous && previous.length === fields.length && previous.every((field, i) => field === fields[i])
}

const projections = new WeakMap<NativeItem, { fields: unknown[]; part?: TranscriptPart }>()

export function itemParts(items: NativeItem[]): TranscriptPart[] {
  return items.flatMap(item => {
    const fields = projectionFields(item)
    const cached = projections.get(item)
    if (cached && sameFields(cached.fields, fields)) return cached.part ? [cached.part] : []
    const part = itemPart(item)
    projections.set(item, { fields, part })
    return part ? [part] : []
  })
}

export type SetupView = {
  threadId: string; parent?: string; computerId: string; checkout: string; directory: string
  requestId?: string; setup: string; copy: string[]; attempt: string
  state: "checking" | "approval" | "running" | "failed" | "uncertain" | "done" | "dispatch"
  output?: string; error?: string; duration?: number; code?: number | null
}
