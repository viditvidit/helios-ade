import { accountDevice } from "../src/shared/devices.ts"
import { TeamWorkspaces } from "./teamDevices.ts"
import { join } from "node:path"
import { realpathSync } from "node:fs"
import type { Store } from "./store.ts"
import type { Runtime } from "./runtime.ts"
import { activeRun } from "../src/shared/runtime.ts"
import type { Assignment, AssignmentInput } from "../src/shared/team.ts"

const open = (a: Assignment) => !["integrated", "cancelled", "failed"].includes(a.state)
export class Team {
  private store: Store
  private runtime: Runtime
  private workspaces: TeamWorkspaces
  private busy = false
  private timer: ReturnType<typeof setInterval>
  private locks = new Set<string>()
  constructor(store: Store, runtime: Runtime, directory: string) {
    this.store = store; this.runtime = runtime; this.workspaces = new TeamWorkspaces(join(directory, "contributors"), runtime.devices)
    store.db.exec("CREATE TABLE IF NOT EXISTS assignments(id TEXT PRIMARY KEY,thread_id TEXT NOT NULL,data TEXT NOT NULL)")
    for (const assignment of this.list()) if (["preparing", "integrating"].includes(assignment.state)) {
      assignment.error = "Hub restarted during a workspace operation. Inspect retained changes and reconcile; this operation was not repeated."
      assignment.state = "uncertain"; this.save(assignment)
    }
    store.threadBusy = id => this.list(id).some(open)
    runtime.workspaceLockState = directory => {
      const checkout = realpathSync(directory)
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
  assign(input: AssignmentInput, parentRunId?: string) {
    if (!input || !/^[\w-]{1,100}$/.test(input.id) || typeof input.prompt !== "string" || !input.prompt.trim() || input.prompt.length > 100_000 || !["plan", "build"].includes(input.mode)) throw new Error("Enter a bounded assignment")
    const previous = this.list().find(a => a.id === input.id)
    if (previous) {
      for (const key of ["threadId", "leadId", "workerId", "prompt", "mode", "computerId"] as const) if (previous[key] !== input[key]) throw new Error("Assignment identity reused")
      return this.list(input.threadId)
    }
    const members = this.runtime.participants.list(input.threadId)
    if (!members.length || members[0].id !== input.leadId) throw new Error("The first participant leads this chat")
    if (input.workerId === input.leadId || !members.some(p => p.id === input.workerId)) throw new Error("Choose another participant as worker")
    if (input.mode === "plan" && !this.runtime.supportsReadOnly(members.find(member => member.id === input.workerId)!.accountId)) throw new Error("Choose Build or a participant that supports read-only Plan")
    if (this.list().some(a => a.workerId === input.workerId && open(a))) throw new Error("Review or resolve this worker's previous assignment first")
    if (members.find(p => p.id === input.workerId)?.nativeId && !this.list().some(a => a.workerId === input.workerId && !a.senderId)) throw new Error("Add a new participant for isolated work; existing sessions keep their workspace")
    const project = this.store.db.prepare("SELECT p.directory FROM projects p JOIN threads t ON t.project_id=p.id WHERE t.id=?").get(input.threadId)
    if (!project) throw new Error("Save the chat before assigning work")
    const workerHost = accountDevice(members.find(p => p.id === input.workerId)!.accountId)?.hostId
    const leadHost = accountDevice(members[0].accountId)?.hostId
    const integrationHost = input.computerId === "local" ? undefined : input.computerId ?? leadHost
    const computeHost = integrationHost && this.runtime.executionHosts?.host(integrationHost).accountSource === "local" ? integrationHost : undefined
    const previousWorktree = this.list().find(a => a.workerId === input.workerId && a.workspace && !a.senderId)
    const executionHost = previousWorktree ? previousWorktree.executionHostId ?? previousWorktree.runtimeHostId : workerHost ?? computeHost
    const workerDirectory = previousWorktree?.deviceDirectory ?? (executionHost ? this.runtime.devices!.location(input.threadId, executionHost).directory : undefined)
    const leadLocation = integrationHost ? this.runtime.devices!.location(input.threadId, integrationHost) : undefined
    this.save({ ...input, parentRunId, runtimeHostId: workerHost, executionHostId: executionHost, deviceDirectory: workerDirectory, integrationHostId: integrationHost, integrationDirectory: leadLocation?.directory, directory: realpathSync(String(project.directory)), state: "queued", createdAt: Date.now() })
    void this.tick(); return this.list(input.threadId)
  }
  message(input: { id: string; threadId: string; recipientId: string; prompt: string }, sender?: { id: string; runId: string }) {
    if (!input || !/^[\w-]{1,100}$/.test(input.id) || typeof input.prompt !== "string" || !input.prompt.trim() || input.prompt.length > 100_000) throw new Error("Enter a bounded peer message")
    const members = this.runtime.participants.list(input.threadId)
    const recipient = members.find(p => p.id === input.recipientId)
    const author = sender ? members.find(p => p.id === sender.id) : undefined
    if (!recipient || (sender && !author) || recipient.id === sender?.id) throw new Error("Choose another participant in this chat")
    const previous = this.list().find(a => a.id === input.id)
    if (previous) {
      if (previous.threadId !== input.threadId || previous.workerId !== input.recipientId || previous.prompt !== input.prompt || previous.senderId !== (sender?.id ?? "user")) throw new Error("Message identity reused")
      return this.list(input.threadId)
    }
    if (!this.runtime.supportsReadOnly(recipient.accountId)) throw new Error("This recipient cannot enforce read-only peer turns. Send a direct chat turn instead.")
    const parent = sender && this.list().find(a => a.id === sender.runId)
    const depth = sender ? (parent?.depth ?? 0) + 1 : 0
    const rootId = parent?.rootId ?? sender?.runId ?? input.id
    if (depth > 3 || this.list().filter(a => a.rootId === rootId).length >= 12) throw new Error("Peer follow-up budget reached. Ask the user to start a new exchange.")
    const project = this.store.db.prepare("SELECT p.directory FROM projects p JOIN threads t ON t.project_id=p.id WHERE t.id=?").get(input.threadId)
    if (!project) throw new Error("Save this chat before messaging peers")
    const runtimeHostId = accountDevice(recipient.accountId)?.hostId
    const location = runtimeHostId ? this.runtime.devices!.location(input.threadId, runtimeHostId) : undefined
    this.save({ parentRunId: sender?.runId, runtimeHostId, deviceDirectory: location?.directory, id: input.id, threadId: input.threadId, leadId: members[0].id, workerId: recipient.id, prompt: input.prompt, mode: "plan", senderId: sender?.id ?? "user", senderName: author?.name ?? "You", depth, rootId, directory: realpathSync(String(project.directory)), state: "queued", createdAt: Date.now() })
    void this.tick(); return this.list(input.threadId)
  }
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
        if (a.state !== "queued") continue
        const active = this.runtime.view().runs.filter(r => activeRun(r.state))
        if (active.length >= 3 || active.some(r => r.participantId === a.workerId) || this.locks.has(a.directory)) continue
        this.locks.add(a.directory); a.state = "preparing"; this.save(a)
        try {
          if (!a.senderId && active.some(r => r.threadId === a.threadId && !r.assignmentId)) { a.state = "queued"; this.save(a); continue }
          const old = this.list().find(v => v.id !== a.id && v.workerId === a.workerId && v.workspace && !v.senderId)
          if (a.senderId) {
            a.workspace = old?.workspace ?? a.deviceDirectory ?? a.directory
            a.executionHostId = old?.executionHostId ?? a.runtimeHostId
          }
          else Object.assign(a, await this.workspaces.prepare(a, old))
          const host = a.executionHostId ?? a.runtimeHostId
          if (a.senderId && this.runtime.workspaceActive(a.workspace!, true, host)) { a.state = "queued"; this.save(a); continue }
          this.save(a)
          const worker = this.runtime.participants.list(a.threadId).find(p => p.id === a.workerId)!
          this.runtime.start({ id: a.id, threadId: a.threadId, participantId: worker.id, directory: host ? a.directory : a.workspace!, computerId: host ?? (!a.senderId || old ? "local" : undefined), prompt: a.prompt, mode: a.mode, modelId: worker.modelId }, a)
          a.state = "running"; this.save(a)
        } catch (error) { a.state = (a.executionHostId || a.runtimeHostId) && !a.senderId ? "uncertain" : "failed"; a.error = String(error); this.save(a) }
        finally { this.locks.delete(a.directory) }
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
