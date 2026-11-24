import { createHash } from "node:crypto"
import { record } from "./acp.ts"
import { projectRelativePath } from "../src/shared/projectReference.ts"
import type { ProjectAccess } from "./projectAccess.ts"
import { type CommandResult, type ProjectCommand, type ProjectCommandRunner, overlappingDirectories, validCommand } from "./projectCommandRunner.ts"
import type { Runtime } from "./runtime.ts"
import type { StoredRun } from "./orchestrationStore.ts"
import type { Store } from "./store.ts"
import type { Devices } from "./devices.ts"
import type { Hosts } from "./hosts.ts"
import { CATALOG_VERSION } from "../src/shared/runtime.ts"

type Operation = ProjectCommand & {
  runId: string
  hostId: string
  approval?: "requested" | "allowed" | "declined" | "cancelled" | "not required"
  state: "approval" | "running" | CommandResult["state"]
  result?: CommandResult
}

export function projectWritesAllowed(run: StoredRun) {
  if (run.request.mode === "plan" || run.request.operation) return false
  if (run.turn.providerKind === "codex" || !run.turn.providerKind) return true
  if (/^\s*\/(?:ask|plan)(?:\s|$)/i.test(run.request.prompt)) return false
  return ["agent", "build", "default", "supervised", "auto", "full", "turbo"].includes((run.agentMode ?? "").toLowerCase())
}

export class ProjectOperations {
  private store: Store
  private runtime: Runtime
  private access: ProjectAccess
  private runner: ProjectCommandRunner
  private devices: Devices
  private hosts: Hosts
  private dispatched = new Set<string>()
  private stopping = new Set<string>()
  private pending = new Map<string, Operation>()

  constructor(store: Store, runtime: Runtime, access: ProjectAccess, runner: ProjectCommandRunner, devices: Devices, hosts: Hosts) {
    this.store = store
    this.runtime = runtime
    this.access = access
    this.runner = runner
    this.devices = devices
    this.hosts = hosts
    store.db.exec("CREATE TABLE IF NOT EXISTS project_operations(id TEXT PRIMARY KEY, run_id TEXT NOT NULL, data TEXT NOT NULL)")
    for (const operation of this.rows()) {
      if (operation.state === "approval") this.finish(operation, { state: "cancelled", error: "The approval expired when the hub restarted." })
      if (operation.state === "running") this.finish(operation, { state: "uncertain", error: "The hub restarted during this command. Inspect its outcome before reconciling." })
      if (operation.state === "uncertain") this.pending.set(operation.id, operation)
    }
    runtime.projectWorkspaceLock = (directory, hostId) => {
      const matching = [...this.pending.values()].filter(op => op.hostId === hostId && overlappingDirectories(op.directory, directory))
      if (matching.some(op => op.state === "uncertain")) return "uncertain"
      if (matching.some(op => op.state === "running")) return "busy"
    }
    runtime.answerProjectCommand = (id, decision) => {
      const op = this.pending.get(id)
      if (!op || op.state !== "approval") return
      if (decision === "accept") {
        op.approval = "allowed"
        this.dispatch(op)
      } else {
        op.approval = decision === "cancel" ? "cancelled" : "declined"
        this.finish(op, { state: "cancelled", error: `The command was ${op.approval}.` })
      }
    }
    runtime.projectRunEnded = id => {
      for (const operation of this.pending.values()) if (operation.runId === id) {
        if (operation.state === "approval") this.finish(operation, { state: "cancelled", error: "The requesting turn ended." })
        else if (operation.state === "running") void this.stop(operation)
      }
    }
  }

  private rows() {
    return this.store.db.prepare("SELECT data FROM project_operations WHERE json_extract(data,'$.state') IN ('approval','running','uncertain')").all()
      .map(row => JSON.parse(String(row.data)) as Operation)
  }
  private saved(id: string): Operation | undefined {
    const row = this.store.db.prepare("SELECT data FROM project_operations WHERE id=?").get(id)
    return row ? JSON.parse(String(row.data)) as Operation : undefined
  }
  private save(operation: Operation) {
    this.store.db.prepare("INSERT INTO project_operations VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data")
      .run(operation.id, operation.runId, JSON.stringify(operation))
    if (["approval", "running", "uncertain"].includes(operation.state)) this.pending.set(operation.id, operation)
    else this.pending.delete(operation.id)
  }
  private finish(operation: Operation, result: CommandResult) {
    this.save({ ...operation, state: result.state, result })
  }
  private result(op: Operation) {
    return { hostId: op.hostId, computer: this.access.name(op.hostId), directory: op.directory, cwd: op.cwd, command: op.command, approval: op.approval, ...(op.result ?? { state: op.state }) }
  }
  private call<TResult>(operation: Operation, action: "start" | "stop" | "reconcile", input: Record<string, unknown> = {}) {
    return this.devices.call<TResult>(operation.hostId, "/device/project-command", { id: operation.id, action, ...input })
  }

  start(run: StoredRun, args: unknown) {
    const input = record(args)
    if (run.state !== "running" || run.stopRequested) throw new Error("The requesting turn is no longer active")
    if (!projectWritesAllowed(run)) throw new Error("This mode can inspect project folders. Use a write-capable mode to run commands.")
    const cwd = input.cwd ?? ""
    if (typeof input.id !== "string" || !/^[\w-]{1,120}$/.test(input.id) || !validCommand(input.command) || !projectRelativePath(cwd) || cwd.length > 4096) throw new Error("Provide a stable operation ID, a relative working directory, and a command")
    const id = "project-" + createHash("sha256").update(JSON.stringify([run.id, input.id])).digest("hex")
    const previous = this.saved(id)
    if (previous) {
      if (previous.hostId !== input.hostId || previous.directory !== input.directory || previous.cwd !== cwd ||
        JSON.stringify(previous.command) !== JSON.stringify(input.command)) throw new Error("Project command identity reused with different parameters")
      return this.result(previous)
    }
    const target = this.access.target(run, input, true)
    const command = input.command
    const automatic = (!run.turn.providerKind || run.turn.providerKind === "codex") &&
      (run.request.permission === "auto" || run.request.permission === "full")
    const operation: Operation = { id, runId: run.id, ...target, command, cwd, state: "approval", approval: automatic ? "not required" : "requested" }
    this.save(operation)
    if (automatic) this.dispatch(operation)
    else this.runtime.addProjectApproval(run, id, {
      command: command.map(part => JSON.stringify(part)).join(" "), cwd: cwd ? `${target.directory}/${cwd}` : target.directory,
      computer: this.access.name(target.hostId), directory: target.directory,
    })
    return this.result(this.saved(id)!)
  }

  private dispatch(operation: Operation) {
    try {
      const run = this.runtime.recordedRun(operation.runId)
      if (!run || run.state !== "running" || run.stopRequested || !projectWritesAllowed(run)) throw new Error("The requesting turn is no longer allowed to start a command")
      this.access.target(run, operation, true)
      const { id, hostId, directory, cwd, command } = operation
      const conflicts = this.runtime.projectWorkspaceLock(directory, hostId) || this.runtime.activeProjectWriter(directory, hostId) ||
        (hostId === "local" && (this.runtime.workspaceLocked(directory) || this.runtime.workspaceActive(directory))) ||
        this.hosts.pending().some(p => (p.hostId ?? "local") === hostId && overlappingDirectories(p.directory, directory))
      if (conflicts) throw new Error("Resolve active or uncertain work in the target checkout")
      if (hostId !== "local" && this.devices.connection(hostId).catalog?.version !== CATALOG_VERSION) {
        throw new Error("Reconnect the target computer in Settings → Devices to update its Helios service")
      }
      const cmd = { id, directory, cwd, command }
      operation.state = "running"
      this.save(operation)
      const request = hostId === "local" ? this.runner.start(cmd, true) : this.call<CommandResult>(operation, "start", cmd)
      this.dispatched.add(id)
      void request.then(result => this.settle(operation, result), error => this.settle(operation, { state: "uncertain", error: String(error) }))
        .finally(() => this.dispatched.delete(id)).catch(() => {})
    } catch (error) {
      this.finish(operation, { state: "failed", error: error instanceof Error ? error.message : String(error) })
    }
  }

  private settle(operation: Operation, result: CommandResult) {
    if (this.pending.get(operation.id)?.state === "running") this.finish(operation, result)
  }

  private async stop(operation: Operation) {
    if (this.stopping.has(operation.id)) return
    this.stopping.add(operation.id)
    try {
      const result = operation.hostId === "local" ? await this.runner.stop(operation.id) : await this.call<CommandResult>(operation, "stop")
      this.settle(operation, result)
    } catch (error) {
      this.settle(operation, { state: "uncertain", error: String(error) })
    } finally { this.stopping.delete(operation.id) }
  }

  uncertain() {
    return [...this.pending.values()].filter(op => op.state === "uncertain").map(op => ({ id: op.id, directory: op.directory, hostId: op.hostId }))
  }

  async reconcile(id: string) {
    const op = this.pending.get(id)
    if (!op || op.state !== "uncertain" || this.dispatched.has(id) || this.stopping.has(id)) throw new Error("Wait for the command or its connection to settle before reconciling")
    const result = op.hostId === "local" ? await this.runner.reconcile(id) : await this.call<CommandResult>(op, "reconcile")
    this.finish(op, result)
  }

  close() { return Promise.allSettled([...this.pending.values()].filter(op => op.state === "running").map(op => this.stop(op))) }
}
