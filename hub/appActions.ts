// Durable receipts for app actions agents request through the context bridge.
import { createHash } from "node:crypto"
import { record } from "./acp.ts"
import { ComposioError } from "./composio.ts"
import { projectWritesAllowed } from "./workspaceApproval.ts"
import type { AppConnections } from "./appConnections.ts"
import type { StoredRun } from "./orchestrationStore.ts"
import type { Runtime } from "./runtime.ts"
import type { Store } from "./store.ts"

type Action = {
  id: string
  runId: string
  connectionId: string
  app: string
  tool: string
  arguments: Record<string, unknown>
  readOnly: boolean
  approval: "requested" | "allowed" | "declined" | "cancelled" | "not required"
  state: "approval" | "running" | "completed" | "failed" | "cancelled" | "uncertain"
  error?: string
  /** Artifact hash of the full provider response. */
  artifact?: string
  preview?: string
}

const RESULT_LIMIT = 60_000

export class AppActions {
  private store: Store
  private runtime: Runtime
  private apps: AppConnections
  private pending = new Map<string, Action>()

  constructor(store: Store, runtime: Runtime, apps: AppConnections) {
    this.store = store; this.runtime = runtime; this.apps = apps
    store.db.exec("CREATE TABLE IF NOT EXISTS app_actions(id TEXT PRIMARY KEY, run_id TEXT NOT NULL, data TEXT NOT NULL)")
    for (const row of store.db.prepare("SELECT data FROM app_actions WHERE json_extract(data,'$.state') IN ('approval','running')").all()) {
      const action = JSON.parse(String(row.data)) as Action
      this.save(action.state === "approval"
        ? { ...action, state: "cancelled", approval: "cancelled", error: "The approval expired when the hub restarted." }
        : { ...action, state: "uncertain", error: "The hub restarted while this action ran. Check the app before trying again." })
    }
    // Project commands and app actions share the hub approval card and its answer and run-ended hooks.
    const answer = runtime.answerProjectCommand
    runtime.answerProjectCommand = (id, decision) => this.pending.has(id) ? this.answer(id, decision) : answer(id, decision)
    const ended = runtime.projectRunEnded
    runtime.projectRunEnded = id => {
      ended(id)
      for (const action of this.pending.values()) if (action.runId === id && action.state === "approval") this.save({ ...action, state: "cancelled", approval: "cancelled", error: "The requesting turn ended." })
    }
  }

  private projectId(run: StoredRun) {
    return String(this.store.db.prepare("SELECT project_id FROM threads WHERE id=?").get(run.threadId)?.project_id ?? "")
  }
  private saved(id: string) {
    const row = this.store.db.prepare("SELECT data FROM app_actions WHERE id=?").get(id)
    return row ? JSON.parse(String(row.data)) as Action : undefined
  }
  private save(action: Action) {
    this.store.db.prepare("INSERT INTO app_actions VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data").run(action.id, action.runId, JSON.stringify(action))
    if (action.state === "approval" || action.state === "running") this.pending.set(action.id, action)
    else this.pending.delete(action.id)
  }
  private result(action: Action) {
    return { state: action.state, connectionId: action.connectionId, app: action.app, tool: action.tool, approval: action.approval,
      ...(action.error && { error: action.error }), ...(action.preview !== undefined && { data: action.preview }) }
  }

  search(run: StoredRun, args: unknown) {
    return this.apps.search(this.projectId(run), record(args))
  }

  start(run: StoredRun, args: unknown) {
    const input = record(args)
    if (run.state !== "running" || run.stopRequested) throw new Error("The requesting turn is no longer active")
    if (typeof input.id !== "string" || !/^[\w-]{1,120}$/.test(input.id) || typeof input.connectionId !== "string" || typeof input.tool !== "string") {
      throw new Error("Provide a stable operation ID, a connectionId, and a tool from helios_apps_search")
    }
    const parameters = record(input.arguments)
    const id = "app-" + createHash("sha256").update(JSON.stringify([run.id, input.id])).digest("hex")
    const previous = this.saved(id)
    if (previous) {
      if (previous.connectionId !== input.connectionId || previous.tool !== input.tool || JSON.stringify(previous.arguments) !== JSON.stringify(parameters)) {
        throw new Error("App action identity reused with different parameters")
      }
      return this.result(previous)
    }
    if (!this.apps.projectConnections(this.projectId(run)).includes(input.connectionId)) {
      throw new Error("This app account is not enabled for this project. Use a connection listed by helios_apps_search.")
    }
    const { connection, tool } = this.apps.action(input.connectionId, input.tool)
    if (!tool.readOnly && !projectWritesAllowed(run)) throw new Error("This mode can only run read-only app actions. Switch to a write-capable mode to change app data.")
    const automatic = tool.readOnly || ((!run.turn.providerKind || run.turn.providerKind === "codex") &&
      (run.request.permission === "auto" || run.request.permission === "full"))
    const action: Action = { id, runId: run.id, connectionId: connection.id, app: connection.name, tool: tool.name, arguments: parameters,
      readOnly: tool.readOnly, approval: automatic ? "not required" : "requested", state: "approval" }
    this.save(action)
    if (automatic) this.dispatch(action)
    else this.runtime.addProjectApproval(run, id, {
      reason: `${connection.name}${connection.identity?.email || connection.identity?.name ? ` (${connection.identity.email ?? connection.identity.name})` : ""} · ${tool.name}\n${tool.description.slice(0, 600)}`,
      app: connection.name, account: connection.identity, tool: tool.name, arguments: parameters,
    })
    return this.result(this.saved(id)!)
  }

  private answer(id: string, decision: "accept" | "acceptForChat" | "decline" | "cancel") {
    const action = this.pending.get(id)
    if (!action || action.state !== "approval") return
    if (decision === "accept" || decision === "acceptForChat") this.dispatch({ ...action, approval: "allowed" })
    else {
      const approval = decision === "cancel" ? "cancelled" : "declined"
      this.save({ ...action, approval, state: "cancelled", error: `The user ${approval} this action.` })
    }
  }

  private dispatch(action: Action) {
    const run = this.runtime.recordedRun(action.runId)
    if (!run || run.state !== "running" || run.stopRequested) {
      this.save({ ...action, state: "cancelled", error: "The requesting turn ended before the action ran." })
      return
    }
    // The account may have been turned off for the project while the action waited for approval.
    if (!this.apps.projectConnections(this.projectId(run)).includes(action.connectionId)) {
      this.save({ ...action, state: "cancelled", error: "This account was turned off for the project before the action ran." })
      return
    }
    const running: Action = { ...action, state: "running" }
    this.save(running)
    void this.apps.execute(action.connectionId, action.tool, action.arguments).then(result => {
      const text = JSON.stringify(result.data ?? null)
      const artifact = this.store.putArtifact(Buffer.from(text))
      this.save({ ...running, state: "completed", artifact,
        preview: text.length > RESULT_LIMIT ? `${text.slice(0, RESULT_LIMIT)}\n[Truncated ${text.length - RESULT_LIMIT} characters. Narrow the request or page through results.]` : text })
    }, error => {
      // Checks before sending are never uncertain. A lost or failed write may have reached the app.
      const uncertain = !action.readOnly && (!(error instanceof ComposioError) || error.uncertain)
      const response = error instanceof ComposioError && error.response !== undefined ? this.store.putArtifact(Buffer.from(JSON.stringify(error.response))) : undefined
      this.save({ ...running, state: uncertain ? "uncertain" : "failed", ...(response && { artifact: response }),
        error: `${error instanceof Error ? error.message : String(error)}${uncertain ? " The outcome is unknown. Check the app before trying again." : ""}` })
    })
  }
}
