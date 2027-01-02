import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { setupProject } from './projectSetup.ts'
import { cloneRepository } from "./projectClone.ts"
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs"
import { pipeline } from "node:stream/promises"
import { DeviceWorkbench } from "./deviceWorkbench.ts"
import { DeviceService } from "./deviceService.ts"
import { WorktreePreparationRejected } from "./gitWorktree.ts"
import { DeviceRuns } from "./deviceRuns.ts"
import { LocalWeb } from "./localWeb.ts"
import { Push } from "./push.ts"
import { acceptWebSocket } from "./webSocket.ts"
import { Devices } from "./devices.ts"
import { collectDeviceResources } from "./deviceResources.ts"
import { DEVICE_PROTOCOL } from "../src/shared/devices.ts"
import type { EnvironmentValue } from "../src/shared/hosts.ts"
import { activeRun, CATALOG_VERSION } from "../src/shared/runtime.ts"
import { createServer } from "node:http"
import { realpath, stat } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { acquireHubLock, connectionPath, hubToken, releaseHubLock, writePrivateJson } from "./hubConnection.ts"
import { createHash, timingSafeEqual } from "node:crypto"
import { Store, Conflict, ChatDeletionBusy, DuplicateProjectFolders } from "./store.ts"
import { LegacyWorkspaceBlocked } from "./legacyWorkspaceUpgrade.ts"
import { RemoteImports } from "./remoteImports.ts"
import { ProviderHistory } from "./providerHistory.ts"
import { Imports } from "./imports.ts"
import { HostTerminals } from "./hostTerminals.ts"
import { PreviewDiscovery } from "./previewDiscovery.ts"
import { PreviewPorts } from "./previewPorts.ts"
import { PreviewShares } from "./previewShares.ts"
import { DeviceGithub } from "./deviceGithub.ts"
import { Hosts } from "./hosts.ts"
import { nativeModesByAccount } from "./modelCommandContext.ts"
import { Delegations } from "./delegations.ts"
import { WorktreeCleanup } from "./worktreeCleanup.ts"
import { ProjectEnvironment } from "./projectEnvironment.ts"
import { WorktreeSetup } from "./worktreeSetup.ts"
import { defaults, launch } from "./setupTerminal.ts"
import { ChatWorktrees } from "./chatWorktrees.ts"
import { ChatMoves } from "./chatMoves.ts"
import { moveRunning } from "../src/shared/chatMove.ts"
import { KeepAwake } from "./keepAwake.ts"
import { hubAgent } from "./hubAgent.ts"
import { linkedCommand } from "./hubCommand.ts"
import { rotateLog } from "./hubLog.ts"
import { loginShellPath, refreshedLoginPath } from "./loginPath.ts"
import { requestGitHub as runGitHub } from "./github.ts"
import type { GitHubPulse, GitHubRequest } from "../src/shared/github.ts"
import { PrWatches } from "./prWatch.ts"
import { modelRunsOn } from "../src/shared/devices.ts"
import { adoptLoginPath } from "./detection.ts"
import { Runtime } from "./runtime.ts"
import type { StoredRun } from "./orchestrationStore.ts"
import { ProjectAccess } from "./projectAccess.ts"
import { ProjectCommandRunner, projectCommandId } from "./projectCommandRunner.ts"
import { ProjectOperations } from "./projectOperations.ts"
import { projectWritesAllowed } from "./workspaceApproval.ts"
import { AppConnections } from "./appConnections.ts"
import { AppActions } from "./appActions.ts"
import { DelegationApprovals } from "./delegationApproval.ts"
import { PluginSkills } from "./pluginSkills.ts"
import { delegationGuidance } from "./delegationPolicy.ts"
import { ScratchpadsStore } from "./scratchpads.ts"
import { ReplyMediaFiles } from "./replyMedia.ts"
import { attachTool, discardDelegationTool } from "./coordinationTools.ts"
import { compactCommands, wireRuntime } from "./runtimeWire.ts"
import { scratchpadAgentDocument } from "../src/shared/scratchpads.ts"

const webFlag = process.argv.indexOf("--web")
const directoryFlag = process.argv.indexOf("--data-dir")
if (directoryFlag >= 0 && !process.argv[directoryFlag + 1]) throw new Error("--data-dir requires a path")
const directory = resolve(directoryFlag >= 0 ? process.argv[directoryFlag + 1] : join(homedir(), ".helios", webFlag >= 0 ? "hub-web" : "hub"))
const startedAt = Date.now()
const release = process.env.HELIOS_HUB_RELEASE ?? ""
const launchd = process.env.HELIOS_HUB_SUPERVISOR === "launchd"
const desktopManaged = !launchd && process.env.HELIOS_DESKTOP_MANAGED === "1"
const autoStart = process.env.HELIOS_DEVICE_SYSTEMD === "1"
if (autoStart) {
  const connection = JSON.parse(readFileSync(process.env.HELIOS_DEVICE_CONNECTION!, "utf8"))
  process.env.HELIOS_HUB_TOKEN = connection.token
  process.env.HELIOS_HUB_PORT = String(connection.port)
}
const token = process.env.HELIOS_HUB_TOKEN ?? (launchd ? hubToken(directory) : undefined)
if (!token || token.length < 32) throw new Error("Set HELIOS_HUB_TOKEN to a random value of at least 32 characters")
if (webFlag >= 0 && (!process.argv[webFlag + 1] || process.env.HELIOS_DEVICE === "1" || launchd || desktopManaged)) {
  throw new Error("Use --web <built UI directory> with a standalone hub.")
}
let localWeb = webFlag >= 0 ? new LocalWeb(process.argv[webFlag + 1]) : undefined
// Browser terminals and helper processes must never inherit the launcher credential.
delete process.env.HELIOS_HUB_TOKEN
const port = Number(process.env.HELIOS_HUB_PORT ?? 1421)
if (!Number.isInteger(port) || port < (localWeb || process.env.HELIOS_DEVICE === "1" ? 0 : 1) || port > 65535) throw new Error("Invalid hub port")
const hash = (value: string) => createHash("sha256").update(value).digest()
const origins = new Set(["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost", "http://127.0.0.1:1420", "http://localhost:1420"])
const startupErrorPath = join(directory, "startup-error.json")
function startupBlocked(code: "port_in_use" | "upgrade_blocked", message: string): never {
  writePrivateJson(startupErrorPath, { code, message, pid: process.pid, at: Date.now() })
  process.exit(0) // launchd only restarts unsuccessful exits.
}

mkdirSync(directory, { recursive: true, mode: 0o700 })
// Devices have their own service manager, and their database already refuses a second runtime.
try { if (process.env.HELIOS_DEVICE !== "1") acquireHubLock(directory, startedAt) }
catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
process.on("exit", () => releaseHubLock(directory))
const store = (() => {
  try { return new Store(directory) }
  catch (error) {
    if (launchd && error instanceof LegacyWorkspaceBlocked) startupBlocked("upgrade_blocked", error.message)
    if (desktopManaged && error instanceof LegacyWorkspaceBlocked) {
      process.stdout.write(`HELIOS_HUB_UPGRADE_BLOCKED ${error.message.replace(/[\r\n]/g, " ")}\n`)
    }
    throw error
  }
})()
// A packaged desktop child has no LaunchAgent installer to supply the terminal command.
if (desktopManaged) {
  try {
    const agent = hubAgent()
    agent.installRuntime({ source: join(import.meta.dirname, ".."), node: process.execPath })
    agent.prune()
  } catch (error) { console.warn("Could not install the Helios command.", error) }
}
if (launchd || desktopManaged) await adoptLoginPath()
// Pick up folders added to the shell since the last start.
if (launchd) void refreshedLoginPath().then(paths => { if (paths) return adoptLoginPath() })
const hosts = new Hosts(store)
const github = new DeviceGithub(hosts)
const previews = new PreviewShares(hosts, store)
const devices = new Devices(store, hosts)
hosts.connected = id => devices.discover(id)
const runtime = new Runtime(store, directory, hosts, devices)
// App accounts belong to the coordinating hub; devices reach them through the hub.
const apps = process.env.HELIOS_DEVICE === "1" ? undefined : new AppConnections(store)
const appConnections = () => { if (!apps) throw new Error("App connections are managed on the Helios hub"); return apps }
const skills = process.env.HELIOS_DEVICE === "1" ? undefined : new PluginSkills(store, directory)
const pluginSkills = () => { if (!skills) throw new Error("Plugins are managed on the Helios hub"); return skills }
const scratchpads = process.env.HELIOS_DEVICE === "1" ? undefined : new ScratchpadsStore(store)
const scratchpadStore = () => { if (!scratchpads) throw new Error("Scratchpads are managed on the Helios hub"); return scratchpads }
const runProject = (run: StoredRun) => String(store.db.prepare("SELECT project_id FROM threads WHERE id=?").get(run.threadId)?.project_id ?? "")
const projectId = (value: unknown) => {
  const id = store.registeredProjectId(value)
  if (!id) throw new Error("Choose a registered project.")
  return id
}
runtime.delegationContext = run => runtime.context.delegatedParent(run.threadId) ? "" : delegationGuidance(store.delegationPolicy(runProject(run)))
if (skills) {
  runtime.projectSkills = id => skills.skills(id).map(({ name, description }) => ({ name, description }))
  runtime.pluginContext = run => {
    const project = runProject(run), prompt = (run.resumeInput ?? run.request).prompt
    return [skills.context(project, prompt, !run.nativeThreadId), apps?.mentionContext(project, prompt)].filter(Boolean).join("\n")
  }
}
if (scratchpads) {
  runtime.scratchpadContext = (project, prompt, imagesAllowed) => scratchpads.mentionContext(project, prompt, imagesAllowed)
  runtime.context.readScratchpad = (project, id) => {
    const pad = scratchpads.get(project, id)
    return pad ? { id: pad.id, title: pad.title, revision: pad.revision, updatedAt: pad.updatedAt, document: scratchpadAgentDocument(pad) } : undefined
  }
}
const chatWorktrees = new ChatWorktrees(store, runtime, directory)
const deviceTerminals = runtime.agentSetup.terminals = new HostTerminals(store)
const environment = runtime.environment = deviceTerminals.environment = new ProjectEnvironment(store, directory)
const setup = new WorktreeSetup(store, runtime, deviceTerminals)
const discovery = new PreviewDiscovery(runtime, deviceTerminals, desktopManaged || launchd ? "a" : process.send && !localWeb ? "d" : undefined)
const previewDiscovery = process.env.HELIOS_DEVICE === "1" ? discovery : undefined
const previewPorts = new PreviewPorts(store, hosts, devices, previewDiscovery ? undefined : { discovery, shares: previews,
  // With no desktop open, only a running agent could reach a newly started server. An uncertain run may wait days for the user.
  wanted: () => push.watching || runtime.recordedRuns().some(run => run.state === "starting" || run.state === "running") })
const deviceWorkbench = new DeviceWorkbench(store, runtime, devices, hosts)
const deviceService = new DeviceService(store, runtime, directory)
const replyMedia = new ReplyMediaFiles(store, runtime, devices)
const projectAccess = new ProjectAccess(store, hosts, devices)
const projectCommandRunner = new ProjectCommandRunner(store, runtime, directory)
const projectOperations = new ProjectOperations(store, runtime, projectAccess, projectCommandRunner, devices, hosts)
const appActions = apps && new AppActions(store, runtime, apps)
runtime.projectContext = run => projectAccess.describe(run)
const deviceRuns = new DeviceRuns(devices, runtime)
devices.resolveRunThread = id => runtime.recordedRun(id)?.threadId
async function stopHostRuns(hostId: string) {
  const active = () => store.runtimeTurns().filter(run => run.hostId === hostId && activeRun(run.state))
  const runs = active()
  if (runs.some(run => run.state === "uncertain")) throw new Error("Reconcile uncertain agent runs before updating.")
  for (const run of runs) await runtime.stop(run.threadId, run.id)
  for (let attempt = 0; active().length && attempt < 20; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 250))
  }
}

const cleanup = new WorktreeCleanup(store, runtime, directory, deviceTerminals)
const delegations = new Delegations(store, runtime, directory)
// Created after the other owners of chat work, so its idle check includes them.
const environmentOn = (hostId: string, input: { directory: string; name?: string; value?: string | null }) => hostId === "local" ? environment.change(input)
  : devices.call<EnvironmentValue[]>(hostId, "/project/environment", { ...input, hostId: "local" })
const chatMoves = new ChatMoves(store, runtime, hosts, devices, deviceService, chatWorktrees,
  async ({ computerId, directory }) => (await environmentOn(computerId, { directory })).map(({ name }) => name))
const delegationApprovals = new DelegationApprovals(runtime)
const prWatches = new PrWatches(store, runtime, target => requestGitHub({ ...target, read: { kind: "pulse", repo: target.repo, number: target.number } }) as Promise<GitHubPulse>)
const push = new Push({ token, hubId: store.hubId, runtime, delegations, device: process.env.HELIOS_DEVICE === "1" ? deviceService : undefined, flushed: () => deviceRuns.reconcile(),
  watched: () => {
    if (process.env.HELIOS_DEVICE === "1") return
    // Scans and health checks paused while no desktop was open.
    previewPorts.scanNow()
    void devices.pollHealth()
  } })
runtime.onChange = () => push.notify()
runtime.watched = () => push.watching
function workspaceChanged() {
  if (!localWeb) return
  push.workspaceRevision = store.revision()
  push.notify()
}
store.onSaved = () => { workspaceChanged(); runtime.touch() }
// GitHub reads and writes use a checkout this chat may already reach: a registered project folder, its worktree, or a recorded run directory.
async function requestGitHub({ projectId, threadId, hostId, directory: folder, read, write, refresh }: GitHubRequest): Promise<unknown> {
  if (process.env.HELIOS_DEVICE === "1") throw new Error("Open GitHub items from the coordinating desktop.")
  if (typeof threadId !== "string" || typeof hostId !== "string" || typeof folder !== "string" || !folder.startsWith("/") || folder.includes("\0")) throw new Error("Choose a checkout for this GitHub item.")
  const worker = [runtime.delegatedWorkspace(threadId), runtime.chatWorktree(threadId)].some(row => row?.computerId === hostId && row.directory === folder)
  const recorded = runtime.recordedRuns().some(run => run.threadId === threadId && (run.runtimeHostId ?? run.hostId ?? "local") === hostId && run.executionDirectory === folder)
  if (!worker && !recorded) {
    const chat = store.db.prepare("SELECT 1 FROM threads WHERE id=?").get(threadId)
    if (chat) store.threadFolder(threadId, hostId, folder)
    else store.projectFolder(store.registeredProjectId(projectId) ?? "", hostId, folder)
  }
  // A PR watch belongs to the coordinating hub. It is routed here so it reuses the checkout checks above.
  if (read?.kind === "watch") return prWatches.status({ projectId, threadId, hostId, directory: folder, repo: read.repo, number: read.number })
  if (write?.kind === "watch") { await prWatches.set({ projectId, threadId, hostId, directory: folder, repo: write.repo, number: write.number }, write.enabled === true); return {} }
  if (hostId === "local") return runGitHub(folder, { read, write, refresh })
  if (devices.connection(hostId).status !== "connected") throw new Error("This computer is unavailable. Reconnect it in Devices.")
  return devices.call(hostId, "/device/github", { directory: folder, read, write, refresh })
}
/** Where `helios` is linked, and whether the user's shell finds it. */
async function terminalCommand() {
  const path = linkedCommand(join(hubAgent().current, "helios"))
  return path && { path, onPath: (await loginShellPath()).includes(dirname(path)) }
}
const activeHubRuns = () => runtime.recordedRuns().filter(run => activeRun(run.state))
function stopBlockers(runs = activeHubRuns()) {
  const blockers: string[] = []
  const openTerminals = deviceTerminals.openTerminals()
  const terminals = openTerminals.length
  if (terminals) blockers.push(`Close ${terminals} open Helios terminal${terminals === 1 ? "" : "s"} on this device.`)
  // A restart would leave a chat move or a worktree's setup command with an unknown outcome.
  const preparing = runtime.chatMoves().some(move => moveRunning(move.state)) || setup.view().some(job => job.state === "checking" || job.state === "running")
  if (preparing) blockers.push("Wait for chat moves and worktree setup to finish.")
  const protectedWork = preparing || deviceService.busy() || projectCommandRunner.busy()
  if (deviceService.busy() || projectCommandRunner.busy()) blockers.push("Finish or reconcile pending workspace operations.")
  if (runtime.signingIn) blockers.push("Finish agent sign-in or installation.")
  if (runs.length) blockers.push("Finish or reconcile active agent runs.")
  return { blockers, openTerminals, canStopForUpdate: !protectedWork && !runtime.signingIn && !runs.some(run => run.state === "uncertain") }
}
const hostCatalog = () => {
  const catalog = hosts.catalog()
  return { ...catalog, pending: [...catalog.pending, ...projectOperations.uncertain()] }
}
async function coordinationTool(caller: StoredRun, input: { tool: string; args?: Record<string, unknown> }) {
  if (caller.state !== "running" || caller.stopRequested) throw new Error("The requesting turn is no longer active")
  // Only devices reach this: an agent's own call is handled by the computer running it, in /context/team.
  if (input.tool === attachTool.name) return replyMedia.receive(caller, input.args)
  if (input.tool === "helios_project_read") return projectAccess.read(caller, input.args)
  if (input.tool === "helios_project_exec") return projectOperations.start(caller, input.args)
  if (input.tool === "helios_apps_search" || input.tool === "helios_apps_execute") {
    if (!appActions) throw new Error("App connections are managed on the Helios hub")
    return input.tool === "helios_apps_search" ? appActions.search(caller, input.args) : appActions.start(caller, input.args)
  }
  if (input.tool === "helios_skill_read") return pluginSkills().read(runProject(caller), input.args ?? {})
  if (input.tool === "helios_delegate_task") {
    if (!projectWritesAllowed(caller) && (input.args?.mode !== "plan" || input.args.worktree)) throw new Error("This mode can only delegate a read-only task")
    const delegation = { ...input.args, threadId: caller.threadId } as Parameters<typeof delegations.tool>[0]
    return delegationApprovals.gate(caller, store.delegationPolicy(runProject(caller)), delegation) ?? delegations.tool(delegation, caller.id)
  }
  if (input.tool === discardDelegationTool.name) return delegations.discard(input.args?.taskId, caller.threadId)
  if (input.tool === "helios_delegation_status") {
    if (input.args?.waitForTaskId !== undefined) {
      if (typeof input.args.waitForTaskId !== "string") throw new Error("Choose a delegated task to wait for")
      // Device runs relay through the serial device sync, which a long hold would stall, so only hub-local runs wait here.
      return caller.runtimeHostId ? delegations.observe(input.args.waitForTaskId, caller.id) : delegations.wait(input.args.waitForTaskId, caller.id)
    }
    const project = store.db.prepare("SELECT p.id,p.agent_defaults FROM threads t JOIN projects p ON p.id=t.project_id WHERE t.id=?").get(caller.threadId)
    const projectId = String(project?.id ?? "")
    const defaults = JSON.parse(String(project?.agent_defaults ?? "{}")) as Record<string, string>
    const catalog = await runtime.catalog()
    const hosts = [...new Set(store.projectRoots(projectId).map(folder => folder.hostId))]
    return { delegations: delegations.list(caller.threadId, caller.id), policy: store.delegationPolicy(projectId) ?? { mode: "off" }, targets: hosts.map(id => {
      const models = catalog.models.filter(model => modelRunsOn(model.id, id))
      const online = projectAccess.available(id)
      const reason = online && id !== "local" ? devices.compatibilityIssue(id) : undefined
      return {
        id, name: projectAccess.name(id), available: online && !reason, reason, folders: store.projectFolders(projectId, id),
        defaultModelId: defaults[id], nativeModesByAccount: nativeModesByAccount(models), models: models
          .map(model => ({ id: model.id, name: model.name, reasoningEfforts: model.reasoningEfforts, defaultReasoningEffort: model.defaultReasoningEffort, account: model.provider, provider: model.providerKind ?? "codex", supportsReadOnlyPlan: model.capabilities?.readOnlyPlan === true })),
      }
    }) }
  }
  throw new Error("Unknown Helios context tool")
}
deviceRuns.handle = async (hostId, runId, path, input) => {
  const caller = runtime.recordedRun(runId)
  if (!caller || caller.runtimeHostId !== hostId || caller.state !== "running" || caller.stopRequested) throw new Error("Shared context access expired")
  return path === "read" ? runtime.readContext(caller, input) : coordinationTool(caller, input as Parameters<typeof coordinationTool>[1])
}
const remoteImports = new RemoteImports(store, hosts, devices)
const imports = new Imports(store, runtime, remoteImports)
const history = new ProviderHistory(store, runtime)
const readImport = (id: string) => {
  const source = store.db.prepare("SELECT host,provider FROM imports WHERE thread_id=?").get(id)
  return source && source.provider !== "codex" ? history.read(id) : source && source.host !== "local" ? remoteImports.read(id) : imports.read(id)
}
const resumeImport = (input: { threadId: unknown; expectedRevision: number; modelId?: string }) => {
  const source = store.db.prepare("SELECT provider FROM imports WHERE thread_id=?").get(String(input.threadId))
  return source && source.provider !== "codex" ? history.resume(input) : imports.resume(input)
}
store.runtimeTurns = threadId => runtime.recordedRuns(threadId)
await imports.reconcileManagedLinks()
runtime.context.readSource = id => readImport(id)
let deviceRequests = 0
let samplingResources = false
let updatingDevice = false
function requireLocalCheckout(folder: unknown) {
  if (typeof folder === "string" && folder.startsWith("/") && (
    store.registeredProjectId(undefined, folder) ||
    store.db.prepare(`SELECT 1 FROM projects p, json_each(p.folders) f
      WHERE COALESCE(p.registration,'added')='added' AND json_extract(f.value,'$.hostId')='local'
        AND json_extract(f.value,'$.directory')=? LIMIT 1`).get(folder) ||
    runtime.chatWorktrees().some(tree => tree.computerId === "local" && tree.directory === folder && tree.state === "ready") ||
    delegations.list().some(task => task.computerId === "local" && task.directory === folder)
  )) return
  throw new Error("Choose a registered folder or its worktree.")
}
function chatProject(chatId: unknown) {
  const row = typeof chatId === "string" && store.db.prepare(
    "SELECT t.project_id FROM threads t JOIN projects p ON p.id=t.project_id WHERE t.id=? AND COALESCE(p.registration,'added')='added'"
  ).get(chatId)
  if (!row) throw new Error("Open a saved chat in a registered project first.")
  return String(row.project_id)
}

const preferencesPath = join(directory, "desktop-preferences.json")
const server = createServer(async (request, response) => {
  response.setHeader("Cache-Control", "no-store")
  response.setHeader("X-Helios-Device", store.hubId)
  response.setHeader("X-Content-Type-Options", "nosniff")
  const origin = request.headers.origin
  const web = localWeb?.accepts(request) ? localWeb : undefined
  if (!web && (webFlag >= 0 || (origin && !origins.has(origin)))) { response.writeHead(403); response.end(); return }
  if (origin) { response.setHeader("Access-Control-Allow-Origin", origin); response.setHeader("Vary", "Origin") }
  if (request.method === "OPTIONS") {
    response.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type")
    response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
    response.writeHead(204); response.end(); return
  }
  const contextRequest = request.method === "POST" && ["/context/read", "/context/team"].includes(request.url ?? "")
  const authorization = request.headers.authorization ?? ""
  const admin = timingSafeEqual(hash(authorization), hash(`Bearer ${token}`))
  const session = authorization.startsWith("Bearer ") ? authorization.slice(7) : ""
  const path = request.url?.split("?", 1)[0] ?? ""
  if (web && request.method === "GET" && web.serve(path, response)) return
  const exchange = web && request.method === "POST" && origin && path === "/web/exchange"
  const browser = web && !admin && (request.method === "GET" || (request.method === "POST" && origin)) && web.session(session)
  if (browser && !web.allows(path)) {
    response.writeHead(403, { "Content-Type": "application/json" })
    response.end(JSON.stringify({ error: "This action is unavailable in Local Web." }))
    return
  }
  if (!admin && !exchange && !browser && !(contextRequest && (!web || !origin))) {
    response.writeHead(401); response.end(); return
  }
  const desktopPost = admin && process.env.HELIOS_DEVICE !== "1" && (path === "/web/launch" || path === "/desktop/preferences" || path === "/desktop/opened")
  const webPost = desktopPost || exchange || (browser && path.startsWith("/web/"))
  const devicePost = process.env.HELIOS_DEVICE === "1" && request.method === "POST" && request.url?.split("?", 1)[0] !== "/device/shutdown"
  if (devicePost) deviceRequests++
  // Keep long Git operations within the move deadline even on clients with a shorter header timeout.
  const progress = devicePost && /^\/device\/(workspace$|moves\/)/.test(request.url ?? "")
    ? setInterval(() => { if (!response.destroyed && !response.headersSent) response.writeProcessing() }, 120_000)
    : undefined
  try {
    if (updatingDevice && request.method === "POST") throw new Error("The device runtime is restarting for an update.")
    const url = new URL(request.url ?? "/", "http://localhost")
    let result: unknown
    if (request.method === "GET" && url.pathname === "/hub/health") {
      const runs = activeHubRuns()
      const uncertainRuns = runs.filter(run => run.state === "uncertain").length
      const { blockers, canStopForUpdate } = stopBlockers(runs)
      result = {
        web: localWeb ? true : undefined, pid: process.pid, startedAt, uptimeMs: Date.now() - startedAt, dataDir: directory, release,
        supervisor: launchd ? "launchd" : desktopManaged ? "desktop" : "manual",
        activeRuns: runs.length - uncertainRuns, uncertainRuns, blockers, canStopForUpdate, command: launchd || desktopManaged ? await terminalCommand() : undefined
      }
    }
    else if (request.method === "GET" && url.pathname === "/device/health") {
      const update = stopBlockers()
      let resources
      // Only background polls scan mounts. A stalled scan must not consume another worker on each poll.
      if (url.searchParams.has("resources") || url.searchParams.has("path")) {
        if (samplingResources) throw new Error("Device resource scan still in progress")
        const projectDirs = store.db.prepare("SELECT directory FROM projects WHERE host_id='local'").all().map(row => String(row.directory))
        const checkoutPaths = [...url.searchParams.getAll("path"), ...projectDirs, ...update.openTerminals.map(t => t.directory)]
        const owners = [
          ...runtime.activeProcesses().map(item => ({ kind: "run" as const, id: item.runId, pid: item.pid, directory: item.directory })),
          ...deviceTerminals.terminalProcesses().map(item => ({ kind: "terminal" as const, id: item.sessionId, pid: item.pid, directory: item.directory })),
        ]
        samplingResources = true
        try { resources = await collectDeviceResources({ checkoutPaths, dataDirectory: directory, owners }) }
        finally { samplingResources = false }
      }
      result = { ...update, autoStart, deviceQueue: !!runtime.deviceQueue, deviceId: store.hubId, protocol: DEVICE_PROTOCOL, catalogVersion: CATALOG_VERSION, release: process.env.HELIOS_DEVICE_RELEASE, codex: process.env.HELIOS_CODEX_BIN ?? "", active: update.blockers.length > 0, ...(resources ? { resources } : {}) }
    }
    else if (request.method === "GET" && url.pathname === "/device/preview-ports" && previewDiscovery) result = await previewDiscovery.list()
    else if (request.method === "GET" && url.pathname === "/device/poll") result = deviceService.poll(Number(url.searchParams.get("after") ?? 0))
    else if (request.method === "GET" && url.pathname === "/updates") result = await devices.checkUpdates()
    else if (request.method === "GET" && url.pathname === "/devices/health") result = devices.health()
    else if (request.method === "GET" && url.pathname === "/devices") result = url.searchParams.get("check") === "1" ? await devices.check(url.searchParams.get("hostId") ?? undefined) : devices.catalog()
    else if (request.method === "GET" && url.pathname === "/runtime") {
      const after = Number(url.searchParams.get("after") ?? 0)
      if (!Number.isSafeInteger(after) || after < 0) throw new Error("Invalid cursor")
      // The delegation list is large and rarely changes, so send it only when its version differs from the client's.
      const version = delegations.version()
      let list: ReturnType<Delegations["list"]> | undefined
      const current = () => list ??= delegations.list()
      const view = wireRuntime(runtime.view(after), current, after)
      const snapshot = !after && url.searchParams.get("commandSets") === "1" ? compactCommands(view) : view
      result = { ...snapshot, ...(url.searchParams.get("delegations") === version ? {} : { delegations: current() }), delegationsVersion: version }
    }
    else if (request.method === "GET" && url.pathname === "/imports/remote/sources") result = remoteImports.sources()
    else if (request.method === "GET" && url.pathname === "/project/previews") result = previews.list(store.registeredProjectId(url.searchParams.get("projectId"), url.searchParams.get("directory")) ?? "")
    else if (request.method === "GET" && url.pathname === "/project/preview-ports") result = await previewPorts.listDevicePorts(url.searchParams.get("projectId"), url.searchParams.get("computerId") ?? "", url.searchParams.get("directory") ?? "")
    else if (request.method === "GET" && url.pathname === "/hosts") result = hostCatalog()
    else if (request.method === "GET" && url.pathname === "/hosts/aliases") result = hosts.aliases()
    else if (request.method === "GET" && url.pathname === "/catalog") result = await runtime.catalog({
      refresh: url.searchParams.get("refresh") === "1",
      accountId: url.searchParams.get("accountId") ?? undefined,
      hostId: url.searchParams.get("hostId") ?? undefined,
    })
    else if (request.method === "GET" && url.pathname === "/apps/key") result = appConnections().keyStatus()
    else if (request.method === "GET" && url.pathname === "/apps/catalog") result = await appConnections().catalog(url.searchParams.get("query") ?? "", url.searchParams.get("refresh") === "1")
    else if (request.method === "GET" && url.pathname === "/apps/connections") result = appConnections().list()
    else if (request.method === "GET" && url.pathname === "/apps/project") {
      const id = projectId(url.searchParams.get("projectId"))
      result = { connectionIds: appConnections().projectConnections(id), pluginKeys: pluginSkills().projectPlugins(id), defaults: appConnections().projectDefaults(id) }
    }
    else if (request.method === "GET" && url.pathname === "/apps/mentions") result = appConnections().mentionable(projectId(url.searchParams.get("projectId")))
    else if (request.method === "GET" && url.pathname === "/scratchpads") result = scratchpadStore().list(projectId(url.searchParams.get("projectId")))
    else if (request.method === "GET" && url.pathname === "/scratchpads/mentions") result = scratchpadStore().mentionable(projectId(url.searchParams.get("projectId")))
    else if (request.method === "GET" && url.pathname === "/plugins/sources") result = pluginSkills().sources()
    else if (request.method === "GET" && url.pathname === "/usage/limits") result = url.searchParams.get("accounts") === "1"
      ? runtime.usageAccounts() : await runtime.usage(true, url.searchParams.get("accountId") ?? undefined)
    else if (request.method === "GET" && url.pathname === "/device/usage/limits") result = await runtime.usage(false, url.searchParams.get("accountId") ?? undefined)
    else if (request.method === "GET" && url.pathname === "/runs/diff") {
      const run = runtime.recordedRun(url.searchParams.get("runId") ?? "")
      const hash = url.searchParams.get("hash") ?? ""
      if (!run || !run.turn.fileChanges?.some(file => file.patch?.hash === hash)) throw new Error("Diff unavailable for this turn.")
      try { result = store.artifact(hash).toString("utf8") }
      catch (error) {
        if (!run.runtimeHostId || (error as NodeJS.ErrnoException).code !== "ENOENT") throw error
        const patch = await devices.call<string>(run.runtimeHostId, url.pathname + url.search)
        const bytes = Buffer.from(patch)
        if (createHash("sha256").update(bytes).digest("hex") !== hash) throw new Error("Device returned a different turn diff.")
        store.putArtifact(bytes)
        result = patch
      }
    }
    else if (request.method === "GET" && /^\/threads\/[a-zA-Z0-9_-]+\/turns$/.test(url.pathname)) {
      result = store.threadTurns(url.pathname.split("/")[2], url.searchParams.get("before"), Number(url.searchParams.get("limit") ?? 50), url.searchParams.get("previews") === "1")
    }
    else if (request.method === "GET" && /^\/threads\/[a-zA-Z0-9_-]+\/tool-output$/.test(url.pathname)) {
      result = store.toolOutput(url.pathname.split("/")[2], url.searchParams.get("turnId") ?? "", Number(url.searchParams.get("position") ?? -1))
    }
    else if (request.method === "GET" && url.pathname === "/snapshot") {
      const history = url.searchParams.get("history")
      if (history !== null && history !== "0" && history !== "1") throw new Error("Invalid history option")
      result = store.snapshot(history !== "0")
    }
    else if (request.method === "GET" && url.pathname === "/workspace/receipt") {
      result = { revision: store.receiptRevision(url.searchParams.get("id") ?? "") }
    }
    else if (request.method === "GET" && url.pathname === "/imports/read") result = await readImport(url.searchParams.get("id") ?? "")
    else if (request.method === "GET" && url.pathname.startsWith("/artifacts/")) {
      const file = store.artifactPath(url.pathname.slice(11))
      const { size } = await stat(file)
      response.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": size, "Cache-Control": browser ? "no-store" : "private, max-age=31536000, immutable" })
      await pipeline(createReadStream(file), response).catch(() => response.destroy())
      return
    } else if (devicePost && url.pathname.startsWith("/device/moves/")) {
      result = await deviceService.moves.receive(url.pathname.slice("/device/moves/".length), Number(request.headers["content-length"]), request)
    } else if (request.method === "GET" && url.pathname.startsWith("/device/moves/")) {
      const file = deviceService.moves.bundle(url.pathname.slice("/device/moves/".length))
      const { size } = await stat(file)
      response.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": size })
      await pipeline(createReadStream(file), response).catch(() => response.destroy())
      return
    } else if (request.method === "POST" && url.pathname === "/devices/upload") {
      result = await deviceWorkbench.upload(JSON.parse(url.searchParams.get("input") ?? ""), request)
    } else if (request.method === "POST" && (webPost || ["/chats/move", "/pr/write", "/desktop/session", "/github", "/device/github", "/project/preview-ports/resolve", "/imports/list", "/imports/view", "/imports/link", "/imports/show", "/project/folder", "/project/clone", "/project/git", "/project/file-edit", "/project/previews/start", "/project/previews/stop", "/devices/workspace", "/devices/download", "/devices/transfer", "/project/environment", "/desktop/environment", "/devices/editor", "/devices/preview", "/devices/terminal/attach", "/devices/terminal/read", "/devices/terminal/status", "/devices/terminal/control", "/device/terminal/attach", "/device/terminal/read", "/device/terminal/status", "/device/terminal/control", "/devices/terminal/stop", "/device/runs", "/device/queue", "/device/queue/withdraw", "/device/skills", "/skills", "/device/source-model", "/device/control", "/device/reply", "/devices/connect", "/devices/update", "/updates/antigravity", "/updates/claude", "/devices/setup-project", "/device/workspace", "/device/project-command", "/device/shutdown", "/hosts/update", "/hosts/github", "/hosts/password", "/imports/remote/image", "/imports/remote/discover", "/imports/remote/link", "/hosts/reconcile", "/hosts/save", "/hosts/sign-in", "/hosts/probe", "/hosts/remove", "/context/team", "/delegations", "/delegations/action", "/compare", "/compare/keep", "/compare/judge-prompt", "/worktrees/list", "/worktrees/change", "/worktrees/setup", "/worktrees/preferences", "/device/setup", "/worktrees/remove", "/context/read", "/workspace", "/artifacts", "/accounts", "/accounts/acp-registry", "/catalog/acp-options", "/imports/sync", "/device/imports/discover", "/device/imports/read", "/imports/resume", "/accounts/configure", "/accounts/rename", "/accounts/remove", "/usage/login", "/login", "/login/status", "/login/terminal", "/login/cancel", "/runs", "/runs/queue", "/runs/queue/action", "/steer", "/stop", "/reconcile", "/answer", "/apps/key", "/apps/check", "/apps/connect", "/apps/connect/cancel", "/apps/disconnect", "/apps/project", "/apps/logos", "/apps/rename", "/plugins/sources", "/scratchpads", "/scratchpads/delete"].includes(url.pathname))) {
      const chunks: Buffer[] = []; let size = 0
      for await (const chunk of request) {
        size += chunk.length
        if (size > (exchange || contextRequest ? 16_384 : 32 * 1024 * 1024)) { response.writeHead(413); response.end(); return }
        chunks.push(Buffer.from(chunk))
      }
      const body = Buffer.concat(chunks)
      if (url.pathname === "/artifacts") result = { hash: store.putArtifact(body) }
      else {
        const input = JSON.parse(body.toString("utf8"))
        if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid request")
        if (browser && ["/web/workspace", "/web/terminal/attach", "/project/git", "/project/file-edit"].includes(path)) {
          requireLocalCheckout(input.directory)
          if (await realpath(input.directory) !== input.directory) throw new Error("The registered folder has moved.")
        }
        if (browser && path.startsWith("/web/terminal/")) {
          if (typeof input.sessionId !== "string" || !/^[\w-]{1,112}$/.test(input.sessionId)) throw new Error("Invalid terminal ID")
          input.sessionId = "web-" + input.sessionId
        }
        switch (url.pathname) {
          case "/web/app":
            chatProject(input.chatId)
            await push.openDesktopChat(input.chatId, launchd ? () => promisify(execFile)("/usr/bin/open", ["-b", "com.helios.desktop"]) : undefined)
            result = {}
            break
          case "/desktop/opened":
            push.desktopOpened(input.requestId, input.chatId)
            result = {}
            break
          case "/desktop/preferences":
            writePrivateJson(preferencesPath, input)
            result = {}
            break
          case "/web/launch":
            // Only an authenticated launcher enables the bundled UI. Never accept an asset path over HTTP.
            if (!localWeb) {
              if (!existsSync(join(import.meta.dirname, "../dist/index.html"))) throw new Error("Build the web app with npm run build first.")
              localWeb = new LocalWeb(join(import.meta.dirname, "../dist"))
              localWeb.bind(request.socket.localPort!)
            }
            if (input.chatId !== undefined) input.projectId = chatProject(input.chatId)
            workspaceChanged()
            result = await localWeb.launch(input)
            break
          case "/web/exchange": {
            const session = web!.exchange(input.code)
            const preferences = existsSync(preferencesPath) ? JSON.parse(readFileSync(preferencesPath, "utf8")) : undefined
            result = { ...session, preferences }
            break
          }
          case "/web/logout": web!.logout(session); result = {}; break
          case "/web/workspace": result = await hosts.at({ hostId: "local", directory: input.directory }, input); break
          case "/web/terminal/attach": result = await deviceTerminals.attach(input); break
          case "/web/terminal/control": await deviceTerminals.control(input); result = {}; break
          case "/web/terminal/status": result = await deviceTerminals.status(input.sessionId, input.owner); break
          case "/web/terminal/read": result = await deviceTerminals.read(input.sessionId, input.owner, input.after, Number(input.wait ?? 0)); break
          case "/project/folder": {
            if (typeof input.hostId !== "string" || typeof input.directory !== "string" || input.directory.includes("\0") || (!input.directory.startsWith("/") && !((browser || input.hostId !== "local") && input.directory.startsWith("~/")))) throw new Error("Choose a computer and enter an absolute folder path")
            if (input.list === true) {
              if (browser && input.hostId === "local") {
                result = await deviceService.workspace({ command: "listFolders", directory: input.directory })
                break
              }
              if (input.hostId === "local") throw new Error("Use the local folder picker")
              result = await devices.projectFolder(input.hostId, input.directory, "listFolders")
            } else if (input.hostId === "local") {
              const directory = await realpath(input.directory)
              if (!(await stat(directory)).isDirectory()) throw new Error("Choose an existing directory")
              result = { directory }
            } else result = await devices.projectFolder(input.hostId, input.directory, "verify")
            break
          }
          case "/project/clone":
            if (process.env.HELIOS_DEVICE === "1") throw new Error("Clone from the desktop hub")
            result = await cloneRepository(input.url, input.parent)
            break
          case "/pr/write": result = await runtime.writePullRequest(input); break
          case "/github": result = await requestGitHub(input); break
          case "/device/github":
            if (process.env.HELIOS_DEVICE !== "1" || typeof input.directory !== "string" || !input.directory.startsWith("/") || input.directory.includes("\0")) throw new Error("Choose a device checkout for GitHub.")
            result = await runGitHub(input.directory, input)
            break
          case "/project/file-edit":
            if (process.env.HELIOS_DEVICE === "1" || typeof input.directory !== "string" ||
              !input.directory.startsWith("/") || !["project_edit_file", "project_save_file"].includes(input.command)) {
              throw new Error("Choose a local workspace file.")
            }
            result = await hosts.editFile({ hostId: "local", directory: input.directory }, input, checkout => {
              if (runtime.activeProjectWriter(checkout, "local") || runtime.workspaceActive(checkout) || runtime.workspaceLocked(checkout)) {
                throw new Error("Wait for work on this checkout to finish before saving.")
              }
            })
            break
          case "/project/git":
            if (process.env.HELIOS_DEVICE === "1") throw new Error("Local Git actions belong to the desktop hub")
            result = await hosts.localGit(input, checkout => {
              if (runtime.activeProjectWriter(checkout, "local") || runtime.workspaceActive(checkout) || runtime.workspaceLocked(checkout)) {
                throw new Error("Stop or reconcile active workspace work before changing Git state")
              }
            })
            break
          case "/project/preview-ports/resolve": result = await previewPorts.resolve(input.projectId, input.route); break
          case "/project/previews/start": result = previews.start(input); break
          case "/project/previews/stop": result = previews.stop(store.registeredProjectId(input.projectId, input.directory) ?? "", input.id); break
          case "/devices/connect": result = await devices.connect(input.hostId, input.detectOnly === true); break
          case "/devices/update": result = await devices.updateRuntime(input.hostId, input.stopProcesses === true); break
          case "/devices/setup-project":
            if (input.prepare !== undefined && input.prepare !== "clone" && input.prepare !== "clone-or-copy") throw new Error("Invalid device setup mode")
            result = await setupProject(store, hosts, input.projectId, input.hostId, input.directory, input.sourceDirectory, input.prepare)
            break
          case "/devices/workspace": result = await deviceWorkbench.operation(input); break
          case "/project/environment": result = await environmentOn(input.hostId, input); break
          // Read by the desktop when it opens a local shell.
          case "/desktop/environment": result = Object.entries(await environment.values(input.directory)); break
          case "/devices/download": result = await deviceWorkbench.download(input); break
          case "/devices/transfer": result = input.cancel === true ? deviceWorkbench.transfers.cancel(input.id) : deviceWorkbench.transfers.progress(input.id); break
          case "/devices/editor": result = deviceWorkbench.editor(input); break
          case "/devices/preview": result = await deviceWorkbench.preview(input); break
          case "/devices/terminal/attach": result = await deviceWorkbench.attach(input); break
          case "/devices/terminal/read": result = await deviceWorkbench.terminal("read", input); break
          case "/devices/terminal/status": result = await deviceWorkbench.terminal("status", input); break
          case "/devices/terminal/control": result = await deviceWorkbench.terminal("control", input); break
          case "/device/terminal/attach": result = await deviceTerminals.attach(input); break
          case "/device/terminal/read": result = await deviceTerminals.read(input.sessionId, input.owner, input.after, Number(input.wait ?? 0)); break
          case "/device/terminal/status": result = await deviceTerminals.status(input.sessionId, input.owner); break
          case "/devices/terminal/stop":
            await devices.call(input.hostId, "/device/terminal/control", { sessionId: input.sessionId, owner: input.owner, id: input.sessionId, action: { kind: "stop" } })
            result = await devices.check(input.hostId)
            break
          case "/device/terminal/control": await deviceTerminals.control(input); result = {}; break
          case "/device/source-model": result = await runtime.sourceModel(input.home, input.nativeId, input.directory, input.modelId); break
          case "/skills": result = await runtime.skills(input); break
          case "/device/skills":
            if (process.env.HELIOS_DEVICE !== "1") throw new Error("Skill lookup is available on a connected device")
            result = (await runtime.skillCatalog(input.accountId, input.directory, true)).map(({ name, description }) => ({ name, description }))
            break
          case "/device/queue":
          case "/device/queue/withdraw":
            if (!runtime.deviceQueue) throw new Error("Only paired devices can receive queued messages")
            result = url.pathname === "/device/queue" ? runtime.deviceQueue.receive(input) : runtime.deviceQueue.withdraw(input.receipts)
            break
          case "/device/runs": result = await deviceService.admit(input); break
          case "/device/control": result = await deviceService.control(input); break
          case "/device/reply": result = deviceService.reply(input); break
          case "/device/workspace": result = await deviceService.workspace(input); break
          case "/device/project-command":
            if (process.env.HELIOS_DEVICE !== "1" || !projectCommandId(input.id)) throw new Error("Invalid device project command")
            if (input.action === "start") {
              let command: ReturnType<typeof projectCommandRunner.start> | undefined
              try { command = projectCommandRunner.start(input) }
              catch (error) { result = { state: "failed", error: error instanceof Error ? error.message : String(error) } }
              if (command) result = await command
            } else if (input.action === "stop") result = await projectCommandRunner.stop(input.id)
            else if (input.action === "reconcile") result = await projectCommandRunner.reconcile(input.id)
            else throw new Error("Invalid device project command action")
            break
          case "/device/shutdown": {
            if (process.env.HELIOS_DEVICE !== "1") throw new Error("Only a device runtime can be updated over SSH")
            const { blockers } = stopBlockers()
            if (blockers.length) throw new Error(blockers.join(" "))
            if (deviceRequests) throw new Error("A device request is still in progress. Check again in a moment.")
            updatingDevice = true
            setImmediate(() => void shutdown())
            result = {}; break
          }
          case "/imports/remote/image": result = await remoteImports.image(input.id, input.path); break
          case "/imports/remote/discover": result = await remoteImports.discover(input); break
          case "/imports/remote/link": result = await remoteImports.link(input); break
          case "/hosts/reconcile":
            if (input.reviewed !== true) throw new Error("Inspect workspace changes before reconciling")
            if (projectCommandId(input.id)) await projectOperations.reconcile(input.id)
            else hosts.reconcile(input.id)
            result = hostCatalog()
            break
          case "/hosts/github": result = await github.request(input.id, input.action); break
          case "/updates/claude":
            result = input.hostId === "local" ? await runtime.manageClaude(input.action)
              : await devices.call(input.hostId, "/updates/claude", { hostId: "local", action: input.action })
            break
          case "/updates/antigravity":
            result = input.hostId === "local" ? await runtime.manageAntigravity(input.action, input.checkUpdate === true)
              : await devices.call(input.hostId, "/updates/antigravity", { hostId: "local", action: input.action, checkUpdate: input.checkUpdate === true })
            break
          case "/hosts/update": result = await devices.updateCodex(input.id, input.version, input.stopProcesses === true ? () => stopHostRuns(input.id) : undefined); break
          case "/hosts/password": hosts.password(input.id,input.password); result = input.password ? await hosts.probe(input.id) : hosts.catalog(); break
          case "/hosts/save":
            if (devices.catalog().checks?.some(check => check.hostId === input.id && check.state === "checking")) throw new Error("Wait for this device’s agent check to finish before editing it")
            result = hosts.save(input); break
          case "/hosts/sign-in": result = hosts.signIn(input); break
          case "/hosts/probe": result = await hosts.probe(input.id); break
          case "/hosts/remove":
            if (devices.catalog().checks?.some(check => check.hostId === input.id && check.state === "checking")) throw new Error("Wait for this device’s agent check to finish before removing it")
            result = hosts.remove(input.id); github.remove(input.id); break
          case "/device/setup":
            if (process.env.HELIOS_DEVICE !== "1") throw new Error("Device only")
            result = input.job ? await launch(deviceTerminals, input.job, environment) : await defaults(input.directory)
            break
          case "/worktrees/preferences": result = setup.preferences(input) ?? {}; break
          case "/worktrees/list": result = await cleanup.list(); break
          case "/worktrees/change": await cleanup.change(input); result = {}; break
          case "/worktrees/setup":
            if (input.action === "Run") {
              const tree = runtime.chatWorktree(input.threadId)
              if (!tree || tree.state !== "ready" || runtime.workspaceActive(tree.directory, false, tree.computerId) || runtime.workspaceLocked(tree.directory) || setup.lock(tree.directory, tree.computerId)) throw new Error("Worktree unavailable or busy")
              setup.begin(tree)
            } else await setup.action(input)
            result = {}
            break
          case "/worktrees/remove": await chatWorktrees.remove(String(input.threadId), cleanup, input.terminals ?? []); result = runtime.view(); break
          case "/chats/move":
            if (process.env.HELIOS_DEVICE === "1") throw new Error("Move chats from the coordinating desktop.")
            if (input.action === "start") result = await chatMoves.start(input.threadId, input.destinationId, input.modelId)
            else if (input.action === "check") { await chatMoves.check(input.id); result = {} }
            else if (input.action === "keepOriginal") { chatMoves.keepOriginal(input.id); result = {} }
            else if (input.action === "dismiss") { chatMoves.dismiss(input.id); result = {} }
            else throw new Error("Invalid move action")
            break
          case "/delegations": result = delegations.start(input); break
          case "/delegations/action": result = await delegations.action(input.id, input.action); break
          case "/compare": result = delegations.startCompare(input); break
          case "/compare/keep": result = await delegations.keepCompare(input.id); break
          case "/compare/judge-prompt": result = delegations.judgePrompt(input.threadId, input.groupId); break
          case "/context/team": {
            const caller = runtime.contextCaller((request.headers.authorization ?? "").replace(/^Bearer /, ""))
            const relayed = deviceService.owns(caller.id)
            result = input.tool === attachTool.name
              ? await replyMedia.attach(caller, input.args, relayed ? media => deviceService.context(caller.id, "team", { tool: attachTool.name, args: { media } }) : undefined)
              : relayed ? await deviceService.context(caller.id, "team", input) : await coordinationTool(caller, input)
            break
          }
          case "/context/read": {
            const caller = runtime.contextCaller((request.headers.authorization ?? "").replace(/^Bearer /, ""))
            result = deviceService.owns(caller.id) ? await deviceService.context(caller.id, "read", input) : await runtime.readContext(caller, input); break
          }
          case "/desktop/session":
            delegations.openDesktop(input.startedAt)
            if (input.history !== undefined && typeof input.history !== "boolean") throw new Error("Invalid history option")
            result = store.snapshot(input.history !== false)
            break
          case "/workspace": result = store.save(input); break
          case "/accounts/acp-registry": result = await runtime.registryAgent(input); break
          case "/catalog/acp-options": result = await runtime.acpModelOptions(input.modelId); break
          case "/accounts": result = await runtime.addAccount(input.name, input.kind, input.hostId, input.key, input.home, input.acp); break
          case "/imports/sync": result = await history.sync(input); break
          case "/imports/list": result = await history.list(input); break
          case "/imports/view": result = await history.view(input); break
          case "/imports/link": result = await history.link(input); break
          case "/imports/show": result = await history.show(input); break
          case "/device/imports/discover": result = await history.discover(input.accountId, input.cwd); break
          case "/device/imports/read": result = await history.replay(input.accountId, input.cwd, input.nativeId); break
          case "/accounts/configure": result = await runtime.configureAgent(input.id, input.settings); break
          case "/imports/resume": result = await resumeImport(input); break
          case "/accounts/rename": result = await runtime.renameAccount(input.id, input.name); break
          case "/accounts/remove": result = await runtime.removeAccount(input.id); break;
          case "/usage/login": result = await runtime.cursorUsageLogin(input.id, input.action, input.attemptId); break
          case "/login": result = await runtime.login(input.id, input.code, input.mode); break
          case "/login/terminal": result = await runtime.loginTerminal(input.id, input.input); break
          case "/login/status": result = await runtime.loginStatus(input.id); break
          case "/login/cancel": result = await runtime.cancelLogin(input.id); break
          case "/runs/queue": result = runtime.queueFollowUp(input); break
          case "/runs/queue/action": result = await runtime.changeFollowUp(input); break
          case "/runs": result = await runtime.startInteractive(input); break
          case "/steer": result = await runtime.steer(input); break
          case "/stop":
            await Promise.all([input.runId ? undefined : delegations.stopChildren(input.threadId), runtime.stop(input.threadId, input.runId)])
            result = runtime.view(); break
          case "/reconcile": result = await runtime.reconcile(input.id); break
          case "/answer": result = await runtime.answer(input); break
          case "/apps/key": result = input.remove === true ? appConnections().removeKey() : await appConnections().saveKey(input.key); break
          case "/apps/check": result = await appConnections().check(); break
          case "/apps/logos": result = { ...appConnections().logos.get(input.slugs), names: appConnections().names(input.slugs) }; break
          case "/apps/rename": result = appConnections().rename(input.id, input.label); break
          case "/apps/connect": result = await appConnections().connect(input.toolkitSlug, input.reconnectId); break
          case "/apps/connect/cancel": result = await appConnections().cancel(input.id); break
          case "/apps/disconnect": result = await appConnections().disconnect(input.id); break
          case "/apps/project": {
            const id = projectId(input.projectId)
            if (input.connectionIds !== undefined) appConnections().setProjectConnections(id, input.connectionIds)
            if (input.pluginKeys !== undefined) pluginSkills().setProjectPlugins(id, input.pluginKeys)
            if (input.pluginKey !== undefined) {
              if (typeof input.enabled !== "boolean") throw new Error("Choose whether to enable the plugin.")
              pluginSkills().setProjectPlugins(id, [input.pluginKey], input.enabled ? "enable" : "disable")
            }
            if (input.defaultApp !== undefined) appConnections().setProjectDefault(id, input.defaultApp, input.defaultConnectionId ?? null)
            result = { connectionIds: appConnections().projectConnections(id), pluginKeys: pluginSkills().projectPlugins(id), defaults: appConnections().projectDefaults(id) }
            break
          }
          case "/plugins/sources":
            result = input.action === "add" ? await pluginSkills().add(input.url, input.projectId === undefined ? undefined : projectId(input.projectId))
              : input.action === "refresh" ? await pluginSkills().refresh(input.id)
              : input.action === "remove" ? pluginSkills().remove(input.id) : (() => { throw new Error("Unknown plugin source action") })()
            break
          case "/scratchpads":
            result = scratchpadStore().save(input)
            break
          case "/scratchpads/delete":
            result = scratchpadStore().delete(projectId(input.projectId), input.id)
            break
        }
      }
    } else { response.writeHead(404); response.end(); return }
    if (request.method === "POST" && path.startsWith("/imports/")) workspaceChanged()
    // Runtime views returned by actions go to the desktop, so they are shaped like a snapshot. Device routes keep whole turns for the coordinating hub.
    if (request.method === "POST" && !url.pathname.startsWith("/device/")) result = wireRuntime(result, () => delegations.list())
    response.writeHead(200, { "Content-Type": "application/json" }); response.end(JSON.stringify(result))
  } catch (error) {
    response.writeHead(error instanceof Conflict ? 409 : 400, { "Content-Type": "application/json" })
    response.end(JSON.stringify({ error: error instanceof Error ? error.message : "Hub request failed",
      ...(error instanceof WorktreePreparationRejected ? { code: "worktree_preparation_rejected" } : {}),
      ...(error instanceof ChatDeletionBusy ? { code: "chat_deletion_busy" } : {}),
      ...(error instanceof DuplicateProjectFolders ? { code: "duplicate_project_folders" } : {}) }))
  } finally {
    clearInterval(progress)
    if (devicePost) deviceRequests--
  }
})
// A large file upload is one long request. Every request is still authenticated before its body is read.
server.requestTimeout = 6 * 3_600_000
if (launchd || desktopManaged) {
  delete process.env.HELIOS_DESKTOP_MANAGED
  delete process.env.HELIOS_HUB_SUPERVISOR
  server.on("error", (error: NodeJS.ErrnoException) => {
    if (launchd) {
      if (error.code === "EADDRINUSE") startupBlocked("port_in_use", error.message)
      throw error
    }
    if (error.code === "EADDRINUSE") process.stdout.write("HELIOS_HUB_PORT_IN_USE\n", () => process.exit(1))
    else process.exit(1)
  })
}
// Clients receive runtime changes on this socket instead of asking for them.
server.on("upgrade", (request, socket, head) => {
  const origin = request.headers.origin
  const web = localWeb?.accepts(request) ? localWeb : undefined
  if (request.url?.split("?", 1)[0] !== "/ws" || (!web && (webFlag >= 0 || (origin && !origins.has(origin))))) { socket.end("HTTP/1.1 403 Forbidden\r\n\r\n"); return }
  const peer = acceptWebSocket(request, socket)
  if (peer) { push.attach(peer, web && origin ? credential => web.attach(credential, peer) : undefined); if (head.length) socket.unshift(head) }
})
server.listen(port, "127.0.0.1", () => {
  const actualPort = (server.address() as { port: number }).port
  localWeb?.bind(actualPort)
  process.env.HELIOS_HUB_PORT = String(actualPort)
  rmSync(startupErrorPath, { force: true })
  if (launchd || desktopManaged) {
    writePrivateJson(connectionPath(directory), { token, port: actualPort, pid: process.pid, release, startedAt })
  }
  if (process.env.HELIOS_DEVICE_CONNECTION) writePrivateJson(process.env.HELIOS_DEVICE_CONNECTION, { token, port: actualPort })
  process.stdout.write(`Helios hub listening on 127.0.0.1:${actualPort}\n`)
  if (process.connected) process.send?.("ready")
  if (desktopManaged) process.stdout.write("HELIOS_HUB_READY\n")
  for (const host of hosts.hosts()) if (host.status === "connected") devices.discover(host.id)
  if (process.env.HELIOS_DEVICE !== "1") devices.startHealthPolling(() => push.watching)
  deviceRuns.reconcile()
})
const keepAwake = launchd ? new KeepAwake(directory) : undefined
// A run on a device or one waiting for an answer needs nothing from this Mac until the desktop is open.
const holdAwake = () => keepAwake?.update(setup.view().some(job => job.computerId === "local" && job.state === "running") ||
  runtime.recordedRuns().some(run => (run.state === "starting" || run.state === "running") && !run.runtimeHostId && !runtime.awaitingAnswer(run.id)))
const awakeTimer = keepAwake && setInterval(() => {
  holdAwake()
  try { rotateLog(join(directory, "logs/hub.log")) } catch { /* Try again on the next check. */ }
}, 10_000)
let closing = false
async function shutdown() {
  if (closing) return
  closing = true
  clearInterval(awakeTimer)
  keepAwake?.update(false)
  const stopped = new Promise<void>(resolve => server.close(() => resolve()))
  server.closeIdleConnections()
  deviceRuns.close()
  devices.stopHealthPolling()
  push.close()
  await projectOperations.close()
  runtime.stopRegistryInstalls()
  await projectCommandRunner.close()
  deviceTerminals.close()
  server.closeAllConnections()
  previewPorts.close()
  previews.close()
  prWatches.close()
  apps?.close()
  github.close()
  hosts.close()
  await runtime.close()
  await stopped
  store.close()
  releaseHubLock(directory)
  process.exit(0)
}
if (desktopManaged) {
  process.stdin.on("end", shutdown)
  process.stdin.resume()
}
process.on("SIGTERM", shutdown)
process.on("SIGINT", shutdown)
if (process.connected) process.on("disconnect", shutdown)
