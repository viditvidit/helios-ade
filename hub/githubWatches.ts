import { randomUUID } from "node:crypto"
import { realpathSync } from "node:fs"
import { gitHubItemUrl, gitHubRepository, gitHubWatchEvents, quotedGitHubContext, type GitHubRequest, type GitHubResult, type GitHubScope, type GitHubWatchEvent, type GitHubWatchRequest, type GitHubWatchRoute, type GitHubWatchSignal, type GitHubWatchSnapshot, type GitHubWatchView } from "../src/shared/github.ts"
import type { RunRequest } from "../src/shared/runtime.ts"
import { AdmissionBusyError } from "./queuedRuns.ts"
import type { Runtime } from "./runtime.ts"
import type { Store } from "./store.ts"

const pollInterval = 120_000
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error)
type Read = (request: GitHubRequest) => Promise<GitHubResult<unknown>>
type Target = Pick<GitHubWatchRequest, "target" | "number"> & { scope: GitHubScope }
type Watch = Target & {
  key: string; id: string; prompt: string; events: GitHubWatchEvent[]; route: GitHubWatchRoute
  request: Omit<RunRequest, "id" | "prompt">; startedAt: number; nextAt: number
  snapshot: Pick<GitHubWatchSnapshot, "head" | "state" | "conflicts">; seen: [string, string][]
  pending?: { id: string; signals: GitHubWatchSignal[] }; syncError?: string; runError?: string; lastRun?: string
}

const signalState = (signal: GitHubWatchSignal) => JSON.stringify([signal.state, signal.complete, signal.at])
function transitions(watch: Watch, snapshot: GitHubWatchSnapshot) {
  const before = new Map(watch.seen)
  const latest = new Map(snapshot.signals.map(signal => [signal.id, signalState(signal)]))
  const changes = snapshot.signals.filter(signal => {
    if (!watch.events.includes(signal.event)) return false
    const old = before.get(signal.id)
    if (old === latest.get(signal.id)) return false
    if (signal.event === "checks") return Boolean(signal.complete && (old || Date.parse(signal.at ?? "") >= watch.startedAt || snapshot.head !== watch.snapshot.head))
    return Boolean(old && signal.event === "reviews" || !old && Date.parse(signal.at ?? "") >= watch.startedAt)
  })
  if (watch.events.includes("conflicts") && snapshot.conflicts === true && watch.snapshot.conflicts !== true) changes.push({ event: "conflicts", id: "conflicts", state: "CONFLICTING" })
  if (watch.events.includes("closure") && watch.snapshot.state === "OPEN" && snapshot.state !== "OPEN") changes.push({ event: "closure", id: "closure", state: snapshot.state })
  return { changes, seen: [...new Map([...latest, ...[...before].filter(([id]) => !latest.has(id))])].slice(0, 500) }
}

export class GitHubWatches {
  private readonly store: Store
  private readonly runtime: Runtime
  private readonly read: Read
  private timer?: ReturnType<typeof setInterval>
  private scanning?: Promise<void>
  private closing = false
  constructor(store: Store, runtime: Runtime, read: Read) {
    this.store = store
    this.runtime = runtime
    this.read = read
    store.db.exec("CREATE TABLE IF NOT EXISTS github_watches (key TEXT PRIMARY KEY, data TEXT NOT NULL)")
  }

  listen() {
    this.timer = setInterval(() => {
      if (this.scanning) return
      this.scanning = this.scan().catch(error => { process.stderr.write(`Helios could not process PR watches: ${errorText(error)}\n`) })
        .finally(() => { this.scanning = undefined })
    }, 5_000)
    this.timer.unref()
  }

  async close() {
    this.closing = true
    clearInterval(this.timer)
    await this.scanning
  }

  async request(input: GitHubWatchRequest): Promise<GitHubWatchView> {
    const { target, repo, number } = input
    const thread = typeof target?.threadId === "string" && this.store.db.prepare("SELECT project_id FROM threads WHERE id=?").get(target.threadId)
    if (!thread || thread.project_id !== target.projectId || typeof repo !== "string" || !gitHubRepository.test(repo) ||
      !Number.isSafeInteger(number) || number < 1) throw new Error("Choose a saved project chat and a GitHub pull request.")
    const threadId = target.threadId!
    const key = JSON.stringify([threadId, repo, number])
    const old = this.get(key)
    const origin = this.runtime.watchOrigin(threadId)
    const route = old?.route ?? (origin && this.route(origin.request, origin.executionDirectory, origin.hostId))
    if (input.kind === "status") return { route, watch: old && { prompt: old.prompt, events: old.events, status: this.status(old) } }
    if (input.kind === "stop") {
      this.store.db.prepare("DELETE FROM github_watches WHERE key=?").run(key)
      return { route }
    }
    if (input.kind !== "start" || input.scope?.repo !== repo || typeof input.prompt !== "string" || !input.prompt.trim() || input.prompt.length > 8_000 ||
      !Array.isArray(input.events) || !input.events.length || input.events.length > gitHubWatchEvents.length ||
      !input.events.every(event => gitHubWatchEvents.includes(event))) throw new Error("Enter a prompt and select the events to watch.")
    if (old || !origin || !route || route.hostId !== target.hostId || (route.directory !== target.directory && this.runtime.githubWorkspace(threadId)?.source !== target.directory)) {
      throw new Error("Send a turn on this checkout before starting its PR watch.")
    }
    if (!input.route || Object.entries(route).some(([key, value]) => input.route[key as keyof GitHubWatchRoute] !== value)) throw new Error("The chat route changed. Refresh it before starting the watch.")
    const { scope } = input
    const startedAt = Math.floor(Date.now() / 1_000) * 1_000
    const { data, error } = await this.snapshot(input)
    if (error) throw new Error(error.message)
    if (data.state !== "OPEN") throw new Error("Choose an open pull request to start watching.")
    if (this.runtime.watchOrigin(threadId)?.id !== origin.id || this.get(key)) throw new Error("The chat or watch changed. Refresh it before starting the watch.")
    const { request } = origin
    const watch: Watch = { key, id: randomUUID(), target, scope, number, route, startedAt, nextAt: Date.now() + pollInterval,
      prompt: input.prompt.trim(), events: [...new Set(input.events)], snapshot: { head: data.head, state: data.state, conflicts: data.conflicts },
      seen: data.signals.map(signal => [signal.id, signalState(signal)]), request: {
        threadId, directory: request.directory, computerId: route.hostId, projectFolder: request.projectFolder,
        participantId: origin.participantId, modelId: request.modelId, mode: request.mode, agentMode: request.agentMode,
        permission: request.permission, reasoningEffort: request.reasoningEffort, serviceTier: request.serviceTier,
      } }
    this.store.db.prepare("INSERT INTO github_watches VALUES (?,?)").run(key, JSON.stringify(watch))
    return { route, watch: { prompt: watch.prompt, events: watch.events, status: this.status(watch) } }
  }

  private route(request: RunRequest, checkout?: string, hostId = "local"): GitHubWatchRoute | undefined {
    try {
      const directory = checkout ?? realpathSync(this.store.threadFolder(request.threadId, hostId, request.projectFolder))
      return { directory, hostId, modelId: request.modelId, permission: request.mode === "plan" ? "Read-only Plan" : request.permission ?? request.agentMode ?? "Account default" }
    } catch { return }
  }

  private get(key: string): Watch | undefined {
    const row = this.store.db.prepare("SELECT data FROM github_watches WHERE key=?").get(key)
    return row && JSON.parse(String(row.data)) as Watch
  }

  private save(watch: Watch) { this.store.db.prepare("UPDATE github_watches SET data=? WHERE key=?").run(JSON.stringify(watch), watch.key) }

  private async snapshot({ target, scope, number }: Target): Promise<GitHubResult<GitHubWatchSnapshot>> {
    try { return await this.read({ target, scope, action: { kind: "watch-snapshot", number } }) as GitHubResult<GitHubWatchSnapshot> }
    catch (error) { return { error: { code: "offline", message: errorText(error) } } }
  }

  private status(watch: Watch) {
    const run = watch.lastRun ? this.runtime.recordedRun(watch.lastRun) : undefined
    return watch.syncError ?? watch.runError ?? (run?.state === "uncertain" ? "Reconcile the last watch run in its chat." :
      watch.pending ? "Waiting to run on the saved checkout." : "Watching for GitHub updates.")
  }

  private async scan() {
    const groups = new Map<string, Watch[]>()
    const rows = this.store.db.prepare("SELECT data FROM github_watches ORDER BY rowid").all()
    for (const row of rows) {
      const watch = JSON.parse(String(row.data)) as Watch
      const thread = this.store.db.prepare("SELECT project_id FROM threads WHERE id=?").get(watch.request.threadId)
      if (!thread || thread.project_id !== watch.target.projectId) {
        this.store.db.prepare("DELETE FROM github_watches WHERE key=?").run(watch.key)
      } else if (watch.nextAt <= Date.now()) {
        const key = JSON.stringify([watch.target.hostId, watch.target.directory, watch.scope, watch.number])
        const group = groups.get(key) ?? []
        group.push(watch); groups.set(key, group)
      } else if (watch.pending && !watch.syncError) this.dispatch(watch)
    }
    const queue = [...groups.values()]
    for (let i = 0; i < queue.length && !this.closing; i += 4) await Promise.all(queue.slice(i, i + 4).map(group => this.poll(group)))
  }

  private async poll(group: Watch[]) {
    const { data, error } = await this.snapshot(group[0])
    if (this.closing) return
    for (const old of group) {
      const watch = this.get(old.key)
      if (!watch || watch.id !== old.id) continue
      watch.nextAt = Date.now() + (error?.code === "rate-limit" ? 600_000 : pollInterval)
      watch.syncError = error?.message
      if (data) {
        const { changes, seen } = transitions(watch, data)
        watch.snapshot = { head: data.head, state: data.state, conflicts: data.conflicts ?? watch.snapshot.conflicts }
        watch.seen = seen
        if (changes.length) watch.pending = { id: watch.pending?.id ?? `github-watch-${randomUUID()}`, signals: [...watch.pending?.signals ?? [], ...changes].slice(-12) }
      }
      this.save(watch)
      if (watch.pending && !error) this.dispatch(watch)
    }
  }

  private dispatch(watch: Watch) {
    const pending = watch.pending!
    try {
      if (!this.runtime.recordedRun(pending.id)) {
        const { route, request } = watch
        const selected = this.store.threadFolder(request.threadId, route.hostId, request.projectFolder)
        const worktree = this.runtime.githubWorkspace(request.threadId)
        const checkout = worktree?.directory ?? (route.hostId === "local" ? realpathSync(selected) : selected)
        if (checkout !== route.directory) throw new Error("The saved checkout changed. Stop this watch and start it again from the desired checkout.")
        if (route.hostId !== "local" && this.runtime.devices?.connection(route.hostId).status !== "connected") throw new Error("Waiting for the saved computer to reconnect.")
        if (!this.runtime.participants.list(request.threadId).some(p => p.id === request.participantId && p.accountId === request.modelId.split("/")[0])) throw new Error("The saved agent account is unavailable.")
        if (this.runtime.view(Number.MAX_SAFE_INTEGER).queued?.some(run => run.threadId === request.threadId)) throw new AdmissionBusyError("Wait for this chat’s queued messages.")
        const context = { url: gitHubItemUrl({ repo: watch.scope.repo, number: watch.number, kind: "pull" }), head: watch.snapshot.head, events: pending.signals }
        this.runtime.startInteractive({ ...request, id: pending.id, prompt: `${watch.prompt}\n\n${quotedGitHubContext(context)}` })
      }
      watch.lastRun = pending.id
      watch.pending = undefined
      watch.runError = undefined
      this.save(watch)
    } catch (error) {
      const message = error instanceof AdmissionBusyError ? "Waiting for an available run slot or checkout." : errorText(error)
      if (watch.runError !== message) { watch.runError = message; this.save(watch) }
    }
  }
}
