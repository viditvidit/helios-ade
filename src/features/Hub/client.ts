import type { ImportInfo } from "@/shared/imports"
import { localFolderAccess } from "./workspaceAccess"
import { accountDevice } from "@/shared/devices"
import { deviceWorkspace } from "./deviceWorkspace"
import { invoke as nativeInvoke } from "@tauri-apps/api/core"
import type { HostCatalog, WorkspaceAccess, WorkspaceComputer } from "@/shared/hosts"
import type { DeviceCatalog } from "@/shared/devices"
import type { Catalog, RunView, RuntimeView } from "@/shared/runtime"
import { activeRun, CATALOG_VERSION } from "@/shared/runtime"
import { resolveReasoningEffort, type Model, type WorkspaceRunner } from "@/shared/runner"
import type { DesktopState } from "../Sessions/workspaceState"
import type { HubSnapshot, ProjectFolder, SavedProject } from "@/shared/hub"
import { projectVisible, validateProjects } from "@/shared/hub"
import { HubUsage } from "./usage"

export class HubClient implements WorkspaceRunner {
  readonly usage = new HubUsage((path, timeout) => this.api(path, undefined, AbortSignal.timeout(timeout)))
  models: Model[] = []
  modelCatalogReady = false
  hosts: HostCatalog = { hosts: [], locations: [] }
  workspace: WorkspaceAccess = this.workspaceAccess()
  private deviceWorkspaces = new Map<string, WorkspaceAccess>()
  private localWorkspace: WorkspaceAccess = {
    id: "local-checkout", remote: () => false, label: () => "This computer", preview: async url => url,
    invoke: nativeInvoke,
  }
  computerName = (id: string) => this.hosts.hosts.find(host => host.id === id)?.name
  computers = async (directory: string): Promise<WorkspaceComputer[]> => {
    await this.queue
    const [devices] = await Promise.all([this.api<DeviceCatalog>("/devices"), this.refreshHosts()])
    const folders = this.identities.get(directory)?.folders ?? []
    const result: WorkspaceComputer[] = [{ id: "local", name: "This computer", directory, kind: "local", available: true,
      folders: [directory, ...folders.filter(folder => folder.hostId === "local").map(folder => folder.directory)].filter(Boolean) }]
    for (const host of this.hosts.hosts) {
      const projects: NonNullable<WorkspaceComputer["projects"]> = {}
      for (const [local, identity] of this.identities) {
        const location = devices.workspaces.find(l => l.projectId === identity.id && l.hostId === host.id)
        const path = location?.directory ?? identity.folders?.find(folder => folder.hostId === host.id)?.directory
        if (path) projects[local] = { directory: path, kind: "device" }
      }
      const checkout = projects[directory]
      result.push({ id: host.id, name: host.name, available: devices.devices.some(device => device.hostId === host.id && device.status === "connected"),
        kind: checkout?.kind ?? "device", directory: checkout?.directory ?? "", projects,
        folders: [...new Set([checkout?.directory ?? "", ...folders.filter(folder => folder.hostId === host.id).map(folder => folder.directory)].filter(Boolean))] })
    }
    return result
  }
  async verifyProjectFolder(hostId: string, directory: string) {
    return (await this.api<{ directory: string }>("/project/folder", { hostId, directory }, AbortSignal.timeout(65_000))).directory
  }
  async addProjectToDevice(directory: string, hostId: string, destination: string) {
    await this.queue
    const projectId = this.identities.get(directory)?.id
    if (!projectId) throw new Error("Save this project in the hub before adding a device.")
    return this.api("/devices/setup-project", { projectId, hostId, directory: destination }, AbortSignal.timeout(190_000))
  }
  remoteExecutionHost = (_directory: string, threadId: string, participantId?: string, modelId?: string, computer?: WorkspaceComputer) => {
    const runs = this.runtime.runs.filter(run => run.threadId === threadId && (!participantId || run.participantId === participantId))
    const current = this.runtime.runs.find(run => run.threadId === threadId && activeRun(run.state) && !run.assignmentId)
    if (!current && computer) return computer.kind === "local" ? undefined : computer.name
    const last = runs.at(-1)
    const recorded = current ?? (participantId || !modelId ? last : runs.filter(run => run.accountId === modelId.split("/")[0]).at(-1))
    const account = modelId?.split("/")[0] ?? last?.accountId ?? this.models[0]?.id.split("/")[0]
    const hostId = current ? current.hostId ?? current.runtimeHostId : accountDevice(account ?? recorded?.accountId ?? "")?.hostId
    return hostId ? this.hosts.hosts.find(host => host.id === hostId)?.name ?? "Remote computer" : undefined
  }
  commandsFor: NonNullable<WorkspaceRunner["commandsFor"]> = (directory, threadId, modelId, participantId, computer) => {
    const account = modelId.split("/")[0]
    const host = accountDevice(account)?.hostId ?? "local"
    if (computer?.available === false || (computer?.id ?? "local") !== host) return
    const child = this.delegations.views().find(task => task.child.id === threadId)
    const checkout = child?.directory ?? computer?.directory ?? (host === "local" ? directory : undefined)
    if (!checkout) return
    const matches = this.runtime.runs.filter(run => run.threadId === threadId && run.accountId === account &&
      (!participantId || run.participantId === participantId) && !run.assignmentId && run.nativeThreadId &&
      (run.runtimeHostId ?? "local") === host && (run.executionDirectory ?? directory) === checkout).reverse()
    const latest = matches[0]
    return latest && matches.find(run => run.participantId === latest.participantId &&
      run.nativeThreadId === latest.nativeThreadId && run.turn.commands !== undefined)?.turn.commands
  }
  computerFor: NonNullable<WorkspaceRunner["computerFor"]> = async (directory, threadId, participantId, modelId) => {
    const runs = this.runtime.runs.filter(run => run.threadId === threadId && (!participantId || run.participantId === participantId))
    const current = runs.find(run => activeRun(run.state) && !run.assignmentId)
    const last = runs.at(-1)
    const recorded = current ?? (participantId || !modelId ? last : runs.filter(run => run.accountId === modelId.split("/")[0]).at(-1))
    const account = modelId?.split("/")[0] ?? last?.accountId ?? this.models[0]?.id.split("/")[0]
    const hostId = current ? current.hostId ?? current.runtimeHostId : accountDevice(account ?? recorded?.accountId ?? "")?.hostId
    const computers = await this.computers(directory)
    const child = this.delegations.views().find(task => task.child.id === threadId)
    const target = computers.find(computer => computer.id === (child?.computerId ?? hostId ?? "local"))
    if (!target) throw new Error("The parent agent’s computer is unavailable.")
    if (child) return { ...target, directory: child.directory }
    const previous = recorded?.runtimeHostId === (target.id === "local" ? undefined : target.id) ? recorded : undefined
    const project = this.identities.get(directory)
    const source = project?.sources?.[threadId]
    const folder = previous?.executionDirectory ?? (source?.sourceHost === target.id ? source?.sourceDirectory : undefined) ?? target.directory
    return { ...target, directory: folder, projectDirectory: directory,
      projectFolder: folder && (target.id !== "local" || folder !== directory) ? folder : undefined,
      available: target.available && !!folder && (target.folders?.includes(folder) ?? false) }
  }
  workspaceFor = (threadId: string, participantId?: string, modelId?: string, computer?: WorkspaceComputer) => {
    const child = this.delegations.views().find(task => task.child.id === threadId)
    if (child) {
      const key = `delegation:${threadId}:${child.directory}`
      if (!this.deviceWorkspaces.has(key)) {
        this.deviceWorkspaces.set(key, child.computerId === "local"
          ? { ...this.localWorkspace, id: key, invoke: (command, args) => nativeInvoke(command,
            { ...args, ...(args.directory === child.projectDirectory && { directory: child.directory }) }) }
          : deviceWorkspace(this, { threadId, hostId: child.computerId }, child.computerId, key))
      }
      return this.deviceWorkspaces.get(key)!
    }
    const previous = computer ? undefined : this.runtime.runs.filter(r => r.threadId === threadId && (!participantId || r.participantId === participantId)).at(-1)
    const hostId = computer?.id ?? accountDevice(modelId?.split("/")[0] ?? previous?.accountId ?? "")?.hostId ?? previous?.hostId
    const saved = this.threadProjects.get(threadId)
    let localFolder = computer?.kind === "local" ? computer.projectFolder : undefined
    if (!computer && !hostId) {
      const recorded = this.runtime.runs.filter(run => run.threadId === threadId &&
        (!participantId || run.participantId === participantId) && (!modelId || run.accountId === modelId.split("/")[0]) &&
        run.turn.runState !== "failed").at(-1)
      const source = saved ? this.identities.get(saved)?.sources?.[threadId] : undefined
      localFolder = recorded && !recorded.hostId ? recorded.executionDirectory : source?.sourceHost === "local" ? source.sourceDirectory : undefined
    }
    const project = computer?.projectDirectory ?? saved
    if (localFolder && project && localFolder !== project) {
      const key = `local-checkout:${project}:${localFolder}`
      if (!this.deviceWorkspaces.has(key)) this.deviceWorkspaces.set(key, localFolderAccess(this.localWorkspace, project, localFolder))
      return this.deviceWorkspaces.get(key)!
    }
    if (computer?.kind === "local") return this.localWorkspace
    if (computer?.kind === "executor") {
      const key = `executor:${computer.id}:${computer.directory}`
      if (!this.deviceWorkspaces.has(key)) {
        const hostId = computer.id
        this.deviceWorkspaces.set(key, { id: key, remote: () => true, label: () => computer.name,
          invoke: (command, args) => this.workspaceInvoke(command, { ...args, hostId,
            ...(args.sessionId ? { sessionId: `${args.sessionId}_executor_${hostId}` } : {}) }),
          preview: (url, directory) => this.api("/hosts/preview", { hostId, directory, url }),
        })
      }
      return this.deviceWorkspaces.get(key)!
    }
    if (!hostId) return this.workspace
    const key = computer ? `${threadId}:checkout:${hostId}:${computer.directory}` : `${threadId}:${participantId ?? ""}:${hostId}:${previous?.executionDirectory ?? "project"}`
    if (!this.deviceWorkspaces.has(key)) this.deviceWorkspaces.set(key, deviceWorkspace(this, computer ? { threadId, hostId, projectFolder: computer.projectFolder, projectDirectory: computer.projectDirectory } : { threadId, participantId, modelId }, hostId, key))
    return this.deviceWorkspaces.get(key)!
  }
  private remoteTerminals = new Set<string>()
  private terminalPolls = new Map<string, { owner: number; timer: ReturnType<typeof setInterval> }>()
  private async workspaceInvoke<T>(command: string, args: Record<string, unknown>): Promise<T> {
    const sessionId = String(args.sessionId ?? "")
    const remote = Boolean(args.hostId) || this.hosts.locations.some(l=>l.localDirectory===args.directory)
    if (command === "terminal_attach" && remote) {
      this.remoteTerminals.add(sessionId)
      const previous = this.terminalPolls.get(sessionId); if(previous)clearInterval(previous.timer)
      await this.api("/hosts/terminal/attach", { ...args, output: undefined })
      let after=0, polling=false
      const output=args.output as {onmessage:(event:unknown)=>void},owner=Number(args.owner)
      const refresh=async()=>{
        if(polling)return;polling=true
        try {
          const response=await this.api<{events:{sequence:number;type:string}[];gap:boolean}>(`/hosts/terminal/read?id=${encodeURIComponent(sessionId)}&owner=${owner}&after=${after}`)
          if(this.terminalPolls.get(sessionId)?.owner!==owner)return
          if(response.gap)output.onmessage({type:"data",bytes:Array.from(new TextEncoder().encode("\r\n[Earlier remote terminal output is unavailable]\r\n")),replay:true})
          for(const event of response.events){output.onmessage(event);after=event.sequence}
        } catch {if(this.terminalPolls.get(sessionId)?.owner===owner){clearInterval(this.terminalPolls.get(sessionId)!.timer);output.onmessage({type:"exit",code:null})}}
        finally{polling=false}
      }
      this.terminalPolls.set(sessionId,{owner,timer:setInterval(()=>void refresh(),250)});void refresh();return undefined as T
    }
    if(command==="terminal_control"&&this.remoteTerminals.has(sessionId)){
      const action=args.action as {kind:string},poll=this.terminalPolls.get(sessionId)!
      if(poll && ["detach","close"].includes(action.kind))clearInterval(poll.timer)
      return this.api<T>("/hosts/terminal/control",{...args,id:crypto.randomUUID()})
    }
    if(remote)return this.api<T>("/hosts/workspace",{...args,command,...(command==="project_git_action"?{id:crypto.randomUUID()}: {})})
    return nativeInvoke<T>(command,args)
  }
  private workspaceAccess(): WorkspaceAccess {
    return {
      remote: directory => this.hosts.locations.some(l=>l.localDirectory===directory),
      label: directory => { const location = this.hosts.locations.find(l=>l.localDirectory===directory); return location ? this.hosts.hosts.find(h=>h.id===location.hostId)?.name ?? "SSH unavailable" : "Local" },
      invoke: <T,>(command: string, args: Record<string, unknown>) => this.workspaceInvoke<T>(command,args),
      preview: (url, directory) => this.hosts.locations.some(l=>l.localDirectory===directory) ? this.api("/hosts/preview",{url,directory}) : Promise.resolve(url),
    }
  }
  async refreshHosts() { this.hosts = await this.api<HostCatalog>("/hosts"); this.workspace = this.workspaceAccess(); return this.hosts }
  delegations: import("@/shared/delegation").DelegationAccess = {
    views: () => this.runtime.delegations ?? [],
    start: async input => {
      await this.queue
      const result = await this.api<import("@/shared/delegation").DelegationView>("/delegations", input)
      await this.refreshRuntime()
      return result
    },
    action: async (id, action) => {
      const result = await this.api("/delegations/action", { id, action })
      await this.refreshRuntime()
      return result
    },
  }
  team: import("@/shared/team").TeamAccess = {
    list: async threadId => { await this.queue; return this.api(`/team?threadId=${encodeURIComponent(threadId)}`) },
    action: (id, action) => this.api("/team/action", { id, action }),
  }
  readonly checkedImportSources = new Set<string>()
  private listeners = new Set<(runs: RunView[]) => void>()
  private poll?: ReturnType<typeof setInterval>
  private polling = false
  runtime: RuntimeView = { runs: [], approvals: [] }
  connectionError = ""
  async api<T>(path: string, body?: unknown, signal: AbortSignal | null = AbortSignal.timeout(70_000)): Promise<T> {
    const response = await fetch(`http://127.0.0.1:${this.port}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body), signal,
    })
    if (response.status === 404) throw new Error("This hub does not support the requested action. Restart the hub to load the latest version.")
    if (response.status === 401) throw new Error("Hub access was rejected. Reconnect with the current access token.")
    const result = await response.json()
    if (!response.ok) throw new Error(result.error ?? `Hub returned ${response.status}`)
    return result as T
  }
  uploadAttachment: NonNullable<WorkspaceRunner["uploadAttachment"]> = async (file, name, mimeType) => {
    const response = await fetch(`http://127.0.0.1:${this.port}/artifacts`, {
      method: "POST", headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/octet-stream" },
      body: file, signal: AbortSignal.timeout(30_000),
    })
    if (!response.ok) throw new Error(`Couldn’t attach ${name} (HTTP ${response.status}).`)
    const { hash } = await response.json()
    return { hash, name, mimeType, size: file.size }
  }
  readAttachment = async (hash: string) => {
    const response = await fetch(`http://127.0.0.1:${this.port}/artifacts/${encodeURIComponent(hash)}`, {
      headers: { Authorization: `Bearer ${this.token}` }, signal: AbortSignal.timeout(30_000),
    })
    if (!response.ok) throw new Error("Attachment is unavailable.")
    return response.blob()
  }
  readSource: import("@/shared/imports").ReadSourceChat = async (id, signal) => {
    const result = await this.api<import("@/shared/imports").SourceChat>(`/imports/read?id=${encodeURIComponent(id)}`, undefined, signal ?? null)
    return {...result, readImage: (path: string) => this.api<string>("/imports/remote/image",{id,path})}
  }
  resumeSource: NonNullable<WorkspaceRunner["resumeSource"]> = (threadId, modelId) => {
    const queue = this.queue
    const resume = queue.then(async () => {
      const result = await this.api<import("@/shared/imports").SourceContinuation>("/imports/resume", { threadId, modelId, expectedRevision: this.revision })
      this.revision = result.revision
      return result
    })
    this.queue = queue.then(() => resume.then(() => {}, () => {}))
    return resume
  }
  async linkRemote(local: DesktopState, sourceId: string, projectId: string, keys: string[]) {
    await this.save(local)
    const snapshot = await this.api<HubSnapshot>("/imports/remote/link", {sourceId,projectId,keys,expectedRevision:this.revision})
    validateProjects(snapshot.projects);this.revision=snapshot.revision
    return this.restore(snapshot,local)
  }
  async catalog() {
    const catalog = await this.api<Catalog>("/catalog").finally(() => this.usage.prefetch())
    if (catalog.version !== CATALOG_VERSION || !catalog.detection || !Array.isArray(catalog.accounts) || !Array.isArray(catalog.models) || !Array.isArray(catalog.removedAccounts)) {
      this.models = []
      this.modelCatalogReady = false
      throw new Error("The hub is running an incompatible version. Restart the Helios hub, then choose Detect again.")
    }
    this.models = catalog.models
    this.modelCatalogReady = true
    this.usage.reconcile(catalog.accounts)
    return catalog
  }
  private async refreshRuntime() {
    if (this.polling) return
    this.polling = true
    try {
      const cursor = Math.max(0, ...this.runtime.runs.map(run => run.sequence))
      const update = await this.api<RuntimeView>(`/runtime?after=${cursor}`)
      this.applyRuntime(update)
      this.connectionError = ""
    } catch (error) { this.connectionError = `Connection interrupted. Work may still be running: ${String(error)}` }
    finally { this.polling = false; for (const listener of this.listeners) listener(this.runtime.runs) }
  }
  private applyRuntime(update: RuntimeView) {
    const runs = new Map(this.runtime.runs.map(run => [run.id, run]))
    const completedAccounts = new Set<string>()
    for (const run of update.runs) {
      const previous = runs.get(run.id)
      if (previous && previous.sequence >= run.sequence) continue
      runs.set(run.id, run)
      if (run.state === "completed" && previous?.state !== "completed" && run.turn.providerKind !== "cursor") {
        completedAccounts.add(run.accountId)
      }
    }
    this.runtime = { ...this.runtime, ...update, runs: [...runs.values()] }
    if (completedAccounts.size) this.usage.afterResponses(completedAccounts)
  }
  subscribe = (listener: (runs: RunView[]) => void) => {
    this.listeners.add(listener)
    if (!this.poll) { void this.refreshRuntime(); this.poll = setInterval(() => void this.refreshRuntime(), 1000) }
    return () => { this.listeners.delete(listener); if (!this.listeners.size) { clearInterval(this.poll); this.poll = undefined } }
  }
  queueFollowUp: NonNullable<WorkspaceRunner["queueFollowUp"]> = async (id, runId, prompt) => {
    await this.api("/runs/queue", { id, runId, prompt })
    await this.refreshRuntime()
  }
  steer: NonNullable<WorkspaceRunner["steer"]> = async input => { await this.api("/steer", input); await this.refreshRuntime() }
  async stop(threadId: string) { await this.api("/stop", { threadId }); await this.refreshRuntime() }
  skills: NonNullable<WorkspaceRunner["skills"]> = async (threadId, modelId, computerId, projectFolder, projectDirectory) => {
    await this.queue
    return this.api("/skills", { threadId, modelId, computerId, projectFolder, projectDirectory })
  }
  run: WorkspaceRunner["run"] = async (request, options) => {
    await this.queue
    const previous = this.runtime.runs.filter(run => run.threadId === request.sessionId && (!request.participantId || run.participantId === request.participantId)).at(-1)
    const modelId = request.modelId ?? this.models.find(model => !previous || model.id.startsWith(`${previous.accountId}/`))?.id
    if (!modelId || !request.turnId) throw new Error("Connect a coding agent in Settings → Agent, or select an authenticated account and model")
    const model = this.models.find(model => model.id === modelId)
    const reasoningEffort = resolveReasoningEffort(model, request.reasoningEffort)
    const serviceTier = model?.supportsFast && request.fast !== undefined ? request.fast ? "priority" : "default" : undefined
    const input = { id: request.turnId, computerId: request.computerId, projectFolder: request.projectFolder, threadId: request.sessionId, participantId: request.participantId, directory: request.directory, prompt: request.prompt, mode: request.mode, modelId, reasoningEffort, serviceTier, operation: request.operation, agentMode: request.agentMode, permission: request.permission, attachments: request.attachments }
    const view = await this.api<RuntimeView>("/runs", input)
    this.applyRuntime(view)
    return new Promise<void>((resolve, reject) => {
      const receive = (runs: RunView[]) => {
        const run = runs.find(r => r.id === input.id)
        if (!run) return
        options.onUpdate({ type: "turn", turn: run.turn })
        if (!activeRun(run.state) || run.state === "uncertain") {
          unsubscribe(); options.signal.removeEventListener("abort", stop)
          if (run.turn.error) reject(new Error(run.turn.error)); else resolve()
        }
      }
      const stop = () => { void this.stop(request.sessionId).catch(error => { this.connectionError = String(error) }) }
      const unsubscribe = this.subscribe(receive)
      options.signal.addEventListener("abort", stop, { once: true })
      if (options.signal.aborted) stop()
      receive(this.runtime.runs)
    })
  }

  private revision = 0
  private previous = ""
  private historyEpoch = 0
  private historyAdds: { epoch: number; project: SavedProject }[] = []

  refreshHistory(state: DesktopState, accountIds: string[], directory?: string) {
    const known = this.projectData(state)
    const knownThreads = new Set(known.flatMap(project => project.sessions.map(thread => thread.id)))
    const saved = this.save(state)
    const refresh = saved.then(async () => {
      const snapshot = await this.api<HubSnapshot & { warnings: string[] }>("/imports/sync", { accountIds, directory, expectedRevision: this.revision })
      validateProjects(snapshot.projects)
      const changed = snapshot.projects.flatMap(project => {
        const sessions = project.sessions.filter(thread => thread.importInfo && !knownThreads.has(thread.id))
        return sessions.length || !known.some(item => item.id === project.id) ? [{ ...project, sessions }] : []
      })
      if (changed.length) {
        const epoch = ++this.historyEpoch
        this.historyAdds.push(...changed.map(project => ({ epoch, project })))
        for (const project of snapshot.projects) this.rememberProject(project)
      }
      this.revision = snapshot.revision
      return { projects: changed, warnings: snapshot.warnings }
    })
    this.queue = saved.then(() => refresh.then(() => {}, () => {}))
    return refresh
  }

  private queue: Promise<void> = Promise.resolve()
  private identities = new Map<string, { id: string; workspaceId: string; folders?: ProjectFolder[]; sources?: Record<string, ImportInfo> }>()
  private threadProjects = new Map<string, string>()
  private rememberProject(project: SavedProject) {
    const sources: Record<string, ImportInfo> = {}
    for (const thread of project.sessions) {
      this.threadProjects.set(thread.id, project.directory)
      if (thread.importInfo) sources[thread.id] = thread.importInfo
    }
    this.identities.set(project.directory, { id: project.id, workspaceId: project.workspaceId, folders: project.folders, sources })
  }
  private token: string
  constructor(token: string, private readonly port = 1421) { this.token = token }
  private async request(path: string, body?: unknown): Promise<HubSnapshot> {
    const response = await fetch(`http://127.0.0.1:${this.port}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    })
    if (response.status === 404) throw new Error("This hub does not support the requested action. Restart the hub to load the latest version.")
    if (response.status === 401) throw new Error("Hub access was rejected. Reconnect with the current access token.")
    const result = await response.json()
    if (!response.ok) throw new Error(result.error ?? `Hub returned ${response.status}`)
    validateProjects(result.projects)
    if (typeof result.hubId !== "string" || !/^[a-zA-Z0-9_-]{1,120}$/.test(result.hubId)) throw new Error("Invalid hub identity")
    if (!Number.isSafeInteger(result.revision) || result.revision < 0) throw new Error("Invalid hub revision")
    return result
  }
  private projectData(state: DesktopState): SavedProject[] {
    return state.projects.map(p => {
      let identity = this.identities.get(p.directory)
      if (!identity) {
        identity = { id: p.id ?? crypto.randomUUID(), workspaceId: p.workspaceId ?? crypto.randomUUID() }
        this.identities.set(p.directory, identity)
      }
      return { id: identity.id, workspaceId: identity.workspaceId, hostId: "local", directory: p.directory, registration: p.registration, name: p.name, folders: p.folders, agentDefaults: p.agentDefaults, sessions: p.sessions.map(t => ({
        id: t.id, title: t.title, parentThreadId: t.parentThreadId, participantId: t.participantId, mode: t.mode, modelId: t.modelId, agentMode: t.agentMode, permission: t.permission, reasoningEffort: t.reasoningEffort, fast: t.fast, turns: t.importInfo ? [] : t.turns.filter(turn => !turn.pendingAdmission && !this.runtime.runs.some(run => run.id === turn.id)), files: t.files, updatedAt: t.updatedAt,
      })) }
    })
  }
  async connect(local: DesktopState): Promise<DesktopState> {
    let snapshot = await this.request("/snapshot")
    this.revision = snapshot.revision
    for (const p of snapshot.projects) this.rememberProject(p)
    // Existing hub threads win. Local-only threads are imported once by identity.
    const importKey = `helios.imported.${snapshot.hubId}`
    const imported = localStorage.getItem(importKey) ? [] : this.projectData(local)
    const existingIds = new Set(snapshot.projects.flatMap(p => p.sessions.map(s => s.id)))
    const projects = snapshot.projects.map(p => ({ ...p, sessions: [...p.sessions] }))
    for (const p of imported) {
      const target = projects.find(candidate => candidate.directory === p.directory)
      const sessions = p.sessions.filter(s => !existingIds.has(s.id))
      if (target) target.sessions.push(...sessions)
      else projects.push({ ...p, sessions })
    }
    if (JSON.stringify(projects) !== JSON.stringify(snapshot.projects)) {
      snapshot = await this.request("/workspace", { id: crypto.randomUUID(), expectedRevision: this.revision, projects })
      this.revision = snapshot.revision
    }
    await this.refreshHosts()
    this.runtime = await this.api<RuntimeView>("/runtime")
    localStorage.setItem(importKey, "complete")
    return this.restore(snapshot, local)
  }
  private restore(snapshot: HubSnapshot, local: DesktopState) {
    for (const project of snapshot.projects) this.rememberProject(project)
    const restored: DesktopState = { ...local, directory: snapshot.projects.some(project => project.directory === local.directory && projectVisible(project)) ? local.directory : snapshot.projects.find(project => projectVisible(project))?.directory, projects: snapshot.projects.map(p => {
      const view = local.projects.find(v => v.directory === p.directory)
      return { ...p, tabs: view?.tabs.filter(id => p.sessions.some(t => t.id === id)) ?? [], active: view?.active,
        sessions: p.sessions.map(t => ({ ...view?.sessions.find(s => s.id === t.id), ...t, parentThreadId: t.parentThreadId, permission: t.permission, reasoningEffort: t.reasoningEffort, fast: t.fast, draft: view?.sessions.find(s => s.id === t.id)?.draft ?? "" })) }
    }) }
    this.previous = JSON.stringify(this.projectData(restored))
    return restored
  }
  async importCodex(local: DesktopState, accountId: string, selections: import("@/shared/imports").ImportSelection[], automatic = false, reconcile = false) {
    await this.save(local)
    const snapshot = await this.api<HubSnapshot & { warnings: string[] }>("/imports/codex", { accountId, selections, automatic, reconcile, expectedRevision: this.revision })
    validateProjects(snapshot.projects)
    this.revision = snapshot.revision
    return { state: this.restore(snapshot, local), warnings: snapshot.warnings ?? [] }
  }
  save(state: DesktopState) {
    const captured = this.historyEpoch
    const projects = this.projectData(state)
    this.queue = this.queue.then(async () => {
      for (const { project, epoch } of this.historyAdds) {
        if (epoch <= captured) continue
        const target = projects.find(item => item.id === project.id)
        if (!target) { projects.push(project); continue }
        target.sessions.push(...project.sessions.filter(thread => !target.sessions.some(item => item.id === thread.id)))
      }
      const encoded = JSON.stringify(projects)
      if (encoded === this.previous) return
      const snapshot = await this.request("/workspace", { id: crypto.randomUUID(), expectedRevision: this.revision, projects })
      this.revision = snapshot.revision
      for (const project of snapshot.projects) this.rememberProject(project)
      this.previous = encoded
      this.historyAdds = this.historyAdds.filter(addition => addition.epoch > captured)
    })
    // A failed queue stays failed: later UI writes cannot overwrite conflicting state.
    return this.queue
  }
}
