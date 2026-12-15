// Durable receipts, project scoping, and approval cards for relayed shared MCP tool calls.
import { createHash } from "node:crypto"
import { record } from "./acp.ts"
import { McpCallError } from "./mcpClient.ts"
import type { McpServers } from "./mcpServers.ts"
import type { StoredRun } from "./orchestrationStore.ts"
import type { Runtime } from "./runtime.ts"
import type { Store } from "./store.ts"
import { projectWritesAllowed } from "./workspaceApproval.ts"

type McpAction = {
  id: string
  runId: string
  threadId: string
  modeKey: string
  serverId: string
  serverName: string
  tool: string
  relayedName: string
  arguments: Record<string, unknown>
  trustedReadOnly: boolean
  approval: "requested" | "allowed" | "declined" | "cancelled" | "not required"
  state: "approval" | "running" | "completed" | "failed" | "cancelled" | "uncertain"
  error?: string
  /** Artifact hash of the full MCP tool response. */
  artifact?: string
  preview?: string
  /** The server's own result content and error flag, kept for the native relay when small enough. */
  content?: unknown[]
  isError?: boolean
}

const RESULT_LIMIT = 60_000
/** Native content (for example screenshots) is relayed as-is up to this size. */
const CONTENT_LIMIT = 8 * 1024 * 1024

const runModeKey = (run: StoredRun) => `${run.request.mode}:${run.request.permission ?? ""}:${run.agentMode ?? ""}`

export class McpActions {
  private store: Store
  private runtime: Runtime
  private servers: McpServers
  private pending = new Map<string, McpAction>()
  /** In-memory chat grants: lost on hub restart and cleared whenever the chat's mode changes. */
  private chatGrants = new Map<string, { modeKey: string; runId: string; tools: Set<string> }>()

  constructor(store: Store, runtime: Runtime, servers: McpServers) {
    this.store = store
    this.runtime = runtime
    this.servers = servers
    servers.onEndpointChange = serverId => {
      for (const grant of this.chatGrants.values()) for (const tool of [...grant.tools]) if (tool.startsWith(`${serverId}:`)) grant.tools.delete(tool)
    }
    store.db.exec("CREATE TABLE IF NOT EXISTS mcp_actions(id TEXT PRIMARY KEY, run_id TEXT NOT NULL, data TEXT NOT NULL)")
    for (const row of store.db.prepare("SELECT data FROM mcp_actions WHERE json_extract(data,'$.state') IN ('approval','running')").all()) {
      const action = JSON.parse(String(row.data)) as McpAction
      this.save(action.state === "approval"
        ? { ...action, state: "cancelled", approval: "cancelled", error: "The approval expired when the hub restarted." }
        : { ...action, state: "uncertain", error: "The hub restarted while this MCP tool ran. Check the server before trying again." })
    }
    const answer = runtime.answerProjectCommand
    runtime.answerProjectCommand = (id, decision) => this.pending.has(id) ? this.answer(id, decision) : answer(id, decision)
    const ended = runtime.projectRunEnded
    runtime.projectRunEnded = id => {
      ended(id)
      for (const action of this.pending.values()) {
        if (action.runId === id && action.state === "approval") {
          this.save({ ...action, state: "cancelled", approval: "cancelled", error: "The requesting turn ended." })
        }
      }
    }
  }

  private projectId(run: StoredRun) {
    return String(this.store.db.prepare("SELECT project_id FROM threads WHERE id=?").get(run.threadId)?.project_id ?? "")
  }

  private saved(id: string) {
    const row = this.store.db.prepare("SELECT data FROM mcp_actions WHERE id=?").get(id)
    return row ? JSON.parse(String(row.data)) as McpAction : undefined
  }

  private save(action: McpAction) {
    this.store.db.prepare("INSERT INTO mcp_actions VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data")
      .run(action.id, action.runId, JSON.stringify(action))
    if (action.state === "approval" || action.state === "running") this.pending.set(action.id, action)
    else this.pending.delete(action.id)
  }

  private result(action: McpAction) {
    return {
      state: action.state,
      server: action.serverName,
      tool: action.tool,
      relayedName: action.relayedName,
      approval: action.approval,
      ...(action.error && { error: action.error }),
      ...(action.preview !== undefined && { data: action.preview }),
      ...(action.content && { content: action.content, isError: action.isError ?? false }),
    }
  }

  private hasChatGrant(threadId: string, modeKey: string, toolKey: string): boolean {
    const entry = this.chatGrants.get(threadId)
    if (!entry) return false
    // Any turn since the grant that ran in another mode ends it, even if that turn made no MCP calls.
    const runs = this.runtime.recordedRuns(threadId)
    const since = runs.findIndex(run => run.id === entry.runId)
    if (entry.modeKey !== modeKey || since < 0 || runs.slice(since).some(run => runModeKey(run) !== entry.modeKey)) {
      this.chatGrants.delete(threadId)
      return false
    }
    return entry.tools.has(toolKey)
  }

  private addChatGrant(threadId: string, modeKey: string, runId: string, toolKey: string) {
    const existing = this.chatGrants.get(threadId)
    if (!existing || existing.modeKey !== modeKey) {
      this.chatGrants.set(threadId, { modeKey, runId, tools: new Set([toolKey]) })
    } else {
      existing.tools.add(toolKey)
    }
  }

  listTools(run: StoredRun) {
    return this.servers.enabledToolsForProject(this.projectId(run)).map(tool => ({
      name: tool.relayedName,
      description: tool.description,
      inputSchema: tool.inputSchema,
      ...(tool.trustedReadOnly ? { annotations: { readOnlyHint: true } } : {}),
    }))
  }

  /** Fallback search for sessions that cannot attach a second MCP server. */
  search(run: StoredRun, args: unknown) {
    const input = record(args)
    const query = typeof input.query === "string" ? input.query.trim().toLowerCase() : ""
    const tools = this.servers.enabledToolsForProject(this.projectId(run))
    const matches = query
      ? tools.filter(t => `${t.relayedName} ${t.serverName} ${t.toolName} ${t.description}`.toLowerCase().includes(query))
      : tools
    return {
      tools: matches.slice(0, 30).map(t => ({
        name: t.relayedName,
        server: t.serverName,
        tool: t.toolName,
        description: t.description,
        trustedReadOnly: t.trustedReadOnly,
        inputSchema: t.inputSchema,
      })),
    }
  }

  start(run: StoredRun, args: unknown) {
    const input = record(args)
    if (run.state !== "running" || run.stopRequested) throw new Error("The requesting turn is no longer active")
    if (typeof input.id !== "string" || !/^[\w-]{1,120}$/.test(input.id) || typeof input.name !== "string") {
      throw new Error("Provide a stable operation ID and an enabled MCP tool name.")
    }
    const parameters = record(input.arguments)
    const id = "mcp-" + createHash("sha256").update(JSON.stringify([run.id, input.id])).digest("hex")
    const previous = this.saved(id)
    if (previous) {
      if (previous.relayedName !== input.name || JSON.stringify(previous.arguments) !== JSON.stringify(parameters)) {
        throw new Error("MCP operation identity reused with different parameters")
      }
      return this.result(previous)
    }

    const project = this.projectId(run)
    const resolved = this.servers.resolveEnabledTool(project, input.name)
    if (!resolved) throw new Error("This MCP tool is not enabled for this project.")

    const modeKey = runModeKey(run)
    // Clear any prior chat grants if the chat changed mode.
    const existingGrant = this.chatGrants.get(run.threadId)
    if (existingGrant && existingGrant.modeKey !== modeKey) this.chatGrants.delete(run.threadId)

    if (!resolved.trustedReadOnly && !projectWritesAllowed(run)) {
      throw new Error("This mode can only run trusted read-only MCP tools. Switch to a write-capable mode to run this tool.")
    }

    const toolKey = `${resolved.serverId}:${resolved.toolName}`
    const codexAuto = (!run.turn.providerKind || run.turn.providerKind === "codex") &&
      (run.request.permission === "auto" || run.request.permission === "full")
    const automatic = resolved.trustedReadOnly || codexAuto || this.hasChatGrant(run.threadId, modeKey, toolKey)

    const action: McpAction = {
      id,
      runId: run.id,
      threadId: run.threadId,
      modeKey,
      serverId: resolved.serverId,
      serverName: resolved.serverName,
      tool: resolved.toolName,
      relayedName: resolved.relayedName,
      arguments: parameters,
      trustedReadOnly: resolved.trustedReadOnly,
      approval: automatic ? "not required" : "requested",
      state: "approval",
    }
    this.save(action)
    if (automatic) {
      this.dispatch(action)
    } else {
      this.runtime.addProjectApproval(run, id, {
        reason: `${resolved.serverName} · ${resolved.toolName}${resolved.description ? `\n${resolved.description.slice(0, 600)}` : ""}`,
        app: `MCP · ${resolved.serverName}`,
        mcpServer: resolved.serverName,
        tool: resolved.toolName,
        arguments: parameters,
      }, [
        { id: "cancel", label: "Cancel turn" },
        { id: "decline", label: "Decline" },
        { id: "accept", label: "Allow once" },
        { id: "acceptForChat", label: "Allow for this chat" },
      ])
    }
    return this.result(this.saved(id)!)
  }

  private answer(id: string, decision: "accept" | "acceptForChat" | "decline" | "cancel") {
    const action = this.pending.get(id)
    if (!action || action.state !== "approval") return
    if (decision === "accept" || decision === "acceptForChat") {
      if (decision === "acceptForChat") {
        this.addChatGrant(action.threadId, action.modeKey, action.runId, `${action.serverId}:${action.tool}`)
      }
      this.dispatch({ ...action, approval: "allowed" })
    } else {
      const approval = decision === "cancel" ? "cancelled" : "declined"
      this.save({ ...action, approval, state: "cancelled", error: `The user ${approval} this MCP tool call.` })
    }
  }

  private dispatch(action: McpAction) {
    const run = this.runtime.recordedRun(action.runId)
    if (!run || run.state !== "running" || run.stopRequested) {
      this.save({ ...action, state: "cancelled", error: "The requesting turn ended before the MCP tool ran." })
      return
    }
    // Re-verify project enablement in case the server or tool was turned off while waiting for approval.
    if (!this.servers.resolveEnabledTool(this.projectId(run), action.relayedName)) {
      this.save({ ...action, state: "cancelled", error: "This MCP tool was turned off for the project before it ran." })
      return
    }
    const running: McpAction = { ...action, state: "running" }
    this.save(running)
    void this.servers.callTool(action.serverId, action.tool, action.arguments).then(result => {
      const text = JSON.stringify(result ?? null)
      const artifact = this.store.putArtifact(Buffer.from(text))
      const native = record(result)
      const content = Array.isArray(native.content) && text.length <= CONTENT_LIMIT ? native.content : undefined
      this.save({
        ...running,
        state: "completed",
        artifact,
        ...(content && { content, isError: native.isError === true }),
        preview: text.length > RESULT_LIMIT
          ? `${text.slice(0, RESULT_LIMIT)}\n[Truncated ${text.length - RESULT_LIMIT} characters. Narrow the request or page through results.]`
          : text,
      })
    }, error => {
      const uncertain = !action.trustedReadOnly && (!(error instanceof McpCallError) || error.uncertain)
      this.save({
        ...running,
        state: uncertain ? "uncertain" : "failed",
        error: `${error instanceof Error ? error.message : String(error)}${uncertain ? " The outcome is unknown. Check the server before trying again." : ""}`,
      })
    })
  }
}
