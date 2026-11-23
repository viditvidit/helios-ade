import { TeamWorkspaces } from "./teamDevices.ts"
import { realpathSync } from "node:fs"
import type { Store } from "./store.ts"
import type { Runtime } from "./runtime.ts"
import { activeRun } from "../src/shared/runtime.ts"
import type { Assignment } from "../src/shared/team.ts"

const open = (a: Assignment) => !["integrated", "cancelled", "failed"].includes(a.state)
export class Team {
  private store: Store
  private runtime: Runtime
  private workspaces: TeamWorkspaces
  private busy = false
  private timer: ReturnType<typeof setInterval>
  private locks = new Set<string>()
  constructor(store: Store, runtime: Runtime) {
    this.store = store; this.runtime = runtime; this.workspaces = new TeamWorkspaces(runtime.devices)
    store.db.exec("CREATE TABLE IF NOT EXISTS assignments(id TEXT PRIMARY KEY,thread_id TEXT NOT NULL,data TEXT NOT NULL)")
    for (const assignment of this.list()) if (["preparing", "integrating"].includes(assignment.state)) {
      assignment.error = "Hub restarted during a workspace operation. Inspect retained changes and reconcile; this operation was not repeated."
      assignment.state = "uncertain"; this.save(assignment)
    }
    for (const assignment of this.list()) if (assignment.state === "queued") {
      assignment.error = "This assignment was held during the delegation upgrade. Copy its task into a new delegation."
      this.save(assignment)
    }
    store.threadBusy = id => this.list(id).some(open)
    runtime.workspaceLockState = directory => {
      let checkout = directory
      try { checkout = realpathSync(directory) }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
      if (this.list().some(a => a.directory === checkout && a.state === "uncertain")) return "uncertain"
      if (this.locks.has(checkout)) return "busy"
    }
    runtime.participantWorkspace = id => this.list().find(a => a.workerId === id && a.workspace && !a.senderId)?.workspace
    this.timer = setInterval(() => void this.tick(), 1000)
    this.timer.unref()
  }
  list(threadId?: string): Assignment[] {
    return this.store.db.prepare("SELECT data FROM assignments ORDER BY rowid").all().map(row => JSON.parse(String(row.data)) as Assignment).filter(a => !threadId || a.threadId === threadId)
  }
  private save(a: Assignment) { this.store.db.prepare("INSERT INTO assignments VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data").run(a.id, a.threadId, JSON.stringify(a)) }
  private async tick() {
    if (this.busy) return
    this.busy = true
    try {
      for (const a of this.list()) {
        const run = this.runtime.view().runs.find(r => r.id === a.id)
        if (["running", "cancelling"].includes(a.state) && !run) { a.state = "uncertain"; a.error = "No run receipt. Reconcile before retrying."; this.save(a) }
        if (["running", "cancelling"].includes(a.state) && run) {
          if (run.state === "uncertain" && run.runtimeHostId) continue
          if (run.state === "uncertain") { a.state = "uncertain"; a.error = run.turn.error; this.save(a) }
          else if (!activeRun(run.state)) {
            if (a.state === "cancelling" || run.state !== "completed") { a.state = a.state === "cancelling" ? "cancelled" : "failed"; a.error = run.turn.error; this.save(a) }
            else if (a.senderId) { a.state = "integrated"; a.summary = "Peer reply delivered to the shared chat"; this.save(a) }
            else {
              try {
                const result = await this.workspaces.capture(a)
                a.tree = result.tree; a.patch = this.store.putArtifact(Buffer.from(result.patch)); a.summary = result.summary || "No file changes"; a.state = "review"; this.save(a)
              } catch (error) { a.state = "uncertain"; a.error = String(error); this.save(a) }
            }
          }
        }
      }
    } finally { this.busy = false }
  }
  async action(id: string, action: string) {
    const a = this.list().find(a => a.id === id)
    if (!a) throw new Error("Assignment unavailable")
    if (action === "review") {
      if (!a.patch) throw new Error("No captured result is available")
      return { assignments: this.list(a.threadId), patch: this.store.artifact(a.patch).toString("utf8") }
    }
    if (action === "cancel") {
      if (["queued", "review"].includes(a.state)) { a.state = "cancelled"; this.save(a) }
      else if (["running", "cancelling"].includes(a.state)) { a.state = "cancelling"; this.save(a); await this.runtime.stop(a.threadId, a.id) }
      else throw new Error("Only queued or running work can be cancelled. Retained workspaces are never deleted.")
    } else if (action === "integrate") {
      if (a.state === "integrated") return { assignments: this.list(a.threadId) }
      if (a.state !== "review" || !a.patch || !a.base) throw new Error("Review a completed result before integrating")
      if (this.locks.has(a.directory) || this.runtime.view().runs.some(r => r.threadId === a.threadId && activeRun(r.state) && !r.assignmentId)) throw new Error("Wait for project work to finish before integrating")
      const destination = a.integrationDirectory ?? a.directory
      if (this.runtime.view().runs.some(run => activeRun(run.state) && run.hostId === a.integrationHostId && run.executionDirectory === destination)) throw new Error("Wait for work on the integration checkout to finish")
      if (!a.integrationHostId && this.runtime.workspaceActive(destination)) throw new Error("Wait for work on the integration checkout to finish")
      this.locks.add(a.directory)
      try {
        await this.workspaces.checkIntegration(a)
        a.state = "integrating"; this.save(a)
        await this.workspaces.integrate(a, this.store.artifact(a.patch).toString("utf8"))
        a.state = "integrated"; a.error = undefined; this.save(a)
      } catch (error) {
        if (a.state === "integrating") { a.state = "uncertain"; a.error = String(error); this.save(a) }
        throw error
      } finally { this.locks.delete(a.directory) }
    } else if (action === "reconcile") {
      if (a.state !== "uncertain") throw new Error("Only uncertain work needs reconciliation")
      const run = this.runtime.view().runs.find(r => r.id === a.id)
      if (run && activeRun(run.state)) throw new Error("Reconcile the native run first")
      await this.workspaces.reconcile(a)
      if (a.tree && await this.workspaces.integrated(a)) a.state = "integrated"
      else { a.state = "failed"; a.error = "Work retained for manual review. No operation was repeated." }
      this.save(a)
    } else throw new Error("Unknown assignment action")
    return { assignments: this.list(a.threadId) }
  }
  close() { clearInterval(this.timer) }
}
