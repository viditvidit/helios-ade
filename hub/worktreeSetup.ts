import { createHash, randomUUID } from "node:crypto"
import type { RunRequest, SetupView } from "../src/shared/runtime.ts"
import type { Store } from "./store.ts"
import type { Runtime } from "./runtime.ts"
import type { HostTerminals } from "./hostTerminals.ts"
import { UncertainWorkError } from "./queuedRuns.ts"
import { config, defaults, launch } from "./setupTerminal.ts"

type Job = SetupView & { request?: RunRequest; stopped?: boolean; cancelled?: boolean }
type Target = Pick<Job, "threadId" | "parent" | "directory" | "checkout" | "computerId">
const key = (job: Pick<Target, "computerId" | "checkout">) => JSON.stringify([job.computerId, job.checkout])
const digest = (job: Job) => createHash("sha256").update(JSON.stringify(config(job))).digest("hex")

export class WorktreeSetup {
  private jobs = new Map<string, Job>()
  private launches = new Map<string, Promise<unknown>>()
  private store: Store
  private runtime: Runtime
  private terminals: HostTerminals
  constructor(store: Store, runtime: Runtime, terminals: HostTerminals) {
    this.store = store; this.runtime = runtime; this.terminals = terminals
    store.db.exec(`CREATE TABLE IF NOT EXISTS setup_jobs(id TEXT PRIMARY KEY,data TEXT);
      CREATE TABLE IF NOT EXISTS setup_preferences(repo TEXT PRIMARY KEY,override TEXT,approval TEXT)`)
    runtime.setup = this
    const busy = store.threadBusy
    store.threadBusy = id => busy(id) || (this.jobs.has(id) && this.jobs.get(id)?.state !== "done")
    for (const row of store.db.prepare("SELECT data FROM setup_jobs").all()) {
      const job: Job = JSON.parse(String(row.data))
      if (job.request && runtime.recordedRun(job.request.id)) {
        job.request = undefined
        job.state = "done"
        job.output = undefined
      } else if (["checking","running"].includes(job.state)) {
        job.state = "uncertain"
        job.error = "Hub restarted. Verify the command has ended before reconciling."
      }
      this.save(job)
    }
    const prior = runtime.workspaceLockState
    runtime.workspaceLockState = directory => prior(directory) ?? this.lock(directory, "local")
  }
  lock(directory: string, computerId: string) {
    for (const job of this.jobs.values()) if (job.directory === directory && job.computerId === computerId && job.state !== "done")
      return job.state === "uncertain" ? "uncertain" : "busy"
  }
  /** Ends setup for a task stopped before launch. Throws until the command is known to have ended, and keeps the checkout reserved meanwhile. */
  async cancel(threadId: string) {
    const job = this.jobs.get(threadId)
    if (!job || job.state === "done") return
    if (job.state === "uncertain") throw new UncertainWorkError("Worktree setup may still be running. Open this chat to reconcile it.")
    if (job.state === "running") await this.stop(job)
    Object.assign(job, { cancelled: true, request: undefined, output: undefined, state: "done", error: "Stopped with its task" })
    this.save(job)
  }
  private async stop(job: Job) {
    job.stopped = true
    try {
      // Closing a terminal that has not opened yet would look like a confirmed stop.
      await this.launches.get(job.attempt)
      await this.close(job)
    } catch (error) {
      this.fail(job, error, true)
      throw error
    }
  }
  private async close(job: Job) {
    const body = { sessionId: job.attempt, owner: 1, id: randomUUID(), action: { kind: "close" } }
    if (job.computerId === "local") await this.terminals.control(body)
    else await this.runtime.devices!.call(job.computerId, "/device/terminal/control", body)
  }
  copyList(threadId: string) { return this.jobs.get(threadId)?.copy ?? [] }
  hasRequest(id: string, threadId: string) { return this.jobs.get(threadId)?.requestId === id }
  view() {
    return [...this.jobs.values()].filter(job => job.state !== "done" || job.duration !== undefined)
      .map(({ request, stopped, ...view }) => view)
  }
  private save(job: Job) {
    if (job.cancelled && job.state !== "done") return
    this.jobs.set(job.threadId, job)
    this.store.db.prepare("INSERT OR REPLACE INTO setup_jobs VALUES (?,?)").run(job.threadId, JSON.stringify(job))
    this.runtime.touch()
  }
  preferences(input: Target & { value?: string }) {
    if (input.value !== undefined) this.store.db.prepare(`INSERT INTO setup_preferences(repo,override) VALUES (?,?)
      ON CONFLICT(repo) DO UPDATE SET override=excluded.override`).run(key(input), input.value ? JSON.stringify(config(JSON.parse(input.value))) : null)
    return this.store.db.prepare("SELECT override,approval FROM setup_preferences WHERE repo=?").get(key(input))
  }
  begin(target: Target, request?: RunRequest) {
    const { threadId, computerId, checkout, directory, parent } = target
    const job: Job = { threadId, computerId, checkout, directory, parent, requestId: request?.id, request, ...config({}), state: "checking", attempt: randomUUID() }
    this.save(job)
    void this.check(job)
  }
  private async check(job: Job) {
    try {
      const prefs = this.preferences(job)
      const value = prefs?.override ? JSON.parse(String(prefs.override)) : job.computerId === "local"
        ? await defaults(job.directory) : await this.runtime.devices!.call(job.computerId, "/device/setup", { directory: job.directory })
      if (job.cancelled) return
      Object.assign(job, config(value))
      if (!job.setup && !job.copy.length) return this.finish(job)
      if (prefs?.approval === digest(job)) return void this.run(job)
      job.state = "approval"
      this.save(job)
    } catch (error) { this.fail(job, error) }
  }
  private fail(job: Job, error: unknown, uncertain = false) {
    if (job.cancelled) return
    job.state = uncertain ? "uncertain" : "failed"
    job.error = String(error)
    this.save(job)
  }
  private finish(job: Job) {
    if (job.cancelled) return
    job.state = "done"
    job.error = undefined
    if (job.request && !this.runtime.recordedRun(job.request.id)) {
      try { this.runtime.start(job.request, { allowFolderSwitch: true, userReferences: job.request.mentionedChatIds }) }
      catch (error) { job.state = "dispatch"; job.error = String(error); this.save(job); return }
    }
    job.request = undefined
    job.output = undefined
    this.save(job)
  }
  async action(input: { threadId: string; attempt: string; action: string }) {
    const job = this.jobs.get(input.threadId)
    if (!job || job.attempt !== input.attempt) throw new Error("Setup changed")
    const action = input.action
    if (job.state === "approval" && action === "Approve") {
      this.store.db.prepare("INSERT INTO setup_preferences(repo,approval) VALUES (?,?) ON CONFLICT(repo) DO UPDATE SET approval=excluded.approval").run(key(job), digest(job))
      void this.run(job)
    } else if (job.state === "running" && action === "Stop") {
      await this.stop(job)
    } else if (job.state === "uncertain" && action === "Reconcile") this.fail(job, "Reconciled. Retry or skip setup.")
    else if (job.state === "failed" && action === "Retry") {
      const { threadId, parent, computerId, checkout, directory } = job
      this.begin({ threadId, parent, computerId, checkout, directory }, job.request)
    } else if ((["failed","approval"].includes(job.state) && action === "Skip") || (job.state === "dispatch" && action === "Resume")) this.finish(job)
    else throw new Error("Setup changed")
  }
  private async run(job: Job) {
    job.state = "running"
    this.save(job)
    const start = Date.now()
    const local = job.computerId === "local"
    let launched = false
    try {
      const { request, ...view } = job
      const starting = local ? launch(this.terminals, job, this.runtime.environment) : this.runtime.devices!.call(job.computerId, "/device/setup", { job: view })
      // A failed local launch started nothing. A device may have started the command without confirming it.
      const settled = starting.catch(error => { if (!local) throw error })
      settled.catch(() => {})
      this.launches.set(job.attempt, settled)
      await starting
      launched = true
      if (job.stopped) {
        await this.close(job)
        return this.fail(job, "Stopped")
      }
      let after = 0
      for (;;) {
        const batch = local ? await this.terminals.read(job.attempt, 1, after, 20000)
          : await this.runtime.devices!.call<Awaited<ReturnType<HostTerminals["read"]>>>(job.computerId, "/device/terminal/read",
            { sessionId: job.attempt, owner: 1, after, wait: 20000 })
        for (const event of batch.events) {
          after = event.sequence
          if (event.type === "exit") {
            // The exit event looks the same when cleanup failed, so it cannot settle a stop that is still uncertain.
            if (this.lock(job.directory, job.computerId) === "uncertain") return
            job.code = event.code
            job.duration = Date.now() - start
            if (job.stopped || job.code !== 0) return this.fail(job, job.stopped ? "Stopped" : "Setup failed")
            return this.finish(job)
          }
          if (job.cancelled) return
          job.output = ((job.output ?? "") + Buffer.from(event.bytes ?? []).toString()).slice(-4096)
        }
        if (batch.events.length) this.save(job)
      }
    } catch (error) {
      this.fail(job, error, launched || !local)
    } finally { this.launches.delete(job.attempt) }
  }
}
