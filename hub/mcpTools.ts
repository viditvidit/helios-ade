// Scoped local MCP tool handlers backed by the running Helios hub's loopback HTTP API.
// Approvals, questions, and account credentials remain owned by Helios.
import { randomUUID } from "node:crypto"
import { readFileSync, realpathSync } from "node:fs"
import { basename, join } from "node:path"
import { cursorAgentMode, resolveAcpMode } from "../src/shared/acpMode.ts"
import { accountDevice, modelRunsOn, type Device, type DeviceCatalog, type DeviceWorkspace } from "../src/shared/devices.ts"
import { projectVisible, type HubSnapshot, type ProjectFolder, type SavedProject, type SavedThread, type SavedTurn, type WorkspaceProject } from "../src/shared/hub.ts"
import { modelTurnSettings, type ChatPermission, type Mode, type Model, type TurnFileChange } from "../src/shared/runner.ts"
import { activeRun, isAcpKind, runsByThread, turnPermission, type Catalog, type QueuedTurnSettings, type RunRequest, type RuntimeView, type RunView } from "../src/shared/runtime.ts"
import { chatRuns, delegatedTasks, replyText, stateOf, type State } from "./cliChats.ts"
import { readConnection } from "./hubConnection.ts"

export type McpOptions = {
  dataDir: string
  projects: string[]
  readOnly: boolean
}

type ToolDefinition = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  annotations: {
    readOnlyHint: boolean
    destructiveHint: boolean
    idempotentHint: boolean
    openWorldHint: boolean
  }
}

type HubHealth = {
  uptimeMs: number
  release?: string
  activeRuns: number
  uncertainRuns: number
}

type ResolvedModeSettings = {
  mode: Mode
  permission?: ChatPermission
  agentMode?: string
}

type ResolvedChatTurn = ResolvedModeSettings & {
  model: Model
  computerId: string
  projectFolder?: string
  participantId?: string
  reasoningEffort?: string
  serviceTier?: "priority" | "default"
}

const HUB_UNREACHABLE = "The Helios hub is not answering. Start Helios or check it with: helios hub status"
const MAX_MESSAGE_CHARS = 100_000
const MAX_PROMPT_EXCERPT = 16_000
const MAX_TOOL_OUTPUT_CHARS = 2_000
const MAX_READ_RESPONSE_CHARS = 100_000
const MAX_TOTAL_PATCH_CHARS = 65_536
const SENSITIVE_PATH = /(?:^|\/)(?:\.env(?:\.[^/]+)?|\.npmrc|\.pypirc|\.netrc|\.mcp\.json|\.git\/config|\.(?:ssh|cursor|claude|codex|agents|gemini|antigravity)(?:\/.*)?|id_(?:rsa|ed25519|ecdsa)(?:\.pub)?|.*\.(?:pem|key|p12|pfx|jks))$/i
const BYPASS_AGENT_MODE = /^(?:bypasspermissions|dontask|full|turbo|yolo)$/i

class HubHttpError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function resolveHubEndpoint(dataDir: string): { port: number; token: string } {
  const connection = readConnection(dataDir)
  if (connection) return { port: connection.port, token: connection.token }
  // Tauri dev publishes only its token, on a fixed port (see vite.config.ts).
  try {
    const token = readFileSync(join(dataDir, ".env.helios-dev"), "utf8").trim()
    if (token) return { port: 1421, token }
  } catch {}
  // Fallback for standalone `npm run hub` sessions that do not write connection.json.
  const envToken = process.env.HELIOS_HUB_TOKEN
  if (envToken && envToken.length >= 32) {
    const port = Number(process.env.HELIOS_HUB_PORT ?? 1421)
    if (Number.isInteger(port) && port >= 1 && port <= 65535) return { port, token: envToken }
  }
  throw new Error("The Helios hub is not running. Start Helios or run: helios hub start")
}

function createHubClient(dataDir: string) {
  return async <T>(path: string, body?: unknown): Promise<T> => {
    const { port, token } = resolveHubEndpoint(dataDir)
    let response: Response
    try {
      response = await fetch(`http://127.0.0.1:${port}${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
      })
    } catch {
      throw new Error(HUB_UNREACHABLE)
    }
    const result = await response.json().catch(() => ({})) as { error?: string }
    if (!response.ok) {
      throw new HubHttpError(response.status, typeof result?.error === "string" ? result.error : `The hub returned HTTP ${response.status}.`)
    }
    return result as T
  }
}

type HubClient = ReturnType<typeof createHubClient>

const asObject = (value: unknown): Record<string, unknown> => {
  if (value === undefined) return {}
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Arguments must be a JSON object.")
  return value as Record<string, unknown>
}

const optionalString = (args: Record<string, unknown>, key: string): string | undefined => {
  const value = args[key]
  if (value === undefined) return undefined
  if (typeof value !== "string") throw new Error(`${key} must be a string.`)
  return value
}

const requiredString = (args: Record<string, unknown>, key: string): string => {
  const value = optionalString(args, key)
  if (!value || !value.trim()) throw new Error(`${key} is required.`)
  return value
}

const optionalBoolean = (args: Record<string, unknown>, key: string): boolean | undefined => {
  const value = args[key]
  if (value === undefined) return undefined
  if (typeof value !== "boolean") throw new Error(`${key} must be a boolean.`)
  return value
}

const optionalInt = (args: Record<string, unknown>, key: string, min: number, max: number, fallback: number): number => {
  const value = args[key]
  if (value === undefined) return fallback
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${key} must be an integer between ${min} and ${max}.`)
  }
  return value
}

const truncate = (text: string, limit: number) =>
  text.length <= limit ? text : `${text.slice(0, limit)}… [truncated ${text.length - limit} chars]`

const normalizePath = (value: string) => {
  const trimmed = value.trim().replace(/\/+$/, "")
  return trimmed || "/"
}

const canonicalLocalPath = (value: string) => {
  const normalized = normalizePath(value)
  if (!normalized.startsWith("/")) return normalized
  try { return realpathSync(normalized) } catch { return normalized }
}

function sameFolderPath(computerId: string, a?: string, b?: string): boolean {
  if (!a || !b) return false
  const normA = normalizePath(a)
  const normB = normalizePath(b)
  if (normA === normB) return true
  return computerId === "local" && canonicalLocalPath(normA) === canonicalLocalPath(normB)
}

const projectName = (project: SavedProject) => project.name ?? basename(project.directory)

function projectFoldersOf(project: SavedProject, workspaces: DeviceWorkspace[]): ProjectFolder[] {
  const combined: ProjectFolder[] = [
    { hostId: project.hostId, directory: project.directory },
    ...workspaces.filter(ws => ws.projectId === project.id && ws.hostId !== "local").map(({ hostId, directory }) => ({ hostId, directory })),
    ...(project.folders ?? []),
  ]
  return [...new Map(combined.map(folder => [`${folder.hostId}\0${folder.directory}`, folder])).values()]
}

function projectMatchesSelector(project: SavedProject, folders: ProjectFolder[], selector: string): boolean {
  const trimmed = selector.trim()
  if (!trimmed) return false
  if (project.id === trimmed) return true
  if (projectName(project).toLowerCase() === trimmed.toLowerCase()) return true
  if (trimmed.startsWith("/")) {
    return folders.some(folder => sameFolderPath(folder.hostId, folder.directory, trimmed))
  }
  return false
}

const chatVisible = (chat: SavedThread) => !(chat.importInfo?.added && !chat.importInfo?.shown)

function scopedProjects(snapshot: HubSnapshot, workspaces: DeviceWorkspace[], selectors: string[]) {
  const visible = snapshot.projects.filter(projectVisible)
  if (!selectors.length) return visible.map(project => ({ project, folders: projectFoldersOf(project, workspaces) }))
  return visible
    .map(project => ({ project, folders: projectFoldersOf(project, workspaces) }))
    .filter(({ project, folders }) => selectors.some(selector => projectMatchesSelector(project, folders, selector)))
}

function resolveProject(projects: { project: SavedProject; folders: ProjectFolder[] }[], query: string) {
  const exact = projects.find(({ project }) => project.id === query)
  if (exact) return exact
  const matches = projects.filter(({ project, folders }) => projectMatchesSelector(project, folders, query))
  if (matches.length === 1) return matches[0]
  if (!matches.length) throw new Error(`Project "${query}" was not found within the allowed scope.`)
  throw new Error(`"${query}" matches multiple projects. Specify one of these project IDs: ${matches.map(({ project }) => project.id).join(", ")}`)
}

function resolveScopedChat(projects: { project: SavedProject; folders: ProjectFolder[] }[], chatIdQuery: string) {
  const needle = chatIdQuery.trim()
  const candidates = projects.flatMap(({ project, folders }) =>
    project.sessions.filter(chatVisible).map(chat => ({ chat, project, folders })))
  const exact = candidates.find(item => item.chat.id === needle)
  if (exact) return exact
  const prefixed = candidates.filter(item => item.chat.id.startsWith(needle))
  if (prefixed.length === 1) return prefixed[0]
  if (!prefixed.length) throw new Error(`Chat "${needle}" was not found within the allowed scope.`)
  throw new Error(`"${needle}" matches multiple chats. Use a full chat ID: ${prefixed.slice(0, 10).map(item => item.chat.id).join(", ")}`)
}

const allThreadRuns = (view: RuntimeView, threadId: string): RunView[] =>
  [...(runsByThread(view.runs).get(threadId) ?? [])].sort((a, b) => a.sequence - b.sequence)

function checkoutOf(project: SavedProject, view: RuntimeView, chatId: string) {
  const latest = allThreadRuns(view, chatId).at(-1)
  const delegation = view.delegations?.find(task => task.child.id === chatId)
  if (delegation?.directory) return { computerId: delegation.computerId, directory: delegation.directory, branch: latest?.branch }
  const worktree = view.worktrees?.find(tree => tree.threadId === chatId)
  if (worktree?.directory) return { computerId: worktree.computerId, directory: worktree.directory, branch: worktree.branch }
  if (latest) {
    return {
      computerId: latest.hostId ?? "local",
      directory: latest.executionDirectory ?? latest.projectDirectory ?? project.directory,
      branch: latest.branch,
    }
  }
  return { computerId: project.hostId, directory: project.directory, branch: undefined }
}

function assertComputerAvailable(
  computerId: string,
  devices: Device[],
  allowedComputers: Set<string>,
  pinnedComputerId?: string,
) {
  if (pinnedComputerId && computerId !== pinnedComputerId) {
    throw new Error(`This chat is pinned to computer "${pinnedComputerId}" and cannot run on "${computerId}".`)
  }
  if (!allowedComputers.has(computerId)) {
    throw new Error(`Computer "${computerId}" does not have a registered folder in this project.`)
  }
  if (computerId !== "local") {
    const device = devices.find(item => item.hostId === computerId)
    if (!device || device.status !== "connected") {
      throw new Error(`Computer "${computerId}" is unavailable. Reconnect it in Helios Settings → Devices.`)
    }
  }
}

function resolveModelForProject(
  catalog: Catalog,
  devices: Device[],
  project: SavedProject,
  folders: ProjectFolder[],
  options: {
    requestedModelId?: string
    recordedModelId?: string
    recordedComputerId?: string
    pinnedComputerId?: string
  },
): { model: Model; computerId: string } {
  const allowedComputers = new Set(folders.map(folder => folder.hostId))
  if (options.pinnedComputerId) allowedComputers.add(options.pinnedComputerId)

  const requireExactModel = (modelId: string, label: string, expectedComputerId?: string) => {
    const computerId = accountDevice(modelId.split("/")[0])?.hostId ?? "local"
    if (expectedComputerId && computerId !== expectedComputerId) {
      throw new Error(`${label} "${modelId}" runs on "${computerId}", not the recorded computer "${expectedComputerId}".`)
    }
    assertComputerAvailable(computerId, devices, allowedComputers, options.pinnedComputerId)
    const model = catalog.models.find(item => item.id === modelId)
    if (!model) {
      throw new Error(`${label} "${modelId}" is unavailable in Helios. Select an available model or reconnect its account in Helios Settings → Agents.`)
    }
    return { model, computerId }
  }

  if (options.requestedModelId) {
    return requireExactModel(options.requestedModelId, "Model")
  }

  if (options.recordedModelId) {
    return requireExactModel(options.recordedModelId, "This chat's recorded model", options.recordedComputerId)
  }

  const fixedComputer = options.pinnedComputerId ?? options.recordedComputerId
  const defaults = project.agentDefaults ?? {}
  if (fixedComputer) {
    assertComputerAvailable(fixedComputer, devices, allowedComputers, options.pinnedComputerId)
    if (defaults[fixedComputer]) {
      return requireExactModel(defaults[fixedComputer], "This project's default model", fixedComputer)
    }
    const model = catalog.models.find(item => modelRunsOn(item.id, fixedComputer))
    if (!model) {
      throw new Error(`No authenticated agent model is available on computer "${fixedComputer}". Connect an agent in Helios Settings → Agents.`)
    }
    return { model, computerId: fixedComputer }
  }

  const candidateComputers = ["local", ...[...allowedComputers].filter(id => id !== "local")]
    .filter(id => allowedComputers.has(id))
  for (const computerId of candidateComputers) {
    if (defaults[computerId]) {
      return requireExactModel(defaults[computerId], "This project's default model", computerId)
    }
  }

  let sawUnavailableDevice = false
  for (const computerId of candidateComputers) {
    if (computerId !== "local" && devices.find(item => item.hostId === computerId)?.status !== "connected") {
      sawUnavailableDevice = true
      continue
    }
    const model = catalog.models.find(item => modelRunsOn(item.id, computerId))
    if (model) return { model, computerId }
  }

  if (sawUnavailableDevice) {
    throw new Error("The remote computer for this project is unavailable. Reconnect it in Helios Settings → Devices.")
  }
  throw new Error("No authenticated agent model is available for this project. Connect an agent in Helios Settings → Agents.")
}

function safeBuildPermission(
  model: Model,
  savedPermission: ChatPermission | undefined,
  strictRequestedPermission?: "ask" | "workspace-auto",
): ChatPermission {
  if (strictRequestedPermission === "workspace-auto") {
    if (model.providerKind === "acp") {
      throw new Error(`Model "${model.name}" does not support "workspace-auto". Use permission "ask".`)
    }
    if (isAcpKind(model.providerKind) && model.capabilities?.modes?.length &&
        !resolveAcpMode(model.providerKind, model.capabilities.modes, "workspace-auto")) {
      throw new Error(`Model "${model.name}" does not advertise a compatible workspace-auto mode. Use permission "ask".`)
    }
    return "workspace-auto"
  }
  if (strictRequestedPermission === "ask") return "ask"

  // Never inherit or escalate to `auto` or `full`; approvals stay in Helios.
  const clamped: ChatPermission = savedPermission === "workspace-auto"
    ? "workspace-auto"
    : savedPermission === "auto-review" && !isAcpKind(model.providerKind) && model.capabilities?.autoReview
      ? "auto-review"
      : "ask"
  const resolved = turnPermission(model, clamped)
  if (resolved === "workspace-auto" && isAcpKind(model.providerKind) && model.providerKind !== "acp" &&
      model.capabilities?.modes?.length && !resolveAcpMode(model.providerKind, model.capabilities.modes, "workspace-auto")) {
    return "ask"
  }
  return resolved
}

function resolveModeSettings(
  model: Model,
  options: {
    requestedMode?: Mode
    savedMode: Mode
    savedPermission?: ChatPermission
    strictRequestedPermission?: "ask" | "workspace-auto"
    recordedAgentMode?: string
    sameModel: boolean
    sameProvider: boolean
  },
): ResolvedModeSettings {
  if (isAcpKind(model.providerKind)) {
    const modes = model.capabilities?.modes ?? []
    const advertised = (id: string) => modes.some(mode => mode.id === id)
    const findPlanMode = () => modes.find(mode => mode.id.toLowerCase() === "plan" || mode.name.toLowerCase() === "plan")

    if (options.requestedMode === "plan") {
      const planMode = findPlanMode()
      if (!planMode) {
        throw new Error(`Model "${model.name}" does not advertise a plan mode. Use mode "build" or choose a model that supports plan mode.`)
      }
      return { mode: "build", agentMode: planMode.id, permission: "ask" }
    }

    const recorded = options.recordedAgentMode
    if (options.requestedMode === undefined && recorded) {
      if (BYPASS_AGENT_MODE.test(recorded)) {
        throw new Error(`This chat's recorded native mode "${recorded}" bypasses Helios approvals and cannot be used via MCP. Pass mode "build" or "plan" explicitly.`)
      }
      const compatible = modes.length ? advertised(recorded) : options.sameProvider
      if (compatible) {
        const permission: ChatPermission = model.providerKind === "acp"
          ? "ask"
          : model.providerKind === "cursor"
            ? (options.savedPermission === "workspace-auto" && recorded === cursorAgentMode(modes) ? "workspace-auto" : "ask")
            : (recorded === "auto" || recorded === "acceptEdits" ? "workspace-auto" : "ask")
        return { mode: "build", agentMode: recorded, permission }
      }
      if (options.sameModel) {
        throw new Error(`Model "${model.name}" no longer advertises agent mode "${recorded}". Pass mode "build" or "plan" explicitly.`)
      }
    }

    const effectiveMode = options.requestedMode ?? options.savedMode
    if (effectiveMode === "plan") {
      const planMode = findPlanMode()
      if (!planMode) {
        throw new Error(`Model "${model.name}" does not advertise a plan mode. Use mode "build" or choose a model that supports plan mode.`)
      }
      return { mode: "build", agentMode: planMode.id, permission: "ask" }
    }

    const permission = safeBuildPermission(model, options.savedPermission, options.strictRequestedPermission)
    const keepBuildAgentMode = recorded &&
      !BYPASS_AGENT_MODE.test(recorded) &&
      !/^(?:plan|ask)$/i.test(recorded) &&
      !(permission === "ask" && (recorded === "auto" || recorded === "acceptEdits")) &&
      (modes.length ? advertised(recorded) : options.sameProvider)
      ? recorded
      : undefined
    return {
      mode: "build",
      permission,
      ...(keepBuildAgentMode ? { agentMode: keepBuildAgentMode } : {}),
    }
  }

  // Codex / non-ACP model: never send `agentMode`.
  const effectiveMode: Mode = options.requestedMode
    ?? (options.recordedAgentMode && /^plan$/i.test(options.recordedAgentMode) ? "plan" : options.savedMode)
  if (effectiveMode === "plan") {
    if (!model.capabilities?.readOnlyPlan) {
      throw new Error(`Model "${model.name}" does not support read-only plan mode. Use mode "build" or choose a model that supports plan mode.`)
    }
    return { mode: "plan" }
  }
  return {
    mode: "build",
    permission: safeBuildPermission(model, options.savedPermission, options.strictRequestedPermission),
  }
}

function resolveChatTurn(
  catalog: Catalog,
  devices: Device[],
  project: SavedProject,
  folders: ProjectFolder[],
  chat: SavedThread,
  view: RuntimeView,
  ownRuns: RunView[],
  allRuns: RunView[],
  options: { requestedMode?: Mode; requestedModelId?: string },
): ResolvedChatTurn {
  const last = ownRuns.at(-1)
  const latestAny = allRuns.at(-1)
  const delegation = view.delegations?.find(task => task.child.id === chat.id)
  const worktree = view.worktrees?.find(tree => tree.threadId === chat.id)
  const pinnedComputerId = delegation?.computerId ?? worktree?.computerId
  // Undefined hostId on a recorded run means "local".
  const recordedComputerId = last ? (last.hostId ?? "local") : pinnedComputerId
  const recordedModelId = last?.modelId ?? latestAny?.modelId ?? chat.modelId

  const { model, computerId } = resolveModelForProject(catalog, devices, project, folders, {
    requestedModelId: options.requestedModelId,
    recordedModelId,
    recordedComputerId,
    pinnedComputerId,
  })

  const computerFolders = folders.filter(folder => folder.hostId === computerId).map(folder => folder.directory)
  let projectFolder: string | undefined
  let sameCheckout = true
  if (last && (last.hostId ?? "local") === computerId) {
    const recordedDir = last.executionDirectory ?? last.projectDirectory
    if (recordedDir) {
      const matched = computerFolders.find(folder => sameFolderPath(computerId, folder, recordedDir))
      if (matched) {
        projectFolder = matched
      } else if (worktree && sameFolderPath(computerId, recordedDir, worktree.directory)) {
        projectFolder = computerFolders.find(folder => sameFolderPath(computerId, folder, worktree.checkout))
      } else if (delegation && sameFolderPath(computerId, recordedDir, delegation.directory)) {
        projectFolder = delegation.projectFolder && computerFolders.find(folder => sameFolderPath(computerId, folder, delegation.projectFolder))
      } else {
        throw new Error(`This chat's recorded checkout ("${recordedDir}") is no longer registered on "${computerId}".`)
      }
    }
  } else if (last) {
    sameCheckout = false
  }

  const targetAccountId = model.id.split("/")[0]
  const sameModel = !options.requestedModelId || options.requestedModelId === recordedModelId
  const sameProvider = !last || (last.providerKind === model.providerKind && last.accountId === targetAccountId)

  let participantId: string | undefined
  if (last?.participantId && last.accountId === targetAccountId && (last.hostId ?? "local") === computerId &&
      (!isAcpKind(model.providerKind) || sameCheckout)) {
    participantId = last.participantId
  } else if (!last && chat.participantId && (!options.requestedModelId || options.requestedModelId === chat.modelId)) {
    participantId = chat.participantId
  }

  const modeSettings = resolveModeSettings(model, {
    requestedMode: options.requestedMode,
    savedMode: chat.mode ?? project.defaultMode ?? "build",
    savedPermission: chat.permission,
    recordedAgentMode: last?.agentMode ?? chat.agentMode,
    sameModel,
    sameProvider,
  })
  const { reasoningEffort, serviceTier } = modelTurnSettings(model, {
    reasoningEffort: last?.reasoningEffort ?? chat.reasoningEffort,
    fast: chat.fast,
  })

  return {
    model,
    computerId,
    ...(projectFolder ? { projectFolder } : {}),
    ...(participantId ? { participantId } : {}),
    ...modeSettings,
    ...(reasoningEffort ? { reasoningEffort } : {}),
    ...(serviceTier ? { serviceTier } : {}),
  }
}

const READ_TOOLS: ToolDefinition[] = [
  {
    name: "list_projects",
    description: "List Helios projects within the MCP server's allowed scope, including registered folders and chat counts.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        query: { type: "string", description: "Optional substring filter matched against project name, directory, or ID." },
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "list_chats",
    description: "List Helios chats within the allowed scope with their current state (idle, working, needs input, or needs attention).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        project: { type: "string", description: "Optional project ID, name, or directory filter." },
        state: { type: "string", enum: ["idle", "working", "needs input", "needs attention"], description: "Optional chat state filter." },
        includeDelegated: { type: "boolean", description: "Include delegated and side chats (default false)." },
        limit: { type: "integer", minimum: 1, maximum: 200, description: "Maximum chats to return (default 50, max 200)." },
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "read_chat",
    description: "Read paginated conversation turns from a scoped Helios chat. Tool outputs and reasoning are omitted by default.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["chatId"],
      properties: {
        chatId: { type: "string", description: "Chat ID or unique ID prefix." },
        limit: { type: "integer", minimum: 1, maximum: 50, description: "Turns per page (default 20, max 50)." },
        before: { type: "string", description: "Pagination cursor (turn ID) from a previous read_chat response." },
        includeTools: { type: "boolean", description: "Include bounded tool call summaries (default false)." },
        includeReasoning: { type: "boolean", description: "Include agent reasoning and commentary text (default false)." },
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "get_status",
    description: "Get status for one scoped chat (active run, pending Helios approvals, queued messages, delegations) or an overall scoped hub summary when chatId is omitted.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        chatId: { type: "string", description: "Optional chat ID or unique ID prefix. Omit for a hub-wide scoped summary." },
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "get_changes",
    description: "List files changed by turns in a scoped Helios chat, with optional bounded unified diffs (sensitive credential files are never returned as patches).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["chatId"],
      properties: {
        chatId: { type: "string", description: "Chat ID or unique ID prefix." },
        runId: { type: "string", description: "Optional turn/run ID to inspect." },
        path: { type: "string", description: "Optional file path or substring filter." },
        includePatches: { type: "boolean", description: "Fetch unified diff patches up to 64 KiB total (default false)." },
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
]

const WRITE_TOOLS: ToolDefinition[] = [
  {
    name: "create_chat",
    description: "Create a new Helios chat inside an allowed project. Approvals remain in Helios (only ask or workspace-auto permissions are permitted).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["project"],
      properties: {
        project: { type: "string", description: "Project ID, name, or registered directory within allowed scope." },
        title: { type: "string", description: "Optional chat title (up to 120 characters)." },
        mode: { type: "string", enum: ["build", "plan"], description: "Chat mode (defaults to project default or build)." },
        permission: { type: "string", enum: ["ask", "workspace-auto"], description: "Approval policy for build mode (default ask). Full access is never granted via MCP." },
        modelId: { type: "string", description: "Optional Helios model ID (accountId/model) available on a project computer." },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "send_message",
    description: "Send a prompt to a scoped Helios chat (starts a turn if idle, or queues a follow-up if working). Refuses when the chat has pending approvals or needs attention in Helios.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["chatId", "message"],
      properties: {
        chatId: { type: "string", description: "Chat ID or unique ID prefix." },
        message: { type: "string", description: "Prompt text to send." },
        mode: { type: "string", enum: ["build", "plan"], description: "Optional mode override." },
        modelId: { type: "string", description: "Optional Helios model ID (accountId/model) on a project computer." },
        worktree: { type: "boolean", description: "Start in an isolated Git worktree (only valid on a chat's first message)." },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "stop_run",
    description: "Stop the active run (and its delegated child runs unless runId is specified) in a scoped Helios chat.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["chatId"],
      properties: {
        chatId: { type: "string", description: "Chat ID or unique ID prefix." },
        runId: { type: "string", description: "Optional run ID belonging to this chat." },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  },
]

export function mcpTools(readOnly: boolean): ToolDefinition[] {
  return readOnly ? READ_TOOLS : [...READ_TOOLS, ...WRITE_TOOLS]
}

async function fetchSnapshotAndDevices(request: HubClient) {
  const [snapshot, deviceCatalog] = await Promise.all([
    request<HubSnapshot>("/snapshot?history=0"),
    request<DeviceCatalog>("/devices").catch(() => ({ devices: [], workspaces: [] } as DeviceCatalog)),
  ])
  return { snapshot, devices: deviceCatalog.devices ?? [], workspaces: deviceCatalog.workspaces ?? [] }
}

function formatTurn(turn: SavedTurn, includeTools: boolean, includeReasoning: boolean) {
  const reply = replyText(turn)
  const commentary = includeReasoning
    ? turn.parts.flatMap(part => part.type === "text" && part.phase === "commentary" ? [part.text] : []).join("\n\n")
    : ""
  const reasoning = includeReasoning
    ? turn.parts.flatMap(part => part.type === "text" && part.phase === "reasoning" ? [part.text] : []).join("\n\n")
    : ""
  const tools = includeTools
    ? turn.parts.flatMap(part => part.type === "tool" ? [{
      name: part.name,
      status: part.status,
      ...(part.action ? { action: part.action } : {}),
      ...(part.editedPaths?.length ? { editedPaths: part.editedPaths } : {}),
      ...(part.output ? { output: truncate(part.output, MAX_TOOL_OUTPUT_CHARS) } : {}),
    }] : [])
    : undefined
  return {
    id: turn.id,
    prompt: truncate(turn.prompt, MAX_PROMPT_EXCERPT),
    reply,
    ...(commentary ? { commentary: truncate(commentary, 4_000) } : {}),
    ...(reasoning ? { reasoning: truncate(reasoning, 4_000) } : {}),
    ...(tools?.length ? { tools } : {}),
    ...(turn.fileChanges?.length ? {
      fileChanges: turn.fileChanges.map(({ path, additions, deletions }) => ({
        path,
        ...(additions !== undefined ? { additions } : {}),
        ...(deletions !== undefined ? { deletions } : {}),
      })),
    } : {}),
    ...(turn.modelId ? { modelId: turn.modelId } : {}),
    ...(turn.providerKind ? { providerKind: turn.providerKind } : {}),
    ...(turn.participantName ? { participantName: turn.participantName } : {}),
    ...(turn.runState ? { runState: turn.runState } : {}),
    ...(turn.startedAt !== undefined ? { startedAt: turn.startedAt } : {}),
    ...(turn.finishedAt !== undefined ? { finishedAt: turn.finishedAt } : {}),
    ...(turn.stopped ? { stopped: true } : {}),
    ...(turn.error ? { error: turn.error } : {}),
  }
}

async function handleListProjects(request: HubClient, args: Record<string, unknown>, options: McpOptions) {
  const query = optionalString(args, "query")?.trim().toLowerCase()
  const [{ snapshot, workspaces }, view] = await Promise.all([
    fetchSnapshotAndDevices(request),
    request<RuntimeView>("/runtime"),
  ])
  const delegated = new Set(view.delegations?.map(item => item.child.id))
  const projects = scopedProjects(snapshot, workspaces, options.projects)
    .filter(({ project, folders }) => !query ||
      project.id.toLowerCase().includes(query) ||
      projectName(project).toLowerCase().includes(query) ||
      folders.some(folder => folder.directory.toLowerCase().includes(query)))
    .map(({ project, folders }) => ({
      id: project.id,
      name: projectName(project),
      hostId: project.hostId,
      directory: project.directory,
      folders,
      defaultMode: project.defaultMode ?? "build",
      defaultWorktree: Boolean(project.defaultWorktree),
      chatCount: project.sessions.filter(chat => chatVisible(chat) && !chat.parentThreadId && !delegated.has(chat.id)).length,
    }))
  return { scoped: options.projects.length > 0, projects }
}

async function handleListChats(request: HubClient, args: Record<string, unknown>, options: McpOptions) {
  const projectFilter = optionalString(args, "project")?.trim()
  const stateFilter = optionalString(args, "state") as State | undefined
  if (stateFilter !== undefined && !["idle", "working", "needs input", "needs attention"].includes(stateFilter)) {
    throw new Error("Invalid state filter.")
  }
  const includeDelegated = optionalBoolean(args, "includeDelegated") ?? false
  const limit = optionalInt(args, "limit", 1, 200, 50)
  const [{ snapshot, workspaces }, view] = await Promise.all([
    fetchSnapshotAndDevices(request),
    request<RuntimeView>("/runtime"),
  ])
  const delegated = new Set(view.delegations?.map(item => item.child.id))
  const allowed = scopedProjects(snapshot, workspaces, options.projects)
  const selectedProjects = projectFilter
    ? allowed.filter(({ project, folders }) => projectMatchesSelector(project, folders, projectFilter) ||
      projectName(project).toLowerCase().includes(projectFilter.toLowerCase()))
    : allowed
  const all = selectedProjects.flatMap(({ project }) =>
    project.sessions
      .filter(chat => chatVisible(chat) && (includeDelegated || (!chat.parentThreadId && !delegated.has(chat.id))))
      .map(chat => {
        const state = stateOf(view, chat.id)
        const latest = allThreadRuns(view, chat.id).at(-1)
        const isDelegated = delegated.has(chat.id)
        return {
          id: chat.id,
          title: chat.title,
          projectId: project.id,
          projectName: projectName(project),
          mode: chat.mode,
          state,
          ...(chat.updatedAt !== undefined ? { updatedAt: chat.updatedAt } : {}),
          ...(isDelegated ? { delegated: true } : {}),
          ...(chat.parentThreadId ? { parentThreadId: chat.parentThreadId } : {}),
          ...(latest?.branch ? { branch: latest.branch } : {}),
        }
      }))
    .filter(chat => !stateFilter || chat.state === stateFilter)
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  return { total: all.length, truncated: all.length > limit, chats: all.slice(0, limit) }
}

async function handleReadChat(request: HubClient, args: Record<string, unknown>, options: McpOptions) {
  const chatIdQuery = requiredString(args, "chatId")
  const limit = optionalInt(args, "limit", 1, 50, 20)
  const before = optionalString(args, "before")
  const includeTools = optionalBoolean(args, "includeTools") ?? false
  const includeReasoning = optionalBoolean(args, "includeReasoning") ?? false
  const [{ snapshot, workspaces }, view] = await Promise.all([
    fetchSnapshotAndDevices(request),
    request<RuntimeView>("/runtime"),
  ])
  const { chat, project } = resolveScopedChat(scopedProjects(snapshot, workspaces, options.projects), chatIdQuery)
  const params = new URLSearchParams({ limit: String(limit), previews: "1" })
  if (before) params.set("before", before)
  const page = await request<{ turns: SavedTurn[]; before: string | null }>(`/threads/${encodeURIComponent(chat.id)}/turns?${params}`)
  const turns = [...page.turns]
  // Merge live streaming turn text when reading the latest page so callers see in-flight output immediately.
  if (!before) {
    for (const run of allThreadRuns(view, chat.id)) {
      if (!run.turn || !activeRun(run.state)) continue
      const index = turns.findIndex(turn => turn.id === run.turn!.id)
      const live: SavedTurn = { ...run.turn, runState: run.state }
      if (index >= 0) turns[index] = live
      else turns.push(live)
    }
  }
  const formatted = turns.map(turn => formatTurn(turn, includeTools, includeReasoning))
  let truncated = false
  let size = 0
  const bounded: typeof formatted = []
  // Keep newest turns if the combined page exceeds the response budget.
  for (let i = formatted.length - 1; i >= 0; i--) {
    const entry = formatted[i]
    const entrySize = JSON.stringify(entry).length
    if (bounded.length > 0 && size + entrySize > MAX_READ_RESPONSE_CHARS) {
      truncated = true
      break
    }
    if (entrySize > MAX_READ_RESPONSE_CHARS) {
      const { tools: _tools, ...withoutTools } = entry
      bounded.unshift({ ...withoutTools, reply: truncate(entry.reply, MAX_READ_RESPONSE_CHARS / 2) })
      truncated = true
      break
    }
    bounded.unshift(entry)
    size += entrySize
  }
  const state = stateOf(view, chat.id)
  return {
    chatId: chat.id,
    title: chat.title,
    projectId: project.id,
    projectName: projectName(project),
    state,
    // Turns dropped for size are still unread, so continue from the oldest one returned.
    before: bounded.length < formatted.length ? bounded[0].id : page.before,
    turns: bounded,
    ...(truncated ? { truncated: true } : {}),
    ...(chat.importInfo?.continuation === "history-only" && !bounded.length
      ? { note: "This is a history-only imported chat; its native provider history is only readable in Helios." }
      : {}),
  }
}

async function handleCreateChat(request: HubClient, args: Record<string, unknown>, options: McpOptions) {
  if (options.readOnly) throw new Error("This Helios MCP server is running in read-only mode.")
  const projectQuery = requiredString(args, "project")
  const rawTitle = optionalString(args, "title")?.trim()
  if (rawTitle && rawTitle.length > 120) throw new Error("title must be 120 characters or fewer.")
  const requestedMode = optionalString(args, "mode") as Mode | undefined
  if (requestedMode !== undefined && requestedMode !== "build" && requestedMode !== "plan") {
    throw new Error('mode must be "build" or "plan".')
  }
  const requestedPermission = optionalString(args, "permission") as "ask" | "workspace-auto" | undefined
  if (requestedPermission !== undefined && requestedPermission !== "ask" && requestedPermission !== "workspace-auto") {
    throw new Error('permission must be "ask" or "workspace-auto". Full access is not permitted via MCP.')
  }
  if (requestedMode === "plan" && requestedPermission !== undefined) {
    throw new Error('permission cannot be set when mode is "plan".')
  }
  const requestedModelId = optionalString(args, "modelId")?.trim() || undefined
  const catalog = requestedModelId ? await request<Catalog>("/catalog") : undefined

  for (let attempt = 0; attempt < 2; attempt++) {
    const { snapshot, devices, workspaces } = await fetchSnapshotAndDevices(request)
    const { project, folders } = resolveProject(scopedProjects(snapshot, workspaces, options.projects), projectQuery)
    const savedMode: Mode = requestedMode ?? project.defaultMode ?? "build"
    if (savedMode === "plan" && requestedPermission !== undefined) {
      throw new Error('permission cannot be set when the chat mode is "plan".')
    }
    let resolved: ResolvedModeSettings = {
      mode: savedMode,
      ...(savedMode === "build" ? { permission: requestedPermission ?? "ask" } : {}),
    }
    if (requestedModelId && catalog) {
      const { model } = resolveModelForProject(catalog, devices, project, folders, { requestedModelId })
      resolved = resolveModeSettings(model, {
        requestedMode: savedMode,
        savedMode,
        savedPermission: requestedPermission ?? "ask",
        strictRequestedPermission: requestedPermission,
        sameModel: true,
        sameProvider: true,
      })
    }
    const chatId = `mcp-${randomUUID()}`
    const title = rawTitle || "New session"
    const newThread: SavedThread = {
      id: chatId,
      title,
      ...(rawTitle ? { titleRenamed: true as const } : {}),
      mode: resolved.mode,
      ...(resolved.permission ? { permission: resolved.permission } : {}),
      ...(resolved.agentMode ? { agentMode: resolved.agentMode } : {}),
      ...(requestedModelId ? { modelId: requestedModelId } : {}),
      turns: [],
      files: [],
      updatedAt: Date.now(),
    }
    // Omit `turns`, `summary`, and `importInfo` on existing chats so store.save preserves their stored transcripts untouched.
    const projects: WorkspaceProject[] = snapshot.projects.map(existing => ({
      ...existing,
      sessions: [
        ...existing.sessions.map(({ turns: _turns, summary: _summary, importInfo: _importInfo, ...shell }) => shell),
        ...(existing.id === project.id ? [newThread] : []),
      ],
    }))
    try {
      await request<HubSnapshot>("/workspace", {
        id: `mcp-ws-${randomUUID()}`,
        expectedRevision: snapshot.revision,
        projects,
      })
      return {
        chatId,
        title,
        projectId: project.id,
        projectName: projectName(project),
        mode: resolved.mode,
        ...(resolved.permission ? { permission: resolved.permission } : {}),
        ...(resolved.agentMode ? { agentMode: resolved.agentMode } : {}),
        ...(requestedModelId ? { modelId: requestedModelId } : {}),
      }
    } catch (error) {
      if (error instanceof HubHttpError && error.status === 409 && attempt === 0) continue
      throw error
    }
  }
  throw new Error("Could not create chat due to concurrent workspace changes. Retry.")
}

async function handleSendMessage(request: HubClient, args: Record<string, unknown>, options: McpOptions) {
  if (options.readOnly) throw new Error("This Helios MCP server is running in read-only mode.")
  const chatIdQuery = requiredString(args, "chatId")
  const message = requiredString(args, "message")
  if (message.length > MAX_MESSAGE_CHARS) throw new Error(`message must be ${MAX_MESSAGE_CHARS} characters or fewer.`)
  const requestedMode = optionalString(args, "mode") as Mode | undefined
  if (requestedMode !== undefined && requestedMode !== "build" && requestedMode !== "plan") {
    throw new Error('mode must be "build" or "plan".')
  }
  const requestedModelId = optionalString(args, "modelId")?.trim() || undefined
  const requestedWorktree = optionalBoolean(args, "worktree")

  const [{ snapshot, devices, workspaces }, view, catalog] = await Promise.all([
    fetchSnapshotAndDevices(request),
    request<RuntimeView>("/runtime"),
    request<Catalog>("/catalog"),
  ])
  const { chat, project, folders } = resolveScopedChat(scopedProjects(snapshot, workspaces, options.projects), chatIdQuery)
  if (chat.importInfo?.continuation === "history-only") {
    throw new Error("This is a history-only imported chat. Resume it in Helios before sending messages.")
  }
  const state = stateOf(view, chat.id)
  if (state === "needs input") {
    throw new Error("This chat has a pending approval or question in Helios. Resolve it in Helios before sending another message.")
  }
  if (state === "needs attention") {
    throw new Error("This chat needs attention in Helios (a held follow-up or an uncertain run). Resolve it in Helios first.")
  }

  const allRuns = allThreadRuns(view, chat.id)
  if (allRuns.some(run => run.assignmentId && activeRun(run.state))) {
    throw new Error("This delegated chat has an active assignment managed by its parent chat. Wait for it to settle first.")
  }

  const ownRuns = chatRuns(view, chat.id)
  const last = ownRuns.at(-1)
  if (state === "working") {
    if (!last) throw new Error("This chat is still preparing its first turn. Wait until it is ready before sending another message.")
    if (requestedWorktree !== undefined) throw new Error("worktree can only be set on a chat's first message.")
  } else if (allRuns.length > 0 && requestedWorktree === true) {
    throw new Error("worktree can only be set on a chat's first message.")
  }

  const route = resolveChatTurn(catalog, devices, project, folders, chat, view, ownRuns, allRuns, {
    requestedMode,
    requestedModelId,
  })
  const runId = `mcp-${randomUUID()}`

  if (state === "working") {
    // Always supply explicit settings so a queued turn never inherits `auto` or `full` from a previous run.
    const settings: QueuedTurnSettings = {
      computerId: route.computerId,
      modelId: route.model.id,
      mode: route.mode,
      ...(route.projectFolder ? { projectFolder: route.projectFolder } : {}),
      ...(route.permission ? { permission: route.permission } : {}),
      ...(route.agentMode ? { agentMode: route.agentMode } : {}),
      ...(route.reasoningEffort ? { reasoningEffort: route.reasoningEffort } : {}),
      ...(route.serviceTier ? { serviceTier: route.serviceTier } : {}),
    }
    await request("/runs/queue", { id: runId, runId: last!.id, prompt: message, settings })
  } else {
    const useWorktree = allRuns.length === 0 ? (requestedWorktree ?? project.defaultWorktree ?? false) : false
    const payload: RunRequest & { worktree?: boolean } = {
      id: runId,
      threadId: chat.id,
      directory: project.directory,
      prompt: message,
      mode: route.mode,
      modelId: route.model.id,
      computerId: route.computerId,
      visualReplies: "off",
      ...(route.participantId ? { participantId: route.participantId } : {}),
      ...(route.projectFolder ? { projectFolder: route.projectFolder } : {}),
      ...(route.permission ? { permission: route.permission } : {}),
      ...(route.agentMode ? { agentMode: route.agentMode } : {}),
      ...(route.reasoningEffort ? { reasoningEffort: route.reasoningEffort } : {}),
      ...(route.serviceTier ? { serviceTier: route.serviceTier } : {}),
      ...(useWorktree ? { worktree: true } : {}),
    }
    await request("/runs", payload)
  }

  const useWorktree = state !== "working" && allRuns.length === 0 && (requestedWorktree ?? project.defaultWorktree ?? false)
  return {
    chatId: chat.id,
    title: chat.title,
    runId,
    status: state === "working" ? "queued" : "started",
    state: "working",
    modelId: route.model.id,
    computerId: route.computerId,
    mode: route.mode,
    ...(route.permission ? { permission: route.permission } : {}),
    ...(route.agentMode ? { agentMode: route.agentMode } : {}),
    ...(useWorktree ? { worktree: true } : {}),
    note: state === "working"
      ? "Message queued with safe approvals. Approvals and questions stay in Helios."
      : "Run started. Approvals and questions stay in Helios.",
  }
}

async function handleGetStatus(request: HubClient, args: Record<string, unknown>, options: McpOptions) {
  const chatIdQuery = optionalString(args, "chatId")?.trim()
  if (chatIdQuery) {
    const [{ snapshot, workspaces }, view] = await Promise.all([
      fetchSnapshotAndDevices(request),
      request<RuntimeView>("/runtime"),
    ])
    const { chat, project } = resolveScopedChat(scopedProjects(snapshot, workspaces, options.projects), chatIdQuery)
    const state = stateOf(view, chat.id)
    const { threads, tasks } = delegatedTasks(view, chat.id)
    const runs = allThreadRuns(view, chat.id)
    const latest = runs.at(-1)
    const pendingApprovals = view.approvals
      .filter(approval => threads.has(approval.threadId))
      .map(approval => ({
        id: approval.id,
        runId: approval.runId,
        threadId: approval.threadId,
        method: approval.method,
        details: truncate(approval.details, 500),
        hasQuestions: Boolean(approval.questions?.length),
        ...(approval.options?.length ? { options: approval.options.map(option => option.label) } : {}),
      }))
    const setupApprovals = (view.setups ?? [])
      .filter(setup => threads.has(setup.threadId) && setup.state === "approval")
      .map(setup => ({
        threadId: setup.threadId,
        directory: setup.directory,
        state: setup.state,
      }))
    const queued = (view.queued ?? [])
      .filter(item => item.threadId === chat.id)
      .map(item => ({
        id: item.id,
        state: item.state,
        ...(item.reason ? { reason: item.reason } : {}),
        promptPreview: truncate(item.prompt, 120),
      }))
    const worktree = view.worktrees?.find(tree => tree.threadId === chat.id)
    const move = view.moves?.findLast(item => item.threadId === chat.id)
    return {
      chatId: chat.id,
      title: chat.title,
      projectId: project.id,
      projectName: projectName(project),
      state,
      checkout: checkoutOf(project, view, chat.id),
      ...(latest ? {
        latestRun: {
          id: latest.id,
          state: latest.state,
          ...(latest.modelId ? { modelId: latest.modelId } : {}),
          ...(latest.providerKind ? { providerKind: latest.providerKind } : {}),
          ...(latest.branch ? { branch: latest.branch } : {}),
          ...(latest.finishedAt !== undefined ? { finishedAt: latest.finishedAt } : {}),
          ...(latest.turn?.error ? { error: latest.turn.error } : {}),
          ...(latest.turn?.stopped ? { stopped: true } : {}),
        },
      } : {}),
      pendingApprovals,
      ...(setupApprovals.length ? { setupApprovals } : {}),
      queued,
      delegations: tasks.map(task => ({
        id: task.id,
        chatId: task.child.id,
        title: task.child.title,
        state: task.state,
        ...(task.continuation ? { continuation: task.continuation } : {}),
      })),
      ...(worktree ? { worktree: { branch: worktree.branch, state: worktree.state, ...(worktree.error ? { error: worktree.error } : {}) } } : {}),
      ...(move ? { move: { id: move.id, state: move.state, destinationId: move.destinationId } } : {}),
      ...(state === "needs input" ? { actionRequired: "Open Helios to review and answer pending approvals or questions." } : {}),
      ...(state === "needs attention" ? { actionRequired: "Open Helios to reconcile uncertain work or resume held follow-ups." } : {}),
    }
  }

  const [health, { snapshot, workspaces }, view] = await Promise.all([
    request<HubHealth>("/hub/health"),
    fetchSnapshotAndDevices(request),
    request<RuntimeView>("/runtime"),
  ])
  const delegated = new Set(view.delegations?.map(item => item.child.id))
  const allowed = scopedProjects(snapshot, workspaces, options.projects)
  const counts = { idle: 0, working: 0, needsInput: 0, needsAttention: 0 }
  const working: { id: string; title: string; projectName: string }[] = []
  const needsInput: { id: string; title: string; projectName: string; approvalCount: number }[] = []
  const needsAttention: { id: string; title: string; projectName: string }[] = []
  let chatsCount = 0

  for (const { project } of allowed) {
    const name = projectName(project)
    for (const chat of project.sessions) {
      if (!chatVisible(chat) || chat.parentThreadId || delegated.has(chat.id)) continue
      chatsCount++
      const state = stateOf(view, chat.id)
      if (state === "idle") counts.idle++
      else if (state === "working") {
        counts.working++
        working.push({ id: chat.id, title: chat.title, projectName: name })
      } else if (state === "needs input") {
        counts.needsInput++
        const { threads } = delegatedTasks(view, chat.id)
        const approvalCount = view.approvals.filter(approval => threads.has(approval.threadId)).length
        needsInput.push({ id: chat.id, title: chat.title, projectName: name, approvalCount })
      } else {
        counts.needsAttention++
        needsAttention.push({ id: chat.id, title: chat.title, projectName: name })
      }
    }
  }

  const scoped = options.projects.length > 0
  return {
    hub: {
      running: true,
      uptimeMs: health.uptimeMs,
      ...(!scoped ? { activeRuns: health.activeRuns, uncertainRuns: health.uncertainRuns } : {}),
      ...(health.release ? { release: health.release } : {}),
    },
    scoped,
    readOnly: options.readOnly,
    projectsCount: allowed.length,
    chatsCount,
    counts,
    working,
    needsInput,
    needsAttention,
    ...(needsInput.length ? { note: "Pending approvals and questions must be handled in Helios." } : {}),
  }
}

async function handleGetChanges(request: HubClient, args: Record<string, unknown>, options: McpOptions) {
  const chatIdQuery = requiredString(args, "chatId")
  const runIdFilter = optionalString(args, "runId")?.trim() || undefined
  const pathFilter = optionalString(args, "path")?.trim().toLowerCase() || undefined
  const includePatches = optionalBoolean(args, "includePatches") ?? false

  const [{ snapshot, workspaces }, view] = await Promise.all([
    fetchSnapshotAndDevices(request),
    request<RuntimeView>("/runtime"),
  ])
  const { chat, project } = resolveScopedChat(scopedProjects(snapshot, workspaces, options.projects), chatIdQuery)
  const page = await request<{ turns: SavedTurn[]; before: string | null }>(`/threads/${encodeURIComponent(chat.id)}/turns?limit=50&previews=1`)

  const runsById = new Map(allThreadRuns(view, chat.id).map(run => [run.id, run]))
  const turnChanges = new Map<string, TurnFileChange[]>()
  for (const turn of page.turns) {
    if (turn.fileChanges?.length) turnChanges.set(turn.id, turn.fileChanges)
  }
  for (const run of runsById.values()) {
    const liveChanges = run.turn?.fileChanges ?? run.fileChanges
    if (liveChanges?.length) turnChanges.set(run.id, liveChanges)
  }

  if (runIdFilter && !turnChanges.has(runIdFilter) && !runsById.has(runIdFilter) && !page.turns.some(turn => turn.id === runIdFilter)) {
    throw new Error(`Run "${runIdFilter}" was not found in chat "${chat.id}".`)
  }

  type FileEntry = {
    path: string
    additions?: number
    deletions?: number
    runId?: string
    patchRef?: { runId: string; hash: string }
    inlinePatch?: string
  }

  const byPath = new Map<string, FileEntry>()
  let turnsWithChanges = 0
  for (const [turnId, changes] of turnChanges) {
    if (runIdFilter && turnId !== runIdFilter) continue
    const matching = changes.filter(change => !pathFilter || change.path.toLowerCase().includes(pathFilter))
    if (!matching.length) continue
    turnsWithChanges++
    for (const change of matching) {
      const existing = byPath.get(change.path)
      byPath.set(change.path, {
        path: change.path,
        additions: change.additions !== undefined ? (existing?.additions ?? 0) + change.additions : existing?.additions,
        deletions: change.deletions !== undefined ? (existing?.deletions ?? 0) + change.deletions : existing?.deletions,
        runId: turnId,
        patchRef: change.patch ?? existing?.patchRef,
      })
    }
  }

  // Fall back to saved thread files if no turn-level fileChanges exist.
  if (!byPath.size && !runIdFilter && chat.files.length) {
    for (const file of chat.files) {
      if (pathFilter && !file.file.toLowerCase().includes(pathFilter)) continue
      byPath.set(file.file, {
        path: file.file,
        additions: file.additions,
        deletions: file.deletions,
        inlinePatch: file.patch,
      })
    }
  }

  let patchBytes = 0
  let truncated = false
  const files: {
    path: string
    additions?: number
    deletions?: number
    runId?: string
    hasPatch: boolean
    patch?: string
    patchOmittedReason?: "sensitive_file" | "size_limit" | "unavailable"
  }[] = []

  for (const entry of byPath.values()) {
    const hasPatch = Boolean(entry.patchRef || entry.inlinePatch)
    const item: (typeof files)[number] = {
      path: entry.path,
      ...(entry.additions !== undefined ? { additions: entry.additions } : {}),
      ...(entry.deletions !== undefined ? { deletions: entry.deletions } : {}),
      ...(entry.runId ? { runId: entry.runId } : {}),
      hasPatch,
    }
    if (includePatches && hasPatch) {
      if (SENSITIVE_PATH.test(entry.path)) {
        item.patchOmittedReason = "sensitive_file"
      } else if (patchBytes >= MAX_TOTAL_PATCH_CHARS) {
        item.patchOmittedReason = "size_limit"
        truncated = true
      } else {
        try {
          const rawPatch = entry.patchRef
            ? await request<string>(`/runs/diff?${new URLSearchParams({ runId: entry.patchRef.runId, hash: entry.patchRef.hash })}`)
            : entry.inlinePatch ?? ""
          const remaining = MAX_TOTAL_PATCH_CHARS - patchBytes
          if (rawPatch.length > remaining) {
            item.patch = `${rawPatch.slice(0, remaining)}\n... [patch truncated]`
            patchBytes = MAX_TOTAL_PATCH_CHARS
            truncated = true
          } else {
            item.patch = rawPatch
            patchBytes += rawPatch.length
          }
        } catch {
          item.patchOmittedReason = "unavailable"
        }
      }
    }
    files.push(item)
  }

  return {
    chatId: chat.id,
    title: chat.title,
    checkout: checkoutOf(project, view, chat.id),
    files,
    turnsWithChanges,
    patchesIncluded: includePatches,
    truncated,
  }
}

async function handleStopRun(request: HubClient, args: Record<string, unknown>, options: McpOptions) {
  if (options.readOnly) throw new Error("This Helios MCP server is running in read-only mode.")
  const chatIdQuery = requiredString(args, "chatId")
  const requestedRunId = optionalString(args, "runId")?.trim() || undefined

  const [{ snapshot, workspaces }, view] = await Promise.all([
    fetchSnapshotAndDevices(request),
    request<RuntimeView>("/runtime"),
  ])
  const { chat } = resolveScopedChat(scopedProjects(snapshot, workspaces, options.projects), chatIdQuery)
  const runs = allThreadRuns(view, chat.id)
  if (requestedRunId && !runs.some(run => run.id === requestedRunId)) {
    throw new Error(`Run "${requestedRunId}" does not belong to chat "${chat.id}".`)
  }
  const activeOwn = runs.find(run => !run.assignmentId && activeRun(run.state))
  const target = requestedRunId
    ? runs.find(run => run.id === requestedRunId && activeRun(run.state))
    : activeOwn ?? runs.find(run => activeRun(run.state))
  const { tasks } = delegatedTasks(view, chat.id)
  const hasActiveChildren = !requestedRunId && tasks.some(task => task.state === "queued" || task.state === "preparing" || activeRun(task.state))

  if (!target && !hasActiveChildren) {
    return { chatId: chat.id, stopped: false, state: stateOf(view, chat.id), message: "No active run to stop." }
  }
  if (target?.state === "uncertain") {
    throw new Error("This run is uncertain and must be reconciled in Helios.")
  }

  // For a delegated chat with no non-assignment active run, pass its assignment run ID so /stop targets it.
  const stopRunId = requestedRunId ?? (!activeOwn && target?.assignmentId ? target.id : undefined)
  const updated = await request<RuntimeView>("/stop", {
    threadId: chat.id,
    ...(stopRunId ? { runId: stopRunId } : {}),
  })
  return {
    chatId: chat.id,
    ...(stopRunId ? { runId: stopRunId } : {}),
    stopped: true,
    state: stateOf(updated, chat.id),
    message: "Stop requested.",
  }
}

export async function callMcpTool(name: string, rawArgs: unknown, options: McpOptions): Promise<unknown> {
  const args = asObject(rawArgs)
  const request = createHubClient(options.dataDir)
  switch (name) {
    case "list_projects": return handleListProjects(request, args, options)
    case "list_chats": return handleListChats(request, args, options)
    case "read_chat": return handleReadChat(request, args, options)
    case "create_chat": return handleCreateChat(request, args, options)
    case "send_message": return handleSendMessage(request, args, options)
    case "get_status": return handleGetStatus(request, args, options)
    case "get_changes": return handleGetChanges(request, args, options)
    case "stop_run": return handleStopRun(request, args, options)
    default: throw new Error(`Unknown tool "${name}".`)
  }
}
