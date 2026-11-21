import { deviceKind } from "./deviceKind.ts"
import type { Devices } from "./devices.ts"
import { accountDevice } from "../src/shared/devices.ts"
import type { DeviceRun } from "../src/shared/devices.ts"
import { DatabaseSync } from "./database.ts"
import { mkdirSync, realpathSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import type { Assignment } from "../src/shared/team.ts"
import type { Hosts } from "./hosts.ts"
import { CODEX_VERSION } from "./codex.ts"
import { Participants } from "./participants.ts"
import { SharedContext } from "./context.ts"
import type { ContextPacket, ParticipantInput } from "../src/shared/participants.ts"
import { randomUUID } from "node:crypto"
import { Codex } from "./codex.ts"
import { codexBinary, codexHome } from "./detection.ts"
import type { Frame } from "./codex.ts"
import type { Store } from "./store.ts"
import { activeRun, itemParts, CATALOG_VERSION } from "../src/shared/runtime.ts"
import type { AccountView, Approval, Catalog, NativeItem, RunRequest, RunView, RuntimeView } from "../src/shared/runtime.ts"

type StoredRun = RunView & { injectedContext?: string; deviceSequence?: number; context?: ContextPacket; runtimePid?: number; dispatched?: boolean; request: RunRequest; items: NativeItem[] }
type PendingApproval = Approval & { rpcId: string | number; accountId: string }
export class Runtime {
  workspaceLocked: (directory: string) => boolean = () => false
  participantWorkspace: (id: string) => string | undefined = () => undefined
  readonly participants: Participants
  readonly context: SharedContext
  readonly executionHosts?: Hosts
  readonly devices?: Devices
  private environments = new Set<string>()
  private contextTokens = new Map<string, string>()
  private owner: DatabaseSync
  private recovering = true
  private shuttingDown = false
  private removing = new Set<string>()
  private processes = new Map<string, Promise<Codex>>()
  private approvals = new Map<string, PendingApproval>()
  private runs = new Map<string, StoredRun>()
  private directory: string
  private store: Store
  private binary = process.env.HELIOS_CODEX_BIN ?? "codex"
  constructor(store: Store, directory: string, hosts?: Hosts, devices?: Devices) {
    this.store = store; this.directory = directory; this.devices = devices; this.executionHosts = hosts
    if (hosts) hosts.lost = id => { for (const run of this.runs.values()) if (run.hostId === id && activeRun(run.state)) { run.state = run.dispatched ? "uncertain" : "failed"; run.turn.error = "SSH connection lost. Reconcile the remote outcome before continuing."; this.persist(run) } }
    // Separate SQLite lock is released by the OS after a crash; no stale PID files.
    this.owner = new DatabaseSync(join(directory, "runtime-owner.sqlite"))
    this.owner.exec("CREATE TABLE IF NOT EXISTS owner(id INTEGER); BEGIN EXCLUSIVE;")
    store.db.exec(`CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY,name TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS removed_accounts(account_id TEXT PRIMARY KEY REFERENCES accounts(id));
      CREATE TABLE IF NOT EXISTS account_sources(account_id TEXT PRIMARY KEY REFERENCES accounts(id),home TEXT NOT NULL UNIQUE);
      CREATE TABLE IF NOT EXISTS native_sessions(thread_id TEXT PRIMARY KEY,account_id TEXT NOT NULL,native_id TEXT NOT NULL, UNIQUE(account_id,native_id));
      CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY,thread_id TEXT NOT NULL,data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS run_events(sequence INTEGER PRIMARY KEY AUTOINCREMENT,run_id TEXT NOT NULL,data TEXT NOT NULL,created_at INTEGER NOT NULL);`)
    this.participants = new Participants(store)
    this.context = new SharedContext(store)
    for (const row of store.db.prepare("SELECT data FROM runs ORDER BY rowid").all()) {
      const run = JSON.parse(String(row.data)) as StoredRun
      // Recover plans from native items saved before they were rendered.
      if (!run.runtimeHostId) run.turn.parts = itemParts(run.items)
      const member = this.participants.list(run.threadId).find(p => p.id === run.participantId) ?? this.participants.list(run.threadId)[0]
      if (member && !run.participantId) {
        run.participantId = member.id; run.participantName = member.name
        run.turn.participantId = member.id; run.turn.participantName = member.name
      }
      this.runs.set(run.id, run)
      if (activeRun(run.state)) { run.state = run.dispatched ? "uncertain" : "failed"; run.turn.error = "Hub restarted during execution. Reconcile before continuing; the prompt was not replayed."; this.persist(run) }
    }
    const excluded = new Set(this.runs.keys())
    for (const threadId of new Set([...this.runs.values()].map(run => run.threadId))) {
      const member = this.participants.list(threadId)[0]
      if (member && store.db.prepare("SELECT 1 FROM threads WHERE id=?").get(threadId)) this.context.seed(threadId, member, excluded, [...this.runs.values()].filter(run => run.threadId === threadId && !activeRun(run.state)).map(run => run.turn))
    }
    this.recovering = false
  }
  addParticipant(input: ParticipantInput) {
    const thread = this.store.db.prepare("SELECT p.directory FROM threads t JOIN projects p ON p.id=t.project_id WHERE t.id=?").get(input.threadId)
    if (!thread) throw new Error("Save a managed chat before adding participants")
    if ([...this.runs.values()].some(run => activeRun(run.state) && (run.threadId === input.threadId || realpathSync(run.request.directory) === realpathSync(String(thread.directory))))) throw new Error("Finish, stop or reconcile active work before adding a participant")
    if (typeof input.modelId !== "string" || ![...this.accounts(), ...(this.devices?.accounts() ?? [])].some(account => input.modelId.startsWith(`${account.id}/`) && input.modelId.length > account.id.length + 1)) throw new Error("Choose a connected account and model")
    const device = accountDevice(input.modelId.split("/")[0])
    if (device) this.devices!.location(input.threadId, device.hostId)
    return this.participants.add(input)
  }
  contextCaller(token: string) {
    const id = this.contextTokens.get(token)
    const run = id ? [...this.runs.values()].find(run => run.participantId === id && activeRun(run.state)) : undefined
    if (!run || !activeRun(run.state) || run.state === "uncertain") throw new Error("Context access expired; resume the participant before reading")
    return run
  }
  async readContext(token: string, args: unknown) {
    return this.context.read(this.contextCaller(token).threadId, args)
  }
  private persist(run: StoredRun, event: unknown = { state: run.state }) {
    run.turn.contextStatus = run.contextStatus
    run.turn.runState = run.state
    this.store.db.exec("BEGIN IMMEDIATE")
    try {
      const row = this.store.db.prepare("INSERT INTO run_events(run_id,data,created_at) VALUES (?,?,?)").run(run.id, JSON.stringify(Buffer.byteLength(JSON.stringify(event)) > 65536 ? { artifact: this.store.putArtifact(Buffer.from(JSON.stringify(event))) } : event), Date.now())
      run.sequence = Number(row.lastInsertRowid)
      this.store.db.prepare("INSERT INTO runs VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data").run(run.id, run.threadId, JSON.stringify(run))
      if (run.context?.delivery === "acknowledged" && run.participantId) this.participants.acknowledge(run.participantId, run.context.through, run.request.modelId)
      if (!this.recovering && !activeRun(run.state)) this.context.record(run.threadId, run.turn, run.participantId)
      this.store.db.exec("COMMIT")
    } catch (error) { if (this.store.db.isTransaction) this.store.db.exec("ROLLBACK"); throw error }
  }
  view(after = 0): RuntimeView { return { runs: [...this.runs.values()].filter(run => run.sequence > after).map(({ request: _request, items: _items, runtimePid: _pid, dispatched: _dispatched, context: _context, injectedContext: _injected, deviceSequence: _remoteSequence, ...run }) => run), approvals: [...this.approvals.values()].map(({ rpcId: _rpc, accountId: _account, ...approval }) => approval) } }
  accounts(includeRemoved = false): AccountView[] {
    return this.store.db.prepare("SELECT a.id,a.name,s.home FROM accounts a LEFT JOIN account_sources s ON s.account_id=a.id WHERE (? OR a.id NOT IN (SELECT account_id FROM removed_accounts)) ORDER BY s.home IS NULL,a.rowid").all(includeRemoved ? 1 : 0)
      .map(a => ({ id: String(a.id), name: String(a.name), home: a.home ? String(a.home) : join(this.directory, "accounts", String(a.id)), source: a.home ? "detected" : "managed" }))
  }
  private async detect() {
    // Keep a running process pinned to its executable until the hub restarts.
    const detection: NonNullable<Catalog["detection"]> = { binary: this.binary, homeFound: false }
    try {
      if (!this.processes.size) this.binary = await codexBinary()
      else await Codex.verify(this.binary, 4000)
      detection.binary = this.binary
      const home = codexHome()
      detection.homeFound = Boolean(home)
      if (home && !this.accounts(true).some(account => {
        if (account.home === home) return true
        try { return realpathSync(account.home) === home } catch { return false }
      })) {
        const id = randomUUID()
        this.store.db.exec("BEGIN IMMEDIATE")
        try {
          this.store.db.prepare("INSERT INTO accounts VALUES (?,?)").run(id, "Local Codex")
          this.store.db.prepare("INSERT INTO account_sources VALUES (?,?)").run(id, home)
          this.store.db.exec("COMMIT")
        } catch (error) { this.store.db.exec("ROLLBACK"); throw error }
      }
    } catch (error) { detection.error = error instanceof Error ? error.message : String(error) }
    return detection
  }
  addAccount(name: unknown) {
    if (typeof name !== "string" || !name.trim() || name.length > 80) throw new Error("Enter an account name (1–80 characters)")
    const id = randomUUID(); mkdirSync(join(this.directory, "accounts", id), { recursive: true, mode: 0o700 })
    this.store.db.prepare("INSERT INTO accounts VALUES (?,?)").run(id, name.trim())
    return this.accounts()
  }
  async renameAccount(id: unknown, name: unknown) {
    const remote = typeof id === "string" && accountDevice(id)
    if (remote) return this.devices!.call(remote.hostId, "/accounts/rename", { id: remote.accountId, name })
    if (typeof id !== "string" || !this.accounts().some(account => account.id === id)) throw new Error("This connection is no longer available. Refresh connections and try again.")
    if (typeof name !== "string" || !name.trim() || name.length > 80) throw new Error("Enter a connection name (1–80 characters)")
    this.store.db.prepare("UPDATE accounts SET name=? WHERE id=?").run(name.trim(), id)
    return { id, name: name.trim() }
  }
  async removeAccount(id: unknown) {
    const remote = typeof id === "string" && accountDevice(id)
    if (remote) { if ([...this.runs.values()].some(r => r.accountId === id && activeRun(r.state))) throw new Error("Stop or reconcile this account’s work first"); return this.devices!.call(remote.hostId, "/accounts/remove", { id: remote.accountId }) }
    if (typeof id !== "string" || !this.accounts(true).some(a => a.id === id)) throw new Error("Unknown account")
    if (this.removing.has(id)) throw new Error("Account removal is already in progress")
    if ([...this.runs.values()].some(r => r.accountId === id && activeRun(r.state))) throw new Error("Stop or reconcile this account's work before removing it")
    // Retain native bindings and credentials; removed accounts require explicit restoration.
    this.store.db.prepare("INSERT OR IGNORE INTO removed_accounts VALUES (?)").run(id)
    this.removing.add(id)
    const pending = this.processes.get(id)
    try { if (pending) await (await pending.catch(() => undefined))?.close() }
    finally {
      if (this.processes.get(id) === pending) this.processes.delete(id)
      this.removing.delete(id)
    }
    return { removed: true }
  }
  async restoreAccount(id: unknown) {
    const remote = typeof id === "string" && accountDevice(id)
    if (remote) return this.devices!.call(remote.hostId, "/accounts/restore", { id: remote.accountId })
    if (typeof id === "string" && this.removing.has(id)) throw new Error("Account removal is still finishing. Try restoring it shortly.")
    if (typeof id !== "string" || !this.accounts(true).some(a => a.id === id)) throw new Error("Unknown account")
    this.store.db.prepare("DELETE FROM removed_accounts WHERE account_id=?").run(id)
    return { restored: true }
  }
  private async process(accountId: string) {
    const account = this.accounts().find(a => a.id === accountId)
    if (!account) throw new Error("Unknown account")
    if (account.source === "detected" && realpathSync(account.home) !== account.home) throw new Error("The detected Codex home has moved; restore its original location before continuing")
    let pending = this.processes.get(accountId)
    if (!pending) {
      pending = Codex.verify(this.binary).then(() => new Codex(this.binary, account.home, frame => this.receive(accountId, frame), error => {
        this.processes.delete(accountId)
        for (const key of this.environments) if (key.startsWith(`${accountId}:`)) this.environments.delete(key)
        for (const run of this.runs.values()) if (run.accountId === accountId && activeRun(run.state)) { run.state = run.dispatched ? "uncertain" : "failed"; run.turn.error = error.message; this.clearApprovals(run.id); this.persist(run) }
      }))
      this.processes.set(accountId, pending)
      void pending.catch(() => { if (this.processes.get(accountId) === pending) this.processes.delete(accountId) })
    }
    return pending
  }
  private async accountModels(account: AccountView) {
    const available: Catalog["models"] = []
    const deadline = Date.now() + 20_000
    try {
      const rpc = await this.process(account.id)
      const auth = await rpc.inspect<{ account: { email?: string; type: string; planType?: string } | null }>("account/read", {}, deadline)
      if (!auth.account) { account.error = "Sign in to this account"; return available }
      account.identity = auth.account.email ?? auth.account.type
      account.plan = typeof auth.account.planType === "string" ? auth.account.planType : undefined
      let cursor: string | null = null
      const cursors = new Set<string>()
      do {
        const page: { data: {
          model: string; displayName: string; hidden: boolean; isDefault: boolean
          defaultReasoningEffort?: string
          supportedReasoningEfforts?: { reasoningEffort: string }[]
        }[]; nextCursor: string | null } = await rpc.inspect("model/list", { cursor }, deadline)
        for (const model of page.data.filter(m => !m.hidden)) {
          const entry = { id: `${account.id}/${model.model}`, name: model.displayName, provider: account.name,
            reasoningEfforts: model.supportedReasoningEfforts?.map(option => option.reasoningEffort),
            defaultReasoningEffort: model.defaultReasoningEffort,
          }
          if (model.isDefault) available.unshift(entry); else available.push(entry)
        }
        cursor = page.nextCursor
        if (cursor && cursors.has(cursor)) throw new Error("Codex returned a repeated model page")
        if (cursor) cursors.add(cursor)
      } while (cursor)
    } catch (error) { account.error = String(error) }
    return available
  }
  async catalog(): Promise<Catalog> {
    const remote = this.devices ? this.devices.catalogs() : Promise.resolve([])
    const detection = await this.detect()
    const accounts = this.accounts()
    const models = (await Promise.all(accounts.map(account => this.accountModels(account)))).flat()
    const enabled = new Set(this.accounts().map(a => a.id))
    const catalogs = await remote
    return { deviceKind, version: CATALOG_VERSION, accounts: [...accounts.filter(a => enabled.has(a.id)), ...catalogs.flatMap(c => c.accounts)], models: [...models.filter(m => enabled.has(m.id.split("/")[0])), ...catalogs.flatMap(c => c.models)], detection,
      removedAccounts: [...this.accounts(true).filter(a => !enabled.has(a.id)), ...catalogs.flatMap(c => c.removedAccounts)] }
  }
  async login(id: string) {
    const remote = accountDevice(id)
    if (remote) return this.devices!.call(remote.hostId, "/login", { id: remote.accountId })
    if ([...this.runs.values()].some(r => r.accountId === id && activeRun(r.state))) throw new Error("Stop or reconcile this account's work before changing its login")
    return (await this.process(id)).request("account/login/start", { type: "chatgptDeviceCode" }) }
  private async readResumableThread(rpc: Codex, nativeId: string, directory: string) {
    const { thread } = await rpc.inspect<{ thread: { id: string; cwd: string; model?: string | null; status: { type: string }; canAcceptDirectInput?: boolean | null } }>(
      "thread/read", { threadId: nativeId }, Date.now() + 5000,
    )
    if (thread.id !== nativeId || realpathSync(thread.cwd) !== realpathSync(directory)) throw new Error("Open the chat in its original project folder to resume it")
    if (!["idle", "notLoaded"].includes(thread.status.type)) throw new Error("Wait for the native Codex thread to become idle before resuming it")
    if (thread.canAcceptDirectInput === false) throw new Error("This Codex thread cannot accept new prompts")
    return thread
  }
  async sourceModel(home: string, nativeId: string, directory: string, modelId?: string) {
    const account = this.accounts().find(account => realpathSync(account.home) === home)
    if (!account) throw new Error("Connect the original Codex account on this device")
    return this.importedModel(account, nativeId, directory, modelId)
  }
  async importedModel(account: AccountView, nativeId: string, directory: string, selectedModelId?: string) {
    const models = await this.accountModels(account)
    if (account.error || !models.length) throw new Error(account.error || "The original Codex account has no available models")
    const thread = await this.readResumableThread(await this.process(account.id), nativeId, directory)
    if (selectedModelId !== undefined) {
      if (!models.some(model => model.id === selectedModelId)) throw new Error("Choose an available model from the original Codex account")
      return selectedModelId
    }
    return (models.find(model => model.id === `${account.id}/${thread.model}`) ?? models[0]).id
  }
  workspaceActive(directory: string, readOnly = false) {
    return [...this.runs.values()].some(run => activeRun(run.state) && realpathSync(run.request.directory) === realpathSync(directory) && (!readOnly || run.request.mode !== "plan"))
  }
  start(input: RunRequest, assignment?: Assignment, injectedContext?: string) {
    if (!input || ![input.id, input.threadId].every(id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,120}$/.test(id)) || typeof input.prompt !== "string" || !input.prompt.trim() || input.prompt.length > 1_000_000 || !["plan", "build"].includes(input.mode) || typeof input.modelId !== "string" || typeof input.directory !== "string") throw new Error("Invalid run request")
    if (input.reasoningEffort !== undefined && (typeof input.reasoningEffort !== "string" || !input.reasoningEffort)) throw new Error("Invalid reasoning effort")
    if (this.executionHosts?.pending().some(p=>p.directory===input.directory)) throw new Error("Reconcile the remote workspace operation before starting another turn")
    if (this.shuttingDown) throw new Error("Hub is shutting down")
    const previous = this.runs.get(input.id)
    if (previous) { if (JSON.stringify(previous.request) !== JSON.stringify(input)) throw new Error("Run identity reused"); return this.view() }
    if ([...this.runs.values()].filter(r => activeRun(r.state)).length >= 3) throw new Error("Three runs are already active or awaiting reconciliation")
    const thread = this.store.db.prepare("SELECT p.directory FROM threads t JOIN projects p ON p.id=t.project_id WHERE t.id=?").get(input.threadId)
    if (!thread || (!assignment && realpathSync(String(thread.directory)) !== realpathSync(input.directory))) throw new Error("Save this thread in its project before running")
    const source = this.store.db.prepare("SELECT archive,native_id,host,home FROM imports WHERE thread_id=?").get(input.threadId)
    if (source && !input.participantId) throw new Error("Select a participant before replying to this chat")
    const accountId = input.modelId.split("/")[0]
    const device = accountDevice(accountId)
    let execution: { hostId: string; directory: string } | undefined
    if (input.computerId === undefined) {
      execution = device ? this.devices!.location(input.threadId, device.hostId) : this.executionHosts?.location(input.threadId)
    } else {
      const host = input.computerId === "local" ? undefined : this.executionHosts?.host(input.computerId)
      if (input.computerId !== "local" && !host) throw new Error("Selected computer unavailable")
      const accountHost = host?.accountSource === "device" ? host.id : undefined
      if (device?.hostId !== accountHost) throw new Error("The selected account does not match this computer’s configuration. Refresh Devices and select its account.")
      if (host) execution = this.devices!.location(input.threadId, host.id)
    }
    const physicalDirectory = execution && assignment?.workspace ? assignment.workspace : execution?.directory ?? input.directory
    if ((!assignment && this.workspaceLocked(input.directory)) || [...this.runs.values()].some(r => activeRun(r.state) && ((!assignment && !r.assignmentId && r.threadId === input.threadId) || (input.participantId && r.participantId === input.participantId) || (!((assignment?.senderId || injectedContext) && input.mode === "plan" && r.request.mode === "plan") && (r.hostId ?? "local") === (execution?.hostId ?? "local") && (r.executionDirectory ?? realpathSync(r.request.directory)) === physicalDirectory)))) throw new Error("This workspace has active or uncertain work; resolve it first")
    if (![...this.accounts(), ...(this.devices?.accounts() ?? [])].some(a => a.id === accountId) || !input.modelId.slice(accountId.length + 1)) throw new Error("Select an account and model")
    if (input.participantId !== undefined && (typeof input.participantId !== "string" || input.participantId.length > 160)) throw new Error("Invalid participant")
    const member = this.participants.resolve(input.threadId, input.participantId, input.modelId, input.computerId !== undefined)
    const originalNativeId = source?.archive && member.nativeId === source.native_id ? member.nativeId : undefined
    if (originalNativeId && (device?.hostId ?? "local") !== source?.host) throw new Error("Select the original session’s computer and account")
    if (!member) throw new Error("Reconnect the original Codex account to resume this chat")
    if (!assignment && this.participantWorkspace(member.id)) throw new Error("This worker has an isolated workspace. Send it an assignment from Team.")
    this.context.seed(input.threadId, this.participants.list(input.threadId)[0], new Set([...this.runs.keys(), input.id]))
    const previousMember = [...this.runs.values()].filter(run => run.threadId === input.threadId && run.dispatched).at(-1)
    const run: StoredRun = { injectedContext, runtimeHostId: device?.hostId, hostId: execution?.hostId, executionDirectory: execution ? physicalDirectory : undefined, id: input.id, assignmentId: assignment?.id, threadId: input.threadId, accountId, participantId: member.id, participantName: member.name, contextStatus: "preparing", request: input, state: "starting", sequence: 0, items: [], nativeThreadId: member.nativeId,
      turn: { id: input.id, senderName: assignment?.senderName, prompt: input.prompt, parts: [], startedAt: Date.now(), participantId: member.id, participantName: member.name,
        ...(previousMember && previousMember.participantId !== member.id ? { handoffFrom: previousMember.participantName ?? "Codex" } : {}) } }
    this.persist(run); this.runs.set(run.id, run)
    void this.launch(run, originalNativeId, originalNativeId && device ? String(source?.home) : undefined).catch(error => { if (!activeRun(run.state)) return; run.state = run.dispatched ? "uncertain" : "failed"; run.turn.error = String(error); this.clearApprovals(run.id); this.persist(run) })
    return this.view()
  }
  private async launch(run: StoredRun, importedNativeId?: string, sourceHome?: string) {
    const member = this.participants.list(run.threadId).find(p => p.id === run.participantId)!
    const remoteContext = run.hostId ? JSON.stringify(await this.executionHosts!.call(run.hostId, { command: "context", directory: run.executionDirectory })) : undefined
    run.context = await this.context.prepare(run.threadId, member, this.participants.cursor(member.id), run.executionDirectory ?? run.request.directory, remoteContext)
    if (run.injectedContext) run.context.text = run.injectedContext
    if (run.state !== "starting") return
    run.contextStatus = "ready"; this.persist(run)
    if (run.runtimeHostId) {
      const device = accountDevice(run.accountId)!
      const input: DeviceRun = { coordinatorId: this.store.hubId, participantName: member.name, nativeId: member.nativeId, sourceHome, context: run.context.text,
        request: { ...run.request, computerId: "local", participantId: member.id, directory: run.executionDirectory!, modelId: `${device.accountId}/${run.request.modelId.slice(run.accountId.length + 1)}` } }
      run.dispatched = true; this.persist(run)
      const result = await this.devices!.call<RuntimeView>(run.runtimeHostId, "/device/runs", input)
      this.acceptDevice(run.runtimeHostId, result)
      return
    }
    const rpc = await this.process(run.accountId)
    if (importedNativeId) await this.readResumableThread(rpc, importedNativeId, run.request.directory)
    if (run.state !== "starting") return
    run.runtimePid = rpc.pid; this.persist(run)
    const model = run.request.modelId.slice(run.accountId.length + 1)
    let environments: {environmentId: string; cwd: string; runtimeWorkspaceRoots: string[]}[] = []
    if (run.hostId) {
      const hosts = this.executionHosts!, host = hosts.host(run.hostId)
      const credentials = await hosts.credentials(host.id)
      if (credentials.version !== `codex-cli ${CODEX_VERSION}`) throw new Error(`Remote executor requires Codex ${CODEX_VERSION}`)
      const port = await hosts.tunnel(host.id, host.executorPort), environmentId = `helios-${host.id}`
      const key = `${run.accountId}:${environmentId}:${port}`
      if (!this.environments.has(key)) {
        await rpc.request("environment/add", { environmentId, execServerUrl: `ws://127.0.0.1:${port}`, authBearerToken: credentials.token, connectTimeoutMs: 8000 })
        await rpc.request("environment/info", { environmentId })
        this.environments.add(key)
      }
      const health = await rpc.request<{status: string}>("environment/status", { environmentId })
      if (health.status !== "ready") throw new Error("Remote executor unavailable; no local fallback was started")
      environments = [{ environmentId, cwd: run.executionDirectory!, runtimeWorkspaceRoots: [run.executionDirectory!] }]
    }
    if (run.state !== "starting") return
    // Loaded native sessions retain their MCP process across turns. Keep its scoped token stable.
    const token = [...this.contextTokens].find(([, id]) => id === member.id)?.[0] ?? randomUUID() + randomUUID()
    this.contextTokens.set(token, member.id)
    const contextServer = { command: process.execPath, args: [fileURLToPath(new URL("./contextMcp.ts", import.meta.url))],
      env: { HELIOS_CONTEXT_TOKEN: token, HELIOS_CONTEXT_URL: `http://127.0.0.1:${process.env.HELIOS_HUB_PORT ?? 1421}/context/read` }, required: true, enabled: true, tools: { helios_context_read: { approval_mode: "approve" }, helios_assign_task: { approval_mode: "approve" }, helios_team_status: { approval_mode: "approve" }, helios_message_peer: { approval_mode: "approve" } } }
    const settings = { config: { "mcp_servers.helios_context": contextServer }, cwd: run.request.directory, model, approvalPolicy: "on-request", approvalsReviewer: "user", sandbox: run.request.mode === "plan" ? "read-only" : "workspace-write" }
    const result = run.nativeThreadId
      ? await rpc.request<{ thread: { id: string; canAcceptDirectInput?: boolean | null } }>("thread/resume", { ...settings, threadId: run.nativeThreadId, excludeTurns: true })
      : await rpc.request<{ thread: { id: string } }>("thread/start", { ...settings, ephemeral: false })
    if (!result.thread?.id || (run.nativeThreadId && result.thread.id !== run.nativeThreadId)) throw new Error("Native session identity mismatch")
    if (importedNativeId && "canAcceptDirectInput" in result.thread && result.thread.canAcceptDirectInput === false) throw new Error("This Codex thread cannot accept new prompts")
    run.nativeThreadId = result.thread.id
    this.participants.bind(member.id, run.nativeThreadId)
    run.context.nativeId = run.nativeThreadId
    this.persist(run)
    if (run.state !== "starting") return
    run.state = "running"; run.dispatched = true; this.persist(run)
    const turn = await rpc.request<{ turn: { id: string } }>("turn/start", {
      environments, threadId: run.nativeThreadId, clientUserMessageId: run.id, input: [{ type: "text", text: run.context.text }, { type: "text", text: `Current user message:\n${run.request.prompt}` }], model,
      approvalPolicy: "on-request", approvalsReviewer: "user",
      sandboxPolicy: run.request.mode === "plan" ? { type: "readOnly", networkAccess: false } : { type: "workspaceWrite", writableRoots: [run.executionDirectory ?? run.request.directory], networkAccess: false },
      collaborationMode: { mode: run.request.mode === "plan" ? "plan" : "default", settings: { model, reasoning_effort: run.request.reasoningEffort, developer_instructions: null } },
    })
    run.nativeTurnId = turn.turn.id
    run.context.delivery = "acknowledged"; run.contextStatus = "delivered"
    this.persist(run)
  }
  private clearApprovals(runId: string) { for (const [id, a] of this.approvals) if (a.runId === runId) this.approvals.delete(id) }
  private receive(accountId: string, frame: Frame) {
    const p = frame.params ?? {}
    const run = [...this.runs.values()].find(r => r.accountId === accountId && r.nativeThreadId === p.threadId && activeRun(r.state))
    if (!run) { if (frame.method && frame.id !== undefined) void this.process(accountId).then(rpc => rpc.reject(frame.id!)); return }
    if (frame.id !== undefined && frame.method) {
      if (!["item/commandExecution/requestApproval", "item/fileChange/requestApproval", "item/tool/requestUserInput"].includes(frame.method)) { void this.process(accountId).then(rpc => rpc.reject(frame.id!)); return }
      const approval: PendingApproval = { id: randomUUID(), rpcId: frame.id, accountId, runId: run.id, threadId: run.threadId, participantId: run.participantId, participantName: run.participantName, method: frame.method, details: JSON.stringify(p, null, 2), questions: p.questions as Approval["questions"] }
      this.approvals.set(approval.id, approval); this.persist(run, { approval }); return
    }
    if (typeof p.turnId === "string") run.nativeTurnId = p.turnId
    if (frame.method === "item/agentMessage/delta" && typeof p.itemId === "string" && typeof p.delta === "string") {
      let item = run.items.find(i => i.id === p.itemId)
      if (!item) { item = { id: p.itemId, type: "agentMessage", text: "" }; run.items.push(item) }
      item.text = (item.text ?? "") + p.delta
    } else if (frame.method === "item/reasoning/summaryTextDelta" && typeof p.itemId === "string" && typeof p.delta === "string" && Number.isSafeInteger(p.summaryIndex) && Number(p.summaryIndex) >= 0 && Number(p.summaryIndex) < 1000) {
      let item = run.items.find(i => i.id === p.itemId)
      if (!item) { item = { id: p.itemId, type: "reasoning", summary: [] }; run.items.push(item) }
      item.summary ??= []
      const index = Number(p.summaryIndex)
      item.summary[index] = (item.summary[index] ?? "") + p.delta
    } else if (frame.method === "item/commandExecution/outputDelta" && typeof p.itemId === "string" && typeof p.delta === "string") {
      const item = run.items.find(i => i.id === p.itemId)
      if (item) item.aggregatedOutput = (item.aggregatedOutput ?? "") + p.delta
    } else if (["item/started", "item/completed"].includes(frame.method ?? "") && p.item) {
      const item = { status: frame.method === "item/started" ? "inProgress" : "completed", ...p.item as NativeItem }
      const index = run.items.findIndex(i => i.id === item.id)
      if (index < 0) run.items.push(item); else run.items[index] = item
    } else if (frame.method === "turn/completed") {
      const turn = p.turn as { id: string; status: string; error?: { message: string } }
      run.nativeTurnId = turn.id
      run.state = turn.status === "completed" ? "completed" : turn.status === "interrupted" ? "interrupted" : "failed"
      if (run.state === "interrupted") run.turn.stopped = true
      if (turn.error) run.turn.error = turn.error.message
      this.clearApprovals(run.id)
    }
    run.turn.parts = itemParts(run.items)
    this.persist(run, frame)
  }
  async answer(input: { id: string; decision?: string; answers?: Record<string, { answers: string[] }> }) {
    const approval = this.approvals.get(input.id)
    if (!approval) throw new Error("This approval is no longer pending")
    let response: unknown
    if (approval.questions) {
      for (const q of approval.questions) if (!Array.isArray(input.answers?.[q.id]?.answers) || !input.answers![q.id].answers.every(a => typeof a === "string" && a.length <= 100_000)) throw new Error("Answer each question")
      response = { answers: input.answers }
    } else {
      if (!["accept", "decline", "cancel"].includes(input.decision ?? "")) throw new Error("Invalid approval decision")
      response = { decision: input.decision }
    }
    const owner = accountDevice(approval.accountId)
    if (owner) {
      const result = await this.devices!.call<RuntimeView>(owner.hostId, "/device/control", { id: approval.runId, action: "answer", approval: { ...input, id: approval.rpcId } })
      this.approvals.delete(input.id); this.acceptDevice(owner.hostId, result); return this.view()
    }
    const rpc = await this.process(approval.accountId)
    if (!this.approvals.delete(input.id)) throw new Error("Approval was already answered")
    this.persist(this.runs.get(approval.runId)!, { approvalId: input.id, responding: true })
    rpc.reply(approval.rpcId, response)
    return this.view()
  }
  async stop(threadId: string, runId?: string) {
    const run = [...this.runs.values()].find(r => r.threadId === threadId && (!runId || r.id === runId) && activeRun(r.state))
    if (!run) return this.view()
    if (run.runtimeHostId) {
      if (!run.dispatched) { run.state = "interrupted"; run.turn.stopped = true; this.persist(run); return this.view() }
      const result = await this.devices!.call<RuntimeView & { missing?: boolean }>(run.runtimeHostId, "/device/control", { id: run.id, action: "stop" })
      if (result.missing) { run.state = "interrupted"; run.turn.stopped = true; this.persist(run) }
      else this.acceptDevice(run.runtimeHostId, result)
      return this.view()
    }
    if (run.state === "uncertain") throw new Error("Reconcile this run first")
    if (!run.dispatched) { run.state = "interrupted"; run.turn.stopped = true; this.persist(run); return this.view() }
    if (!run.nativeTurnId) throw new Error("Turn is still starting; retry Stop shortly")
    await (await this.process(run.accountId)).request("turn/interrupt", { threadId: run.nativeThreadId, turnId: run.nativeTurnId })
    return this.view()
  }
  async reconcile(id: string) {
    const run = this.runs.get(id)
    if (!run || run.state !== "uncertain") throw new Error("Run is not awaiting reconciliation")
    if (run.runtimeHostId) {
      const result = await this.devices!.call<RuntimeView & { missing?: boolean; runtime?: RuntimeView }>(run.runtimeHostId, "/device/control", { id, action: "reconcile" })
      if (result.missing) { run.state = "failed"; run.turn.error = "Device receipt confirms no native run was dispatched. Start a new turn when ready."; this.persist(run) }
      else this.acceptDevice(run.runtimeHostId, result)
      return this.view()
    }
    if (run.runtimePid) {
      try { process.kill(run.runtimePid, 0); throw new Error("The previous Codex process still exists. Stop it on the hub before reconciling.") }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error }
    }
    if (!run.nativeThreadId) { run.state = "failed"; run.turn.error = "Stopped before a native turn could be submitted."; this.persist(run); return this.view() }
    const rpc = await this.process(run.accountId)
    const state = await rpc.request<{ thread: { status: { type: string } } }>("thread/read", { threadId: run.nativeThreadId })
    if (!["idle", "notLoaded"].includes(state.thread.status.type)) throw new Error("Native session is still active or unavailable; cannot release it")
    run.state = "interrupted"; run.turn.stopped = true
    run.turn.error = "Native session is inactive. Earlier output may be incomplete; inspect workspace changes before continuing. The original session will be resumed."
    this.persist(run); return this.view()
  }
  deviceHosts() { return new Set([...this.runs.values()].filter(r => r.runtimeHostId && r.dispatched && activeRun(r.state)).map(r => r.runtimeHostId!)) }
  deviceUnavailable(hostId: string, error: unknown) {
    for (const run of this.runs.values()) if (run.runtimeHostId === hostId && run.dispatched && activeRun(run.state)) {
      const message = `Device unavailable; its agent may still be working. Reconnect to recover its original session. ${error instanceof Error ? error.message : String(error)}`
      if (run.state === "uncertain" && run.turn.error === message) continue
      run.state = "uncertain"; run.turn.error = message; this.persist(run)
    }
  }
  acceptDevice(hostId: string, update: RuntimeView) {
    for (const incoming of update.runs) {
      const run = this.runs.get(incoming.id)
      if (!run || run.runtimeHostId !== hostId || incoming.sequence < (run.deviceSequence ?? 0)) continue
      if (run.nativeThreadId && incoming.nativeThreadId && run.nativeThreadId !== incoming.nativeThreadId) throw new Error("Device changed the native session identity")
      if (incoming.nativeThreadId && run.participantId) this.participants.bind(run.participantId, incoming.nativeThreadId)
      run.nativeThreadId = incoming.nativeThreadId; run.nativeTurnId = incoming.nativeTurnId
      run.deviceSequence = incoming.sequence; run.state = incoming.state; run.contextStatus = incoming.contextStatus
      run.turn = { ...incoming.turn, id: run.id, prompt: run.request.prompt, participantId: run.participantId, participantName: run.participantName, senderName: run.turn.senderName, handoffFrom: run.turn.handoffFrom }
      if (run.context && incoming.contextStatus === "delivered") run.context.delivery = "acknowledged"
      this.persist(run)
    }
    for (const [id, approval] of this.approvals) if (accountDevice(approval.accountId)?.hostId === hostId) this.approvals.delete(id)
    for (const approval of update.approvals) {
      const run = this.runs.get(approval.runId)
      if (run?.runtimeHostId !== hostId) continue
      const id = `${hostId}:${approval.id}`
      this.approvals.set(id, { ...approval, id, rpcId: approval.id, accountId: run.accountId, threadId: run.threadId, participantId: run.participantId, participantName: run.participantName })
    }
  }
  async close() {
    this.shuttingDown = true
    await Promise.allSettled([...this.processes.values()].map(async rpc => (await rpc).close()))
    this.owner.close()
  }
}
