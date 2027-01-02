import type { ImportInfo } from "@/shared/imports"
import { localFolderAccess } from "./Workspace/workspaceAccess"
import { accountDevice } from "@/shared/devices"
import { delegatedResponseInProgress, delegationWait } from "@/shared/delegation"
import { deviceWorkspace } from "./Workspace/deviceWorkspace"
import { invoke as nativeInvoke, isTauri } from "@tauri-apps/api/core"
import type { ComputerReadinessInfo, HostCatalog, UploadFile, WorkspaceAccess, WorkspaceComputer } from "@/shared/hosts"
import type { DeviceCatalog } from "@/shared/devices"
import type { ApprovalAnswer, Catalog, QueuedRunAction, RunView, RuntimeSnapshot, RuntimeView, VisualReplies } from "@/shared/runtime"
import { RunStream, type WireRuntime } from "@/shared/runDelta"
import { activeRun, CATALOG_VERSION, runsByThread, turnPermission } from "@/shared/runtime"
import { modelTurnSettings, type AcpModelOptions, type Model, type WorkspaceRunner } from "@/shared/runner"
import { desktopStartedAt, desktopForStorage, projectKey, type DesktopState } from "@/features/Sessions"
import type { HubSnapshot, ProjectFolderListing, SavedProject, WorkspaceProject } from "@/shared/hub"
import type { Session, Turn } from "@/features/Sessions"
import { projectVisible, sameProjectFolder, validateProjects } from "@/shared/hub"
import { HubUsage } from "./usage"
import { overlappingDirectories, projectRelativePath, type ProjectReference } from "@/shared/projectReference"

class ChatDeletionBusy extends Error {}
class DuplicateProjectFolders extends Error {}
class HubHttpError extends Error {}

function withoutTurns(projects: WorkspaceProject[]) {
  return projects.map(project => ({ ...project, sessions: project.sessions.map(({ turns: _turns, ...thread }) => thread) }))
}

async function workspaceDigest(projects: WorkspaceProject[]) {
  const encoded = new TextEncoder().encode(JSON.stringify(projects))
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", encoded)), byte => byte.toString(16).padStart(2, "0")).join("")
}

const noMoves: readonly import("@/shared/chatMove").ChatMoveView[] = []

export class HubClient implements WorkspaceRunner {
  chatLink?: WorkspaceRunner["chatLink"]
  private openChat?: (request: { select: string; requestId: string }) => void
  readonly usage = new HubUsage((path, timeout) => this.api(path, undefined, AbortSignal.timeout(timeout)),
    (id, action, attemptId) => this.api("/usage/login", { id, action, attemptId }))
  writePullRequest = (modelId: string, evidence: string) =>
    this.api<{ title: string; body: string }>("/pr/write", { modelId, evidence }, AbortSignal.timeout(180_000))
  models: Model[] = []
  lastCatalog?: Catalog
  private acpOptions = new Map<string, Promise<AcpModelOptions>>()
  modelCatalogReady = false
  hosts: HostCatalog = { hosts: [] }
  private deviceWorkspaces = new Map<string, WorkspaceAccess>()
  private localInvoke: WorkspaceAccess["invoke"] = (command, args) => command === "project_git_action"
    ? this.api("/project/git", { ...args, id: crypto.randomUUID() }, null)
    : command === "project_edit_file" || command === "project_save_file"
    ? this.api("/project/file-edit", { ...args, command }, null)
    : this.browserWorkspace ? this.browserWorkspace.invoke(command, args) : nativeInvoke(command, args)
  private localWorkspace: WorkspaceAccess = {
    id: "local-checkout", fileEditing: true, remote: () => false, label: () => "This computer", preview: async url => url,
    invoke: this.localInvoke,
  }
  workspace = this.localWorkspace
  checkoutInUse = (computerId: string, directory: string) => this.runtime.runs.some(run =>
    activeRun(run.state) && (run.hostId ?? "local") === computerId &&
    (run.workspaceRoots ?? [run.executionDirectory ?? run.projectDirectory]).some(root => root && overlappingDirectories(root, directory)))
  async refreshHosts() { return this.hosts = await this.api<HostCatalog>("/hosts") }
  probeHost: NonNullable<WorkspaceRunner["probeHost"]> = async hostId => {
    this.hosts = await this.api<HostCatalog>("/hosts/probe", { id: hostId })
    if (this.hosts.hosts.find(host => host.id === hostId)?.status === "connected") {
      await this.readDeviceCatalog("/devices?check=1&hostId=" + encodeURIComponent(hostId))
      await this.catalog({ hostId })
    }
  }
  computerName = (id: string) => this.hosts.hosts.find(host => host.id === id)?.name
  computers = async (projectId: string, checkHostId?: string): Promise<WorkspaceComputer[]> =>
    (await this.folderCatalog(projectId, checkHostId)).computers.filter(computer => computer.folders?.length)

  // Calls that overlap share one /devices and /hosts read, since several views ask for the computer list together.
  private catalogReads = new Map<string, Promise<DeviceCatalog>>()
  private readDeviceCatalog(catalogPath: string) {
    let read = this.catalogReads.get(catalogPath)
    if (!read) {
      read = Promise.all([this.api<DeviceCatalog>(catalogPath), this.refreshHosts()]).then(([devices]) => devices)
      this.catalogReads.set(catalogPath, read)
      const done = () => { if (this.catalogReads.get(catalogPath) === read) this.catalogReads.delete(catalogPath) }
      read.then(done, done)
    }
    return read
  }

  folderCatalog = async (projectId: string, checkHostId?: string) => {
    const catalogPath = checkHostId ? "/devices?check=1&hostId=" + encodeURIComponent(checkHostId) : "/devices"
    const devices = await this.readDeviceCatalog(catalogPath)
    const project = this.identities.get(projectId)
    const hosts = new Map(this.hosts.hosts.map(host => [host.id, host.name]))
    const mapped = devices.workspaces.filter(folder => folder.projectId === project?.id)
    for (const folder of [...(project ? [project, ...project.folders ?? []] : []), ...mapped]) {
      if (folder.hostId !== "local" && !hosts.has(folder.hostId)) hosts.set(folder.hostId, folder.hostId)
    }
    const modelAccounts = new Set(this.models.map(model => model.id.split("/")[0]))
    const computer = (hostId: string, name: string): WorkspaceComputer => {
      const local = hostId === "local"
      const host = this.hosts.hosts.find(row => row.id === hostId)
      const device = devices.devices.find(row => row.hostId === hostId)
      const check = devices.checks?.find(row => row.hostId === hostId)
      const available = local || device?.status === "connected"
      const filesAvailable = available || Boolean(device && host?.status === "connected")
      const readiness: ComputerReadinessInfo = {
        error: check?.error ?? device?.error ?? host?.error,
        runtimeUpdate: device?.runtimeUpdate,
        canRecoverRuntime: Boolean(device && devices.expectedCatalogVersion && !available && device.runtimeUpdate !== "newer"),
        accountIds: this.modelCatalogReady ? this.lastCatalog?.accounts
          .filter(account => (account.hostId ?? "local") === hostId && !account.error && !account.authRequired && modelAccounts.has(account.id))
          .map(account => account.id) : undefined,
      }
      const folders = [...new Set([
        ...(project?.hostId === hostId ? [project.directory] : []),
        ...mapped.filter(folder => folder.hostId === hostId).map(folder => folder.directory),
        ...(project?.folders ?? []).filter(folder => folder.hostId === hostId).map(folder => folder.directory),
      ])]
      return { id: hostId, name, directory: folders[0] ?? "", available, filesAvailable, readiness, folders, projectId: project?.id,
        projectDirectory: project?.directory, kind: local ? "local" : "device" }
    }
    const computers = [computer("local", "This computer"), ...[...hosts].map(([id, name]) => computer(id, name))]
    return { computers, workspaces: devices.workspaces }
  }
  async verifyProjectFolder(hostId: string, directory: string) {
    return (await this.api<{ directory: string }>("/project/folder", { hostId, directory }, AbortSignal.timeout(65_000))).directory
  }
  cloneProjectRepository = (url: string, parent: string) =>
    this.api<{ directory: string }>("/project/clone", { url, parent }, AbortSignal.timeout(620_000)).then(result => result.directory)
  listProjectFolders = (hostId: string, directory: string) =>
    this.api<ProjectFolderListing>("/project/folder", { hostId, directory, list: true }, AbortSignal.timeout(65_000))
  async prepareDeviceCheckout(projectId: string, hostId: string, destination: string, sourceDirectory: string, allowCopy: boolean) {
    await this.queue
    if (!this.identities.has(projectId)) throw new Error("Save this project in the hub before adding a device.")
    return this.api<{ directory: string }>("/devices/setup-project", { projectId, hostId, directory: destination, sourceDirectory, prepare: allowCopy ? "clone-or-copy" : "clone" }, AbortSignal.timeout(190_000))
  }
  chatWorktree = (threadId: string) => this.runtime.worktrees?.find(worktree => worktree.threadId === threadId)
  runSetup = (threadId: string) => this.api<void>("/worktrees/setup", { threadId, action: "Run" })
  removeChatWorktree = async (threadId: string, terminals: string[]) => { await this.api("/worktrees/remove", { threadId, terminals }); await this.refreshRuntime() }
  private chatRuns(threadId: string) {
    return runsByThread(this.runtime.runs).get(threadId) ?? []
  }
  lastCheckout = (threadId: string, computerId: string, folders: readonly string[]) => {
    const run = this.chatRuns(threadId).slice().reverse().find(run => !run.assignmentId &&
      (run.runtimeHostId ?? run.hostId ?? "local") === computerId && Boolean(run.nativeTurnId || activeRun(run.state) || run.state === "completed") &&
      folders.includes(run.executionDirectory ?? run.projectDirectory ?? ""))
    return run?.executionDirectory ?? run?.projectDirectory
  }
  recentFileChanges = (threadId: string): ProjectReference[] => this.chatRuns(threadId)
    .filter(run => run.state === "completed" && run.fileChanges?.length)
    .sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0))
    .slice(0, 5)
    .flatMap(run => {
      const directory = run.executionDirectory ?? run.projectDirectory
      if (!directory) return []
      const prefix = directory.endsWith("/") ? directory : directory + "/"
      const hostId = run.runtimeHostId ?? run.hostId ?? "local"
      return (run.fileChanges ?? []).flatMap(file => {
        const path = file.path.startsWith(prefix) ? file.path.slice(prefix.length) : file.path
        return path && projectRelativePath(path) ? [{ hostId, directory, path }] : []
      })
    })
  resolvePreview: NonNullable<WorkspaceRunner["resolvePreview"]> = (projectId, route) =>
    this.api("/project/preview-ports/resolve", { projectId, route }, AbortSignal.timeout(25_000))
  previewRunRoot: NonNullable<WorkspaceRunner["previewRunRoot"]> = (chatId, runId) => {
    const run = this.runtime.runs.find(run => run.id === runId && run.threadId === chatId)
    const directory = run?.executionDirectory ?? run?.projectDirectory
    if (run && directory) return { computerId: run.runtimeHostId ?? run.hostId ?? "local", directory }
  }

  lastChatRun = (id: string) => {
    const runs = this.chatRuns(id)
    let index = runs.length - 1
    for (; index >= 0; index--) {
      const candidate = runs[index]
      if (candidate.modelId || candidate.nativeTurnId || candidate.state === "completed") break
    }
    const run = runs[index]
    if (!run) return
    const host = run.hostId ?? run.runtimeHostId
    const model = this.models.find(option => option.id === run.modelId)
    return {
      hostId: host ?? "local",
      device: host && host !== "local" ? this.computerName(host) ?? host : "This computer",
      directory: run.executionDirectory ?? run.projectDirectory, branch: run.branch,
      access: run.runtimeHostId ? this.workspaceFor(id, run.participantId, run.modelId) :
        host && host !== "local" ? undefined : this.localWorkspace,
      model: model?.name ?? run.modelId?.slice(run.accountId.length + 1),
      agentId: model?.agentId,
      reasoningEffort: run.reasoningEffort ?? run.turn?.reasoningEffort,
      provider: run.providerKind ?? model?.providerKind ?? "codex" as const,
    }
  }
  remoteExecutionHost = (_directory: string, threadId: string, participantId?: string, modelId?: string, computer?: WorkspaceComputer) => {
    if (computer) return computer.kind === "local" ? undefined : computer.name
    const runs = this.chatRuns(threadId).filter(run => (!participantId || run.participantId === participantId))
    const current = this.chatRuns(threadId).find(run => activeRun(run.state) && !run.assignmentId &&
      (!modelId || run.accountId === modelId.split("/")[0]))
    const last = runs.at(-1)
    const recorded = current ?? (participantId || !modelId ? last : runs.filter(run => run.accountId === modelId.split("/")[0]).at(-1))
    const account = modelId?.split("/")[0] ?? last?.accountId ?? this.models[0]?.id.split("/")[0]
    const hostId = current ? current.hostId ?? current.runtimeHostId : accountDevice(account ?? recorded?.accountId ?? "")?.hostId
    return hostId ? this.hosts.hosts.find(host => host.id === hostId)?.name ?? "Remote computer" : undefined
  }
  contextFor: NonNullable<WorkspaceRunner["contextFor"]> = (threadId, model, participantId, computer) => {
    const account = model.id.split("/")[0]
    const host = accountDevice(account)?.hostId ?? "local"
    if (computer && computer.id !== host) return
    const child = this.delegations.views().find(task => task.child.id === threadId)
    const checkout = child?.directory ?? this.chatWorktree(threadId)?.directory ?? computer?.directory
    const codex = model.providerKind === "codex"
    const history = this.chatRuns(threadId).slice().reverse()
    const revision = history.findIndex(run => run.replacesTurnId)
    const runs = revision < 0 ? history : history.slice(0, revision + 1)
    const latest = runs.find(run => run.accountId === account && (run.runtimeHostId ?? "local") === host &&
      (run.modelId || activeRun(run.state)) && (!participantId || (codex && !child) || run.participantId === participantId) &&
      (codex || !checkout || (run.executionDirectory ?? run.projectDirectory) === checkout))
    if (!latest?.nativeThreadId) return
    return runs.find(run => run.participantId === latest.participantId &&
      run.nativeThreadId === latest.nativeThreadId && run.contextUsage)
  }
  commandsFor: NonNullable<WorkspaceRunner["commandsFor"]> = (directory, threadId, modelId, participantId, computer) => {
    const account = modelId.split("/")[0]
    const host = accountDevice(account)?.hostId ?? "local"
    if (computer?.available === false || (computer?.id ?? "local") !== host) return
    const child = this.delegations.views().find(task => task.child.id === threadId)
    const checkout = child?.directory ?? this.chatWorktree(threadId)?.directory ?? computer?.directory ?? (host === "local" ? directory : undefined)
    if (!checkout) return
    const matches = this.chatRuns(threadId).filter(run => run.accountId === account &&
      (!participantId || run.participantId === participantId) && !run.assignmentId && run.nativeThreadId &&
      (run.runtimeHostId ?? "local") === host && (run.executionDirectory ?? run.projectDirectory ?? directory) === checkout).reverse()
    const latest = matches[0]
    return latest && matches.find(run => run.participantId === latest.participantId &&
      run.nativeThreadId === latest.nativeThreadId && run.commands !== undefined)?.commands
  }
  acpModelOptions = (modelId: string) => {
    const cached = this.acpOptions.get(modelId)
    if (cached) return cached
    const pending = this.api<AcpModelOptions>("/catalog/acp-options", { modelId }).then(options => {
      if (this.acpOptions.get(modelId) === pending) {
        this.models = this.models.map(model => model.id === modelId ? { ...model, ...options } : model)
      }
      return options
    }, error => {
      if (this.acpOptions.get(modelId) === pending) this.acpOptions.delete(modelId)
      throw error
    })
    this.acpOptions.set(modelId, pending)
    return pending
  }
  computerFor: NonNullable<WorkspaceRunner["computerFor"]> = async (directory, threadId, participantId, modelId) => {
    const runs = this.chatRuns(threadId).filter(run => !run.assignmentId)
    const current = runs.find(run => activeRun(run.state) && (!modelId || run.accountId === modelId.split("/")[0]))
    const last = runs.filter(run => !participantId || run.participantId === participantId).at(-1)
    const account = modelId?.split("/")[0] ?? last?.accountId
    const recorded = current ?? runs.slice().reverse().find(run => run.accountId === account &&
      (!participantId || run.participantId === participantId || (run.providerKind ?? "codex") === "codex") &&
      (run.nativeTurnId || run.state === "completed")) ?? last
    const retiredHost = recorded && !recorded.runtimeHostId && recorded.hostId !== "local" &&
      account === recorded.accountId ? recorded.hostId : undefined
    const hostId = retiredHost ?? (current ? current.hostId ?? current.runtimeHostId : accountDevice(account ?? recorded?.accountId ?? "")?.hostId)
    const project = this.identities.get(this.threadProjects.get(threadId) ?? "")
    const child = this.delegations.views().find(task => task.child.id === threadId)
    const source = project?.sources?.[threadId]
    // A chat worktree is pinned to its computer. Its registered source folder still routes the turn.
    const worktree = child ? undefined : this.chatWorktree(threadId)
    const targetId = child?.computerId ?? worktree?.computerId ?? hostId ?? (recorded || modelId ? "local" : source?.sourceHost ?? project?.hostId) ?? "local"
    const { computers } = await this.folderCatalog(project?.id ?? "")
    const target = computers.find(computer => computer.id === targetId)
    if (!target) throw new Error("The parent agent’s computer is unavailable.")
    if (child) return { ...target, directory: child.directory, projectFolder: child.projectFolder }
    if (worktree) return { ...target, directory: worktree.directory, projectDirectory: directory, projectFolder: worktree.checkout,
      available: target.available && worktree.state === "ready" && (target.folders?.includes(worktree.checkout) ?? false),
      filesAvailable: (target.filesAvailable ?? target.available) && worktree.state === "ready" && (target.folders?.includes(worktree.checkout) ?? false) }
    if (retiredHost) return { ...target, directory: recorded?.executionDirectory ?? target.directory, available: false, filesAvailable: false }
    const previous = recorded?.runtimeHostId === (target.id === "local" ? undefined : target.id) ? recorded : undefined
    const folder = previous?.executionDirectory ?? previous?.projectDirectory ?? (source?.sourceHost === target.id ? source?.sourceDirectory : undefined) ?? target.directory
    return { ...target, directory: folder, projectDirectory: directory,
      projectFolder: folder || undefined,
      available: target.available && !!folder && (target.folders?.includes(folder) ?? false),
      filesAvailable: (target.filesAvailable ?? target.available) && !!folder && (target.folders?.includes(folder) ?? false) }
  }
  workspaceFor = (threadId: string, participantId?: string, modelId?: string, computer?: WorkspaceComputer) => {
    const child = this.delegations.views().find(task => task.child.id === threadId)
    if (child) {
      const key = `delegation:${threadId}:${child.directory}`
      if (!this.deviceWorkspaces.has(key)) {
        this.deviceWorkspaces.set(key, child.computerId === "local"
          ? { ...this.localWorkspace, id: key, invoke: (command, args) => this.localInvoke(command,
            { ...args, ...(args.directory === child.projectDirectory && { directory: child.directory }) }) }
          : deviceWorkspace(this, { threadId, hostId: child.computerId }, child.computerId, key))
      }
      return this.deviceWorkspaces.get(key)!
    }
    const previous = computer ? undefined : this.chatRuns(threadId).filter(r => (!participantId || r.participantId === participantId)).at(-1)
    const hostId = computer?.id ?? accountDevice(modelId?.split("/")[0] ?? previous?.accountId ?? "")?.hostId ?? previous?.runtimeHostId
    const saved = this.threadProjects.get(threadId)
    let localFolder = computer?.kind === "local" ? computer.projectFolder : undefined
    if (!computer && !hostId) {
      const recorded = this.chatRuns(threadId).filter(run =>
        (!participantId || run.participantId === participantId) && (!modelId || run.accountId === modelId.split("/")[0]) &&
        run.state !== "failed").at(-1)
      const source = saved ? this.identities.get(saved)?.sources?.[threadId] : undefined
      localFolder = recorded && !recorded.hostId ? recorded.executionDirectory : source?.sourceHost === "local" ? source.sourceDirectory : undefined
    }
    const project = computer?.projectDirectory ?? (saved ? this.identities.get(saved)?.directory : undefined)
    if (localFolder && project && localFolder !== project) {
      const key = `local-checkout:${project}:${localFolder}`
      if (!this.deviceWorkspaces.has(key)) this.deviceWorkspaces.set(key, localFolderAccess(this.localWorkspace, project, localFolder))
      return this.deviceWorkspaces.get(key)!
    }
    if (computer?.kind === "local") return this.localWorkspace
    if (!hostId) return this.workspace
    const key = computer ? `${threadId}:checkout:${computer.projectId ?? saved}:${hostId}:${computer.directory}` : `${threadId}:${participantId ?? ""}:${hostId}:${previous?.executionDirectory ?? "project"}`
    if (!this.deviceWorkspaces.has(key)) this.deviceWorkspaces.set(key, deviceWorkspace(this, computer ? { threadId, hostId, projectFolder: computer.projectFolder, projectDirectory: computer.projectDirectory, projectId: computer.projectId } : { threadId, participantId, modelId }, hostId, key))
    return this.deviceWorkspaces.get(key)!
  }
  delegations: import("@/shared/delegation").DelegationAccess = {
    views: () => this.runtime.delegations ?? [],
    run: task => this.runtime.runs.find(run => run.id === task.id && run.threadId === task.child.id),
    childRuns: threadId => this.chatRuns(threadId),
    action: async (id, action) => {
      const result = await this.api("/delegations/action", { id, action })
      await this.refreshRuntime()
      return result
    },
    startCompare: async input => {
      const result = await this.api<import("@/shared/delegation").DelegationView[]>("/compare", input)
      await this.refreshRuntime()
      return result
    },
    keepCompare: async id => {
      const result = await this.api<{ delegation: import("@/shared/delegation").DelegationView }>("/compare/keep", { id })
      await this.refreshRuntime()
      return result
    },
    judgePrompt: (threadId, groupId) => this.api<{ prompt: string }>("/compare/judge-prompt", { threadId, groupId }),
  }
  chatMoves: import("@/shared/chatMove").ChatMoveAccess = {
    views: () => this.runtime.moves ?? noMoves,
    start: (threadId, destinationId, modelId) => this.moveAction<{ missingEnvironment: string[] }>({ action: "start", threadId, destinationId, modelId }),
    check: id => this.moveAction({ action: "check", id }),
    keepOriginal: id => this.moveAction({ action: "keepOriginal", id }),
    dismiss: id => this.moveAction({ action: "dismiss", id }),
  }
  private async moveAction<T = void>(input: object) {
    const result = await this.api<T>("/chats/move", input, AbortSignal.timeout(600_000))
    await this.refreshRuntime()
    return result
  }
  private listeners = new Set<(runs: RunView[]) => void>()
  private socket?: WebSocket
  private reconnect?: ReturnType<typeof setTimeout>
  private disconnectNotice?: ReturnType<typeof setTimeout>
  private socketDelay = 500
  private socketUpdates = 0
  private polling = false
  private runtimeCursor = 0
  private queueRemovalRevision = 0
  runtime: RuntimeView = { runs: [], approvals: [] }
  connectionError = ""
  /** Streams files from disk to a device checkout. The first line of the body lists them. */
  upload<T>(input: Record<string, unknown>, files: UploadFile[], check = false): Promise<T> {
    const manifest = JSON.stringify({ files: files.map(({ path, file }) => ({ path, size: file.size })) }) + "\n"
    return this.api("/devices/upload?input=" + encodeURIComponent(JSON.stringify({ ...input, check })),
      new Blob([manifest, ...(check ? [] : files.map(({ file }) => file))]), check ? undefined : null)
  }
  async api<T>(path: string, body?: unknown, signal: AbortSignal | null = AbortSignal.timeout(70_000)): Promise<T> {
    const response = await this.fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": body instanceof Blob ? "application/octet-stream" : "application/json" },
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body), signal,
    })
    if (response.status === 404) throw new Error("This hub does not support the requested action. Restart the hub to load the latest version.")
    if (response.status === 401) throw new Error("Hub access was rejected. Reconnect with the current access token.")
    const result = await response.json()
    if (!response.ok) throw new Error(result.error ?? `Hub returned ${response.status}`)
    return result as T
  }
  uploadAttachment: NonNullable<WorkspaceRunner["uploadAttachment"]> = async (file, name, mimeType) => {
    const response = await this.fetch("/artifacts", {
      method: "POST", headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/octet-stream" },
      body: file, signal: AbortSignal.timeout(30_000),
    })
    if (!response.ok) throw new Error(`Couldn’t attach ${name} (HTTP ${response.status}).`)
    const { hash } = await response.json()
    return { hash, name, mimeType, size: file.size }
  }
  readAttachment = async (hash: string, signal?: AbortSignal) => {
    const timeout = AbortSignal.timeout(30_000)
    const response = await this.fetch(`/artifacts/${encodeURIComponent(hash)}`, {
      headers: { Authorization: `Bearer ${this.token}` }, signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
    if (!response.ok) throw new Error("Attachment is unavailable.")
    return response.blob()
  }
  readGitHub: NonNullable<WorkspaceRunner["readGitHub"]> = (request, signal) => this.api("/github", request, signal)
  readTurnPatch = (runId: string, hash: string) =>
    this.api<string>(`/runs/diff?${new URLSearchParams({ runId, hash })}`)
  readSource: import("@/shared/imports").ReadSourceChat = async (id, signal) => {
    const result = await this.api<import("@/shared/imports").SourceChat>(`/imports/read?id=${encodeURIComponent(id)}`, undefined, signal ?? null)
    return {...result, readImage: (path: string) => this.api<string>("/imports/remote/image",{id,path})}
  }
  showImported: NonNullable<WorkspaceRunner["showImported"]> = threadIds => {
    const queue = this.queue
    const show = queue.then(async () => {
      const snapshot = await this.api<HubSnapshot>("/imports/show", { threadIds, expectedRevision: this.revision })
      this.revision = snapshot.revision
    })
    this.queue = queue.then(() => show.then(() => {}, () => {}))
    return show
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
    return this.restore(snapshot, this.workspaceState(snapshot, local))
  }
  refreshModels = async (accountId?: string) => {
    const catalog = await this.catalog({ refresh: true, accountId })
    const error = accountId && catalog.accounts.find(account => account.id === accountId)?.error
    if (error) throw new Error(error)
  }
  async catalog(options?: { refresh?: boolean; accountId?: string; hostId?: string }) {
    const query = new URLSearchParams()
    if (options?.refresh) query.set("refresh", "1")
    if (options?.accountId) query.set("accountId", options.accountId)
    if (options?.hostId) query.set("hostId", options.hostId)
    const path = query.size ? `/catalog?${query}` : "/catalog"
    const catalog = await this.api<Catalog>(path).finally(() => this.usage.prefetch())
    this.acpOptions.clear()
    if (catalog.version !== CATALOG_VERSION || !catalog.detection || !Array.isArray(catalog.accounts) || !Array.isArray(catalog.models) || !Array.isArray(catalog.removedAccounts)) {
      this.models = []
      this.modelCatalogReady = false
      throw new Error("The hub is running an incompatible version. Restart the Helios hub, then choose Detect again.")
    }
    this.models = catalog.models
    this.lastCatalog = catalog
    this.modelCatalogReady = true
    this.usage.reconcile(catalog.accounts)
    this.notifyRuntimeListeners()
    return catalog
  }
  private async refreshRuntime() {
    if (this.polling) return
    this.polling = true
    const previous = this.runtime
    const previousError = this.connectionError
    this.runsChanged = false
    try {
      const queueRemovalRevision = this.queueRemovalRevision
      const socketUpdates = this.socketUpdates
      const update = await this.api<RuntimeView>(`/runtime?after=${this.runtimeCursor}${this.runtime.delegationsVersion ? `&delegations=${encodeURIComponent(this.runtime.delegationsVersion)}` : ""}`)
      if (socketUpdates !== this.socketUpdates) return
      if (queueRemovalRevision !== this.queueRemovalRevision) delete update.queued
      this.applyRuntime(update, true)
      this.cancelDisconnectNotice()
      this.connectionError = ""
    } catch (error) { this.connectionError = `Connection interrupted. Work may still be running: ${String(error)}` }
    finally {
      this.polling = false
      // Listeners re-render the desktop, so stay quiet unless the poll changed what they read (a new subscriber still gets one initial call).
      const changed = this.runsChanged || this.connectionError !== previousError || this.notifyNext ||
        (["approvals", "queued", "delegations", "worktrees", "setups", "removedTrees", "moves"] as const).some(key => this.runtime[key] !== previous[key] && JSON.stringify(this.runtime[key]) !== JSON.stringify(previous[key]))
      if (changed) this.notifyRuntimeListeners()
    }
  }
  private runsChanged = false
  private notifyNext = false
  private applyRuntime(update: Pick<RuntimeView, "runs"> & Partial<RuntimeView>, snapshot = false) {
    const runs = update.runs.length ? new Map(this.runtime.runs.map(run => [run.id, run])) : undefined
    const usageAccounts = new Set<string>()
    if (runs) for (const run of update.runs) {
      const previous = runs.get(run.id)
      // Only runtime reads and pushes can insert unseen runs in admission order with their delegation receipts.
      if (snapshot) this.runtimeCursor = Math.max(this.runtimeCursor, run.sequence)
      else if (!previous || (run.state !== "starting" && run.state !== "running")) continue
      if (previous && previous.sequence >= run.sequence) continue
      // Full catch-up runs and HTTP replies may overlap a socket update.
      if (previous?.turn && run.turn && previous.turn.id === run.turn.id) {
        const before = previous.turn.parts
        const parts = run.turn.parts
        for (let i = 0; i < parts.length; i++) {
          const old = before[i], part = parts[i]
          if (!old || old === part || old.type !== part.type) continue
          if (old.type === "text" && part.type === "text") {
            if (old.text === part.text && old.phase === part.phase) parts[i] = old
          } else if (old.type === "tool" && part.type === "tool" && old.output === part.output &&
            JSON.stringify(old) === JSON.stringify(part)) parts[i] = old
        }
        if (parts.length === before.length && parts.every((part, i) => part === before[i])) run.turn.parts = before
      }
      runs.set(run.id, run)
      this.runsChanged = true
      const dispatched = !!run.modelId && !previous?.modelId
      const settled = !!run.modelId && !activeRun(run.state) && (!previous || activeRun(previous.state))
      const steered = run.turn?.steers?.some(steer => steer.state === "accepted" &&
        !previous?.turn?.steers?.some(prior => prior.id === steer.id && prior.state === "accepted"))
      if (dispatched || settled || steered) usageAccounts.add(run.accountId)
    }
    this.runtime = { ...this.runtime, ...update, runs: runs ? [...runs.values()] : this.runtime.runs }
    if (usageAccounts.size) this.usage.refreshAccounts(usageAccounts)
  }
  private notifyRuntimeListeners() {
    this.notifyNext = false
    for (const listener of this.listeners) listener(this.runtime.runs)
  }
  private cancelDisconnectNotice() {
    clearTimeout(this.disconnectNotice)
    this.disconnectNotice = undefined
  }
  private connectRuntime() {
    if (!this.listeners.size || this.socket) return
    const socket = new WebSocket(`ws://127.0.0.1:${this.port}/ws`)
    this.socket = socket
    const stream = new RunStream()
    let notifiedRevision = 0
    let watchdog: ReturnType<typeof setTimeout>
    const resetWatchdog = () => { clearTimeout(watchdog); watchdog = setTimeout(() => socket.close(), 65_000) }
    resetWatchdog()
    socket.onopen = () => socket.send(JSON.stringify({ type: "auth", token: this.token }))
    socket.onmessage = event => {
      if (this.socket !== socket || socket.readyState !== WebSocket.OPEN) return
      resetWatchdog()
      try {
        const message = JSON.parse(String(event.data))
        if (message.type === "unauthorized") this.onRejected?.()
        if (message.type === "hello") {
          this.socketDelay = 500
          if (this.connectionError || this.disconnectNotice) this.usage.refreshStale()
          socket.send(JSON.stringify({ type: "subscribe", channel: "runtime", desktop: !!this.openChat, deltas: true, after: this.runtimeCursor, delegations: this.runtime.delegationsVersion }))
        } else if (message.type === "openChat") {
          this.openChat?.({ select: message.select, requestId: message.requestId })
        } else if (message.type === "runtime") {
          if (message.workspaceRevision > this.revision && message.workspaceRevision > notifiedRevision) {
            notifiedRevision = message.workspaceRevision
            this.workspaceChanged?.(notifiedRevision)
          }
          this.socketUpdates++
          const view = message.view as WireRuntime
          const update = { ...view, runs: stream.read(view.runs, message.frame) }
          this.runsChanged = false
          this.applyRuntime(update, true)
          this.cancelDisconnectNotice()
          this.connectionError = ""
          this.notifyRuntimeListeners()
        }
      } catch { socket.close() }
    }
    socket.onerror = () => socket.close()
    socket.onclose = () => {
      clearTimeout(watchdog)
      if (this.socket !== socket) return
      this.socket = undefined
      if (!this.listeners.size) return
      // Allow a brief reconnect without restarting the grace period on each retry.
      this.disconnectNotice ??= setTimeout(() => {
        if (this.connectionError) return
        this.connectionError = "Connection interrupted. Work may still be running."
        this.notifyRuntimeListeners()
      }, 3_000)
      this.reconnect = setTimeout(() => { this.reconnect = undefined; this.connectRuntime() }, this.socketDelay)
      this.socketDelay = Math.min(30_000, this.socketDelay * 2)
    }
  }
  // Answered ids stay remembered rather than being dropped when the hub's next update omits them. Renders read this map
  // alongside a runtime view that can lag by a transition, and forgetting an id first showed the answered card again.
  // Approval ids are unique per request, so a remembered id never hides a later one.
  private approvalResponses = new Map<string, "sending" | "sent">()
  approvalResponse(id: string) { return this.approvalResponses.get(id) }
  async answerApproval(input: ApprovalAnswer) {
    if (this.approvalResponses.has(input.id)) return
    this.approvalResponses.set(input.id, "sending")
    this.notifyRuntimeListeners()
    try {
      await this.api("/answer", input)
      this.approvalResponses.set(input.id, "sent")
      if (this.approvalResponses.size > 500) this.approvalResponses.delete(this.approvalResponses.keys().next().value!)
    } catch (error) {
      this.approvalResponses.delete(input.id)
      throw error
    } finally { this.notifyRuntimeListeners() }
  }
  subscribe = (listener: (runs: RunView[]) => void) => {
    this.listeners.add(listener)
    this.notifyNext = true
    if (this.socket) listener(this.runtime.runs)
    else this.connectRuntime()
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size) return
      this.cancelDisconnectNotice()
      clearTimeout(this.reconnect)
      this.reconnect = undefined
      this.socket?.close()
      this.socket = undefined
    }
  }
  queueFollowUp: NonNullable<WorkspaceRunner["queueFollowUp"]> = async (id, runId, prompt, settings, attachments) => {
    await this.api("/runs/queue", { id, runId, prompt, settings, attachments })
    await this.refreshRuntime()
  }
  async changeQueuedFollowUp(input: QueuedRunAction) {
    const update = await this.api<RuntimeView>("/runs/queue/action", input)
    if (input.action === "discard" || input.action === "steer") {
      this.queueRemovalRevision++
      this.applyRuntime({ runs: input.action === "steer" ? update.runs.filter(run => run.id === input.runId) : [],
        queued: this.runtime.queued?.filter(item => item.id !== input.id) })
      this.notifyRuntimeListeners()
      void this.refreshRuntime()
      return
    }
    await this.refreshRuntime()
  }
  steer: NonNullable<WorkspaceRunner["steer"]> = async input => { await this.api("/steer", input); await this.refreshRuntime() }
  async stop(threadId: string) { await this.api("/stop", { threadId }); await this.refreshRuntime() }
  skills: NonNullable<WorkspaceRunner["skills"]> = async (threadId, modelId, computerId, projectFolder, projectId, native) => {
    await this.queue
    return this.api("/skills", { threadId, modelId, computerId, projectFolder, projectId, native })
  }
  apps: NonNullable<WorkspaceRunner["apps"]> = projectId => this.api(`/apps/mentions?projectId=${encodeURIComponent(projectId)}`)
  scratchpads: NonNullable<WorkspaceRunner["scratchpads"]> = projectId => this.api(`/scratchpads?projectId=${encodeURIComponent(projectId)}`)
  scratchpadMentions: NonNullable<WorkspaceRunner["scratchpadMentions"]> = projectId => this.api(`/scratchpads/mentions?projectId=${encodeURIComponent(projectId)}`)
  saveScratchpad: NonNullable<WorkspaceRunner["saveScratchpad"]> = input => this.api("/scratchpads", input)
  deleteScratchpad: NonNullable<WorkspaceRunner["deleteScratchpad"]> = async (projectId, id) => {
    await this.api("/scratchpads/delete", { projectId, id })
  }
  /** The desktop's Visual replies preference, sent with each new turn. */
  visualReplies?: VisualReplies
  run: WorkspaceRunner["run"] = async (request, options) => {
    await this.queue
    const previous = this.runtime.runs.filter(run => run.threadId === request.sessionId && (!request.participantId || run.participantId === request.participantId)).at(-1)
    const modelId = request.modelId ?? this.models.find(model => !previous || model.id.startsWith(`${previous.accountId}/`))?.id
    if (!modelId || !request.turnId) throw new Error("Connect a coding agent in Settings → Agent, or select an authenticated account and model")
    const model = this.models.find(model => model.id === modelId)
    const { reasoningEffort, serviceTier } = modelTurnSettings(model, request)
    const permission = request.mode === "build" && !request.operation ? turnPermission(model, request.permission) : undefined
    const input = { worktree: request.worktree || undefined, id: request.turnId, mentionedChatIds: request.mentionedChatIds, replacesTurnId: request.replacesTurnId, resumeOf: request.resumeOf, computerId: request.computerId, projectFolder: request.projectFolder, threadId: request.sessionId, participantId: request.participantId, directory: request.directory, prompt: request.prompt, mode: request.mode, modelId, reasoningEffort, serviceTier, freshSession: request.freshSession, operation: request.operation, agentMode: request.agentMode, permission, attachments: request.attachments, visualReplies: this.visualReplies }
    await this.api("/runs", input)
    void this.refreshRuntime()
    return new Promise<void>((resolve, reject) => {
      let lastSequence: number | undefined
      let settled = false
      let unsubscribe: (() => void) | undefined
      const stop = () => { void this.stop(request.sessionId).catch(error => { this.connectionError = String(error) }) }
      const receive = (runs: RunView[]) => {
        if (settled) return
        const run = runs.find(r => r.id === input.id)
        if (!run) return
        if (run.sequence !== lastSequence) {
          lastSequence = run.sequence
          if (run.turn) options.onUpdate({ type: "turn", turn: run.turn })
        }
        if (!activeRun(run.state) || run.state === "uncertain") {
          if (delegatedResponseInProgress(run, runs, this.delegations.views())) return
          settled = true
          unsubscribe?.(); options.signal.removeEventListener("abort", stop)
          if (run.turn?.error) reject(new Error(run.turn.error)); else resolve()
        }
      }
      unsubscribe = this.subscribe(receive)
      if (settled) { unsubscribe(); return }
      options.signal.addEventListener("abort", stop, { once: true })
      if (options.signal.aborted) stop()
      receive(this.runtime.runs)
    })
  }

  private revision = 0
  private previous = Promise.resolve("")
  private workspaceChanged?: (revision: number) => void

  /** Wait for our own receipts before deciding whether a workspace notification came from another client. */
  watchWorkspace(current: () => DesktopState, replace: (next: DesktopState) => void, report: (error: string) => void, openChat: HubClient["openChat"]) {
    const refresh = async (revision: number) => {
      await this.queue
      if (revision <= this.revision || this.workspaceChanged !== changed) return
      const snapshot = await this.request("/snapshot?history=0")
      await this.queue
      if (snapshot.revision <= this.revision || this.workspaceChanged !== changed) return
      // Never advance the revision under an unsaved edit, a queued write or a lost receipt.
      const local = current()
      const next = this.workspaceState(snapshot, local, true)
      const digest = await workspaceDigest(this.projectData(local, true))
      // Both windows can independently adopt the same title from a running agent.
      const clean = digest === await this.previous || digest === await workspaceDigest(withoutTurns(this.projectData(next, true)))
      if (this.workspaceChanged !== changed || snapshot.revision <= this.revision) return
      if (this.pendingWorkspaceSaves || this.uncertainSave || current() !== local || !clean) {
        report("The workspace changed in another window while you were editing. Reload before saving.")
        return
      }
      this.revision = snapshot.revision
      replace(this.restore(snapshot, next))
    }
    const changed = (revision: number) => { void refresh(revision).catch(error => report(String(error))) }
    this.workspaceChanged = changed
    if (isTauri()) this.openChat = openChat
    return () => { this.workspaceChanged = undefined; this.openChat = undefined }
  }

  private acknowledgedTurns = new Map<string, Turn[]>()
  private pendingWorkspaceSaves = 0
  private historyEpoch = 0
  private historyAdds: { epoch: number; project: SavedProject }[] = []

  refreshHistory(state: DesktopState, accountIds: string[], directory?: string) {
    return this.syncHistory(state, "/imports/sync", { accountIds, directory })
  }

  /** Imports the chosen native chats, each with the project it is filed under. */
  importChats(state: DesktopState, selections: { accountId: string; nativeId: string; projectId?: string }[]) {
    return this.syncHistory(state, "/imports/link", { selections })
  }

  private syncHistory(state: DesktopState, path: string, body: Record<string, unknown>) {
    const known = this.projectData(state)
    const knownThreads = new Set(known.flatMap(project => project.sessions.map(thread => thread.id)))
    const importStates = new Map(state.projects.flatMap(project => project.sessions.flatMap(thread => thread.importInfo ? [[thread.id, `${thread.importInfo.added}${thread.importInfo.shown}`] as const] : [])))
    const saved = this.save(state)
    const refresh = saved.then(async () => {
      const snapshot = await this.api<HubSnapshot & { warnings: string[] }>(path, { ...body, expectedRevision: this.revision })
      validateProjects(snapshot.projects)
      const changed = snapshot.projects.flatMap(project => {
        const sessions = project.sessions.filter(thread => thread.importInfo && (!knownThreads.has(thread.id) || importStates.get(thread.id) !== `${thread.importInfo.added}${thread.importInfo.shown}`))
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
    this.queue = saved.then(() => refresh, () => {}).then(() => {}, () => {})
    return refresh
  }

  private queue: Promise<void> = Promise.resolve()
  private identities = new Map<string, Omit<SavedProject, "sessions"> & { sources?: Record<string, ImportInfo> }>()
  private threadProjects = new Map<string, string>()
  private rememberProject(project: SavedProject) {
    const sources: Record<string, ImportInfo> = {}
    for (const thread of project.sessions) {
      this.threadProjects.set(thread.id, project.id)
      if (thread.importInfo) sources[thread.id] = thread.importInfo
    }
    const { sessions: _sessions, ...info } = project
    this.identities.set(project.id, { ...info, sources })
  }
  private token: string
  private browserWorkspace?: WorkspaceAccess
  constructor(token: string, private readonly port = 1421, private readonly onRejected?: () => void) {
    this.token = token
    if (onRejected) this.browserWorkspace = deviceWorkspace(this, { threadId: "" }, "local", "web")
  }
  private async fetch(path: string, options: RequestInit) {
    const response = await fetch(`http://127.0.0.1:${this.port}${path}`, { ...options, redirect: "error" })
    if (response.status === 401) this.onRejected?.()
    return response
  }
  private async request(path: string, body?: unknown): Promise<HubSnapshot> {
    const response = await this.fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    })
    if (response.status === 404) throw new HubHttpError("This hub does not support the requested action. Restart the hub to load the latest version.")
    if (response.status === 401) throw new HubHttpError("Hub access was rejected. Reconnect with the current access token.")
    const result = await response.json()
    if (response.status === 409 && result.code === "chat_deletion_busy") throw new ChatDeletionBusy(result.error)
    if (response.status === 409 && result.code === "duplicate_project_folders") throw new DuplicateProjectFolders(result.error)
    if (!response.ok) throw new HubHttpError(result.error ?? `Hub returned ${response.status}`)
    validateProjects(result.projects)
    if (typeof result.hubId !== "string" || !/^[a-zA-Z0-9_-]{1,120}$/.test(result.hubId)) throw new Error("Invalid hub identity")
    if (!Number.isSafeInteger(result.revision) || result.revision < 0) throw new Error("Invalid hub revision")
    return result
  }
  async readToolOutput(threadId: string, turnId: string, position: number) {
    const query = new URLSearchParams({ turnId, position: String(position) })
    const { output } = await this.api<{ output: unknown }>(`/threads/${encodeURIComponent(threadId)}/tool-output?${query}`)
    if (typeof output !== "string") throw new Error("The hub returned an invalid tool output.")
    return output
  }
  /** Reads managed turns in snapshot order, starting with the newest page. */
  async readThreadPage(threadId: string, before?: string, signal?: AbortSignal, limit = 50) {
    const query = new URLSearchParams({ limit: String(limit), previews: "1" })
    if (before !== undefined) query.set("before", before)
    const page = await this.api<{ turns: Turn[]; before: string | null }>(`/threads/${encodeURIComponent(threadId)}/turns?${query}`, undefined, signal)
    if (!Array.isArray(page.turns) || !(page.before === null || typeof page.before === "string") ||
      (page.before !== null && (!page.turns.length || page.before !== page.turns[0].id || page.before === before))) {
      throw new Error("The hub returned an invalid transcript page.")
    }
    return page
  }

  private savedChats = new Set<string>()
  /** Workspace access objects are cached per chat and hold terminal polls, so release them only when a previously saved chat is deleted. */
  private dropDeletedChatWorkspaces(projects: { sessions: { id: string }[] }[]) {
    const chats = new Set(projects.flatMap(project => project.sessions.map(chat => chat.id)))
    for (const key of this.deviceWorkspaces.keys()) {
      if (key.startsWith("local-checkout:")) continue
      const threadId = key.startsWith("delegation:") ? key.split(":")[1] : key.split(":")[0]
      if (this.savedChats.has(threadId) && !chats.has(threadId)) this.deviceWorkspaces.delete(key)
    }
    this.savedChats = chats
  }
  forgetThreadHistory(threadId: string) { this.acknowledgedTurns.delete(threadId) }
  /** A snapshot already omits settled turns, so an unloaded chat keeps only light run metadata. Active, awaited, and unanswered runs keep theirs. */
  releaseRunTurns(threadIds: Iterable<string>) {
    const chats = new Set(threadIds)
    const waiting = new Set(this.delegations.views().filter(task => delegationWait(task)).flatMap(task => [task.id, task.parentRunId]))
    const released = (run: RunView) => run.turn !== undefined && chats.has(run.threadId) && !activeRun(run.state) && !waiting.has(run.id) &&
      !this.runtime.approvals.some(approval => approval.runId === run.id)
    if (!this.runtime.runs.some(released)) return
    this.runtime = { ...this.runtime, runs: this.runtime.runs.map(run => {
      if (!released(run)) return run
      const { turn: _turn, ...light } = run
      return light
    }) }
    return this.runtime.runs
  }
  canUnloadThreadHistory(threadId: string, turns: Turn[]) {
    return this.pendingWorkspaceSaves === 0 && this.acknowledgedTurns.get(threadId) === turns
  }
  private acknowledgeTurns(state: DesktopState) {
    this.acknowledgedTurns.clear()
    for (const project of state.projects) for (const thread of project.sessions) {
      if (!this.expiredChats.has(thread.id) && thread.history !== "none" && thread.history !== "partial") {
        this.acknowledgedTurns.set(thread.id, thread.turns)
      }
    }
  }
  private projectData(state: DesktopState): SavedProject[]
  private projectData(state: DesktopState, delta: true): WorkspaceProject[]
  private projectData(state: DesktopState, delta = false): WorkspaceProject[] {
    const runIds = new Set(this.runtime.runs.map(run => run.id))
    const localTurn = (turn: Turn) => !turn.pendingAdmission && !runIds.has(turn.id)
    const changes = (chat: Session) => {
      const saved = this.acknowledgedTurns.get(chat.id)
      if (delta && (chat.history === "none" || chat.history === "partial" || saved === chat.turns)) return
      const turns = chat.importInfo ? [] : chat.turns.filter(localTurn)
      // A streamed run arrives in every window and is already persisted by the hub.
      if (delta && this.savedChats.has(chat.id)) {
        const previous = saved?.filter(localTurn) ?? []
        if (turns.length === previous.length && turns.every((turn, index) => previous[index] === turn)) return
      }
      return { turns }
    }
    return state.projects.map(p => {
      const hostId = p.hostId ?? "local"
      const identity = p.id ? this.identities.get(p.id) : [...this.identities.values()].find(project => sameProjectFolder(project, { hostId, directory: p.directory }))
      const id = p.id ?? identity?.id ?? crypto.randomUUID()
      const workspaceId = p.workspaceId ?? identity?.workspaceId ?? crypto.randomUUID()
      return { id, workspaceId, hostId, directory: p.directory, registration: p.registration, name: p.name, folders: p.folders, agentDefaults: p.agentDefaults, prWritingModelId: p.prWritingModelId, runScripts: p.runScripts, defaultMode: p.defaultMode, defaultWorktree: p.defaultWorktree, delegation: p.delegation, sessions: p.sessions.map(t => ({
        id: t.id, title: t.title, titleRenamed: t.titleRenamed, parentThreadId: t.parentThreadId, participantId: t.participantId, mode: t.mode, modelId: t.modelId, agentMode: t.agentMode, permission: t.permission, reasoningEffort: t.reasoningEffort, fast: t.fast, ...changes(t), files: t.files, updatedAt: t.updatedAt,
      })) }
    })
  }
  /** `startedAt` is the main window's start time; a chat window shares it so the hub sees one desktop session. */
  async connect(local: DesktopState, startedAt = desktopStartedAt): Promise<DesktopState> {
    let snapshot = this.browserWorkspace ? await this.request("/snapshot?history=0") : await this.request("/desktop/session", { startedAt, history: false })
    this.revision = snapshot.revision
    this.uncertainSave = undefined
    for (const p of snapshot.projects) this.rememberProject(p)
    // Existing hub threads win. Local-only threads are imported once by identity.
    const importKey = `helios.imported.${snapshot.hubId}`
    const imported = this.browserWorkspace || localStorage.getItem(importKey) ? [] : this.projectData(local)
    const existingIds = new Set(snapshot.projects.flatMap(p => p.sessions.map(s => s.id)))
    // Existing threads belong to the hub; only local-only threads carry turns during import.
    const projects: WorkspaceProject[] = withoutTurns(snapshot.projects)
    let hasImports = false
    for (const p of imported) {
      const target = projects.find(candidate => candidate.id === p.id) ??
        (!local.projects.some(view => view.id === p.id) ? projects.find(candidate => sameProjectFolder(candidate, p)) : undefined)
      const sessions = p.sessions.filter(s => !existingIds.has(s.id))
      if (target) {
        if (sessions.length) { target.sessions.push(...sessions); hasImports = true }
      } else { projects.push({ ...p, sessions }); hasImports = true }
    }
    if (hasImports) {
      if (!localStorage.getItem("helios.workspace.pre-hub")) {
        localStorage.setItem("helios.workspace.pre-hub", JSON.stringify(desktopForStorage(local)))
      }
      await this.request("/workspace", { id: crypto.randomUUID(), expectedRevision: this.revision, projects })
      snapshot = await this.request("/snapshot?history=0")
      this.revision = snapshot.revision
    }
    const [{ commandSets, ...runtime }] = await Promise.all([this.api<RuntimeSnapshot>("/runtime?commandSets=1"), this.refreshHosts()])
    for (const run of runtime.runs) for (const source of [run, run.turn]) {
      if (source?.commandSet === undefined) continue
      const commands = commandSets?.[source.commandSet]
      if (!commands) throw new Error("Missing runtime command list")
      source.commands = commands
      delete source.commandSet
    }
    this.runtime = runtime
    this.runtimeCursor = Math.max(0, ...this.runtime.runs.map(run => run.sequence))
    localStorage.setItem(importKey, "complete")
    return this.restore(snapshot, this.workspaceState(snapshot, local))
  }
  private workspaceState(snapshot: HubSnapshot, local: DesktopState, refresh = false): DesktopState {
    const keys = new Map<string, string>()
    const projects = snapshot.projects.map(p => {
      const view = local.projects.find(v => v.id === p.id) ?? local.projects.find(v => !v.id &&
        sameProjectFolder({ hostId: v.hostId ?? "local", directory: v.directory }, p) && !keys.has(projectKey(v)))
      if (view) keys.set(projectKey(view), p.id)
      const priorChats = new Map(view?.sessions.map(chat => [chat.id, chat]))
      const ids = new Set(p.sessions.map(chat => chat.id))
      return { ...p, tabs: view?.tabs.filter(id => ids.has(id)) ?? [], active: view?.active && ids.has(view.active) ? view.active : undefined,
        sessions: p.sessions.map(t => {
          const prior = priorChats.get(t.id)
          const keep = refresh && prior && (prior.turns.at(-1)?.pendingAdmission || prior.turns.at(-1)?.id === t.summary?.lastTurn?.id)
          return { ...prior, ...t, turns: keep ? prior.turns : t.turns,
            history: keep ? prior.history : "none" as const,
            historyBefore: keep ? prior.historyBefore : undefined, historyPageToken: keep ? prior.historyPageToken : undefined,
            historyError: undefined, titleRenamed: t.titleRenamed, parentThreadId: t.parentThreadId,
            participantId: t.participantId, agentMode: t.agentMode, modelId: t.modelId, importInfo: t.importInfo,
            permission: t.permission, reasoningEffort: t.reasoningEffort, fast: t.fast, draft: prior?.draft ?? "" }
        }) }
    })
    const selected = local.projectId && keys.get(local.projectId)
    return { ...local, projects,
      projectId: projects.find(project => project.id === selected && projectVisible(project))?.id ?? projects.find(projectVisible)?.id,
      draftProjectId: local.draftProjectId ? keys.get(local.draftProjectId) : undefined,
      newDrafts: local.newDrafts && Object.fromEntries(Object.entries(local.newDrafts).map(([id, draft]) => [keys.get(id) ?? id, draft])),
    }
  }
  private restore(snapshot: HubSnapshot, restored: DesktopState) {
    this.dropDeletedChatWorkspaces(snapshot.projects)
    for (const project of snapshot.projects) this.rememberProject(project)
    this.acknowledgeTurns(restored)
    // Opening or refreshing a second window must not echo the snapshot back as another edit.
    this.previous = workspaceDigest(this.projectData(restored, true))
    return restored
  }
  // Snapshots queued while an expiry was in flight can still contain the deleted chat.
  private expiredChats = new Set<string>()
  private uncertainSave?: { id: string; expiring?: string }
  async expireChat(state: DesktopState, id: string) {
    try { await this.save(state, id); return true }
    catch (error) { if (error instanceof ChatDeletionBusy) return false; throw error }
  }
  save(state: DesktopState, expiring?: string) {
    this.pendingWorkspaceSaves++
    const captured = this.historyEpoch
    const save = this.queue.then(async () => {
      if (this.uncertainSave) {
        const pending = this.uncertainSave
        const check = await this.api<{ revision: number | null }>(`/workspace/receipt?id=${encodeURIComponent(pending.id)}`, undefined, AbortSignal.timeout(15_000))
        this.uncertainSave = undefined
        if (typeof check.revision === "number") {
          this.revision = check.revision
          if (pending.expiring) this.expiredChats.add(pending.expiring)
        }
      }
      for (const project of state.projects) for (const thread of project.sessions) {
        if (thread.history === "none" || thread.history === "partial") this.forgetThreadHistory(thread.id)
      }
      const projects = this.projectData(state, true)
      for (const { project, epoch } of this.historyAdds) {
        if (epoch <= captured) continue
        const target = projects.find(item => item.id === project.id)
        if (!target) { projects.push(project); continue }
        target.sessions.push(...project.sessions.filter(thread => !target.sessions.some(item => item.id === thread.id)))
      }
      if (expiring || this.expiredChats.size) {
        const removed = (id: string) => id === expiring || this.expiredChats.has(id)
        for (const project of projects) project.sessions = project.sessions.filter(chat => !removed(chat.id))
          .map(chat => chat.parentThreadId && removed(chat.parentThreadId) ? { ...chat, parentThreadId: undefined } : chat)
      }
      const digest = await workspaceDigest(projects)
      if (digest === await this.previous) {
        if (expiring) this.expiredChats.add(expiring)
        this.acknowledgeTurns(state)
        return
      }
      const commandId = crypto.randomUUID()
      let snapshot: HubSnapshot
      try {
        snapshot = await this.request("/workspace", { id: commandId, expectedRevision: this.revision, projects })
      } catch (error) {
        if (!(error instanceof HubHttpError || error instanceof ChatDeletionBusy || error instanceof DuplicateProjectFolders)) {
          this.previous = Promise.resolve("")
          this.acknowledgedTurns.clear()
          this.uncertainSave = { id: commandId, expiring }
        }
        throw error
      }
      this.revision = snapshot.revision
      for (const project of snapshot.projects) this.rememberProject(project)
      if (expiring) this.expiredChats.add(expiring)
      // Subsequent saves omit acknowledged turns, so compare against the same representation.
      this.previous = projects.some(project => project.sessions.some(thread => thread.turns))
        ? workspaceDigest(withoutTurns(projects))
        : Promise.resolve(digest)
      this.dropDeletedChatWorkspaces(snapshot.projects)
      this.acknowledgeTurns(state)
      this.historyAdds = this.historyAdds.filter(addition => addition.epoch > captured)
    })
    // Never leave the queue permanently rejected after a transient failure; callers still receive `finished`.
    const finished = save.finally(() => { this.pendingWorkspaceSaves-- })
    this.queue = finished.catch(() => {})
    return finished
  }
}
