import { randomUUID } from "node:crypto"
import { hostname } from "node:os"
import { basename } from "node:path"
import { groupActivity, rootChat, type ChatPreferences } from "../src/shared/chatActivity.ts"
import { delegationWait } from "../src/shared/delegation.ts"
import { accountDevice } from "../src/shared/devices.ts"
import { projectVisible, type SavedProject, type SavedThread } from "../src/shared/hub.ts"
import type { PhoneChat, PhoneChatAgent, PhoneComputer, PhoneCursor, PhoneInbox, PhoneModel, PhoneServerMessage } from "../src/shared/phone.ts"
import type { PhoneDesktop } from "../src/shared/phoneSettings.ts"
import { previewText } from "../src/shared/previewText.ts"
import { activeRun, participantLabel, type QueuedRun } from "../src/shared/runtime.ts"
import type { Delegations } from "./delegations.ts"
import type { Runtime } from "./runtime.ts"
import type { Store } from "./store.ts"

export type PhoneContext = { store: Store; runtime: Runtime; delegations: Delegations; preferences: () => ChatPreferences; desktop: () => PhoneDesktop | undefined }
export const hubName = hostname().replace(/\.local$/, "")
const startedAt = Date.now()

function projectInbox({ store, runtime, delegations, preferences, desktop }: PhoneContext) {
  const context = desktop()
  const archived = new Set(context?.archivedChats)
  const temporary = new Set(context?.temporary)
  const saved = store.snapshot(false).projects.filter(projectVisible)
  const tasks = delegations.list()
  const children = new Set(tasks.map(task => task.child.id))
  const families = new Map<string, Set<string>>()
  const state = preferences()
  const pinned = new Set(state.pinnedChats)
  const completed = new Map(Object.entries(state.chatLifecycle))
  const view = runtime.view(Number.MAX_SAFE_INTEGER)
  const approvals = new Map(view.approvals.slice().reverse().map(approval => [approval.threadId, { approval, sending: false }]))
  const trees = new Map(view.worktrees?.map(tree => [tree.threadId, tree]))
  const running = new Set<string>()
  const paused = new Set<string>()
  for (const run of runtime.recordedRuns()) {
    if (!run.assignmentId && activeRun(run.state)) running.add(run.threadId)
    if (run.stopRequested && run.state === "interrupted" && (run.turn.finishedAt ?? 0) >= startedAt) paused.add(run.id)
  }
  for (const task of tasks) if (delegationWait(task) === "waiting") running.add(task.parentThreadId)
  const plans = new Set<string>()
  const projects = saved.map(project => {
    project.sessions = project.sessions.filter(chat => (!chat.importInfo || chat.importInfo.shown ||
      chat.summary?.ancestry.some(turn => !turn.id.startsWith("import-"))) && (children.has(chat.id) || !/^delegate-[0-9a-f]{40}$/.test(chat.id)))
    for (const chat of project.sessions) {
      const summary = chat.summary!
      const turn = summary.lastTurn
      const root = rootChat(project.sessions, chat, tasks)
      if (!families.has(root.id)) families.set(root.id, new Set())
      families.get(root.id)!.add(chat.id)
      const lifecycle = completed.get(chat.id)
      if (!lifecycle?.manual || lifecycle.state !== "completed" || (summary.lastAcceptedPromptAt ?? 0) > lifecycle.at) completed.delete(chat.id)
      if (turn?.hasProposedPlan && !running.has(chat.id) && !turn.error && !turn.stopped &&
          (!turn.providerKind || turn.providerKind === "codex")) plans.add(chat.id)
      chat.updatedAt = Math.max(chat.updatedAt ?? 0, turn?.startedAt ?? 0, turn?.finishedAt ?? 0)
    }
    const roots = store.projectRoots(project.id)
    return { id: project.id, name: project.name || basename(project.directory),
      computerIds: [...new Set(roots.map(folder => folder.hostId))],
      folders: roots.map(folder => ({ computerId: folder.hostId, name: basename(folder.directory), directory: folder.directory })),
      ...(project.agentDefaults && Object.keys(project.agentDefaults).length ? { defaultModels: project.agentDefaults } : {}),
      ...(project.defaultMode ? { defaultMode: project.defaultMode } : {}) }
  })
  const models: PhoneModel[] = runtime.catalogModels.map(model => ({
    id: model.id, name: model.name,
    computerId: accountDevice(model.id.split("/")[0])?.hostId ?? "local",
    ...(model.providerKind ? { providerKind: model.providerKind } : {}),
    ...(model.provider ? { provider: model.provider } : {}),
    ...(model.agentId ? { agentId: model.agentId } : {}),
    ...(model.capabilities?.autoReview ? { autoReview: true } : {}),
    ...(model.capabilities?.modes?.length ? { modes: model.capabilities.modes } : {}),
    ...(model.reasoningEfforts?.length ? { reasoningEfforts: model.reasoningEfforts } : {}),
    ...(model.reasoningEffortLabels ? { reasoningEffortLabels: model.reasoningEffortLabels } : {}),
    ...(model.defaultReasoningEffort ? { defaultReasoningEffort: model.defaultReasoningEffort } : {}),
  }))
  const modelById = new Map(models.map(item => [item.id, item]))
  const chatById = new Map(saved.flatMap(project => project.sessions.map(chat => [chat.id, chat])))
  const tasksByParent = new Map<string, typeof tasks>()
  for (const task of tasks) {
    const group = tasksByParent.get(task.parentThreadId)
    if (group) group.push(task)
    else tasksByParent.set(task.parentThreadId, [task])
  }
  // Keep the shared Activity rollup for roots. For side rows, detach only the
  // side from its parent so the same rules include its own delegated work.
  // Delegated chats are detached the same way, so each opens like any other chat.
  const parents = new Map<string, string>()
  const taskByChild = new Map(tasks.map(task => [task.child.id, task]))
  const detached = saved.flatMap(project => project.sessions.flatMap(chat => {
    const parent = taskByChild.get(chat.id)?.parentThreadId ?? chat.parentThreadId
    if (!parent || archived.has(parent) || archived.has(chat.id) || (!children.has(chat.id) && !families.get(parent)?.has(chat.id))) return []
    parents.set(chat.id, parent)
    const sessions: SavedThread[] = [{ ...chat, parentThreadId: undefined }]
    const members = new Set([chat.id])
    for (const id of members) {
      for (const task of tasksByParent.get(id) ?? []) {
        const child = chatById.get(task.child.id)
        if (!child || members.has(child.id)) continue
        members.add(child.id)
        sessions.push(child)
      }
    }
    return [{ project: { ...project, sessions }, members }]
  }))
  for (const { project, members } of detached) families.set(project.sessions[0].id, members)
  const { rows, nextDeadline } = groupActivity<SavedThread, SavedProject>([...saved, ...detached.map(item => item.project)], archived, running, approvals, plans,
    tasks, view.queued ?? [], state, completed, chat => temporary.has(chat.id) ? "Temporary" : pinned.has(chat.id) ? "Pinned" : undefined, Date.now(),
    sessions => sessions, chat => chat.summary!, id => !!id && paused.has(id), false)
  // Activity leaves out a chat without a turn, such as a task still waiting to start.
  const listed = new Set(rows.map(row => row.chat.id))
  for (const { project } of detached) {
    const [chat] = project.sessions, task = taskByChild.get(chat.id)
    if (task && !listed.has(chat.id)) rows.push({ project, chat, source: chat, status: "Working", needsInput: false, canComplete: false, stopped: false,
      active: delegationWait(task) === "waiting", updatedAt: chat.updatedAt ?? 0 })
  }
  const all = rows.map(({ project, chat, status, action, active, updatedAt }): PhoneChat => {
    const tree = trees.get(chat.id)
    const last = chat.summary?.lastTurn
    const run = last && runtime.recordedRun(last.id)
    const computerId = tree?.computerId ?? (run ? run.hostId ?? "local" : taskByChild.get(chat.id)?.computerId ?? chat.importInfo?.sourceHost ?? project.hostId)
    const modelId = run?.request.modelId ?? last?.modelId ?? chat.modelId
    const catalog = modelId ? modelById.get(modelId) : undefined
    const providerKind = run?.turn.providerKind ?? last?.providerKind ?? catalog?.providerKind ?? (modelId || last ? "codex" : undefined)
    const agentId = catalog?.agentId ?? catalog?.provider
    const mode = run?.request.mode ?? chat.mode
    const permission = run?.request.permission ?? chat.permission
    const agentMode = run?.agentMode ?? run?.request.agentMode ?? chat.agentMode
    const reasoningEffort = run?.request.reasoningEffort ?? chat.reasoningEffort
    const preview = chat.summary?.preview ? previewText(chat.summary.preview).slice(0, 240) : undefined
    const branch = tree?.branch ?? run?.branch ?? chat.summary?.runBranch ?? chat.summary?.branch
    const familyIds = families.get(chat.id) ?? new Set([chat.id])
    let worktrees = 0
    const seenAgents = new Set<string>()
    const agents: PhoneChatAgent[] = []
    // Parent chat first, then side chats and delegations, matching desktop ChatHoverDetails.
    const orderedFamily = [chat.id, ...[...familyIds].filter(id => id !== chat.id)]
    for (const memberId of orderedFamily) {
      if (trees.has(memberId)) worktrees++
      for (const task of tasksByParent.get(memberId) ?? []) if (task.worktree) worktrees++
      const member = chatById.get(memberId)
      if (!member) continue
      const memberLast = member.summary?.lastTurn
      const memberRun = memberLast && runtime.recordedRun(memberLast.id)
      const memberModelId = memberRun?.request.modelId ?? memberLast?.modelId ?? member.modelId
      const memberCatalog = memberModelId ? modelById.get(memberModelId) : undefined
      const memberProvider = memberRun?.turn.providerKind ?? memberLast?.providerKind ?? memberCatalog?.providerKind ?? member.importInfo?.providerKind ?? (memberModelId || memberLast ? "codex" : undefined)
      if (!memberProvider) continue
      const memberAgentId = memberCatalog?.agentId ?? memberCatalog?.provider ?? memberLast?.participantName
      const key = memberProvider === "acp" ? `acp:${memberAgentId ?? ""}` : memberProvider
      if (seenAgents.has(key)) continue
      seenAgents.add(key)
      agents.push({ providerKind: memberProvider, ...(memberAgentId ? { agentId: memberAgentId } : {}), label: participantLabel(memberLast?.participantName, memberProvider) })
    }
    const pullRequests = chat.summary?.pullRequests?.length ? chat.summary.pullRequests.slice(0, 6) : undefined
    return { id: chat.id, parentId: parents.get(chat.id), ...(children.has(chat.id) ? { delegated: true } : {}), title: (!chat.titleRenamed && last?.nativeTitle) || chat.title, projectId: project.id, computerId, pinned: pinned.has(chat.id), updatedAt,
      folder: basename(tree?.directory ?? run?.executionDirectory ?? run?.request.directory ?? chat.importInfo?.sourceDirectory ?? project.directory),
      status: status === "Needs Attention" ? "attention" : status === "Completed" ? "completed" : active ? "working" : status === "Review" ? "review" : "idle",
      ...(status === "Needs Attention" ? { action } : {}),
      ...(active || status === "Needs Attention" ? last?.startedAt ? { startedAt: last.startedAt } : {} : last?.stopped ? { ended: "stopped" } : last?.error ? { ended: "failed" } : {}),
      ...(preview ? { preview } : {}), ...(branch ? { branch } : {}), ...(tree ? { inWorktree: true } : {}),
      ...(worktrees > 0 ? { worktrees } : {}), ...(agents.length ? { agents } : {}), ...(pullRequests ? { pullRequests } : {}),
      ...(modelId ? { modelId } : {}), ...(mode ? { mode } : {}), ...(permission ? { permission } : {}),
      ...(agentMode ? { agentMode } : {}), ...(reasoningEffort ? { reasoningEffort } : {}),
      ...(providerKind ? { providerKind } : {}), ...(agentId ? { agentId } : {}) }
  })
  const devices = runtime.devices!.catalog().devices
  const computers: PhoneComputer[] = [{ id: "local", name: hubName, kind: "laptop", available: true }]
  for (const host of runtime.executionHosts!.hosts()) {
    const device = devices.find(item => item.hostId === host.id)
    computers.push({ id: host.id, name: host.name, kind: device?.kind === "laptop" ? "laptop" : "server", available: device?.status === "connected" })
  }
  const delegated = new Map<string, { chat: PhoneChat; queued: QueuedRun[] }>()
  const chats = all.filter(chat => {
    if (chat.delegated) delegated.set(chat.id, { chat, queued: [] })
    return !chat.delegated
  })
  // A latest request without a run has no turn to show, so it sits below the transcript like a queued message.
  for (const task of taskByChild.values()) {
    const { id, child, prompt, state, waitReason, error, result, compare } = task
    const waiting = state === "queued" || state === "preparing"
    if (compare || !prompt || (!waiting && state !== "failed" && state !== "interrupted") || runtime.recordedRun(id)) continue
    delegated.get(child.id)?.queued.push({ id, threadId: child.id, prompt, state: waiting ? "waiting" : "held",
      reason: waiting ? waitReason ?? (state === "preparing" ? "Preparing the worktree" : "Waiting to start") : error ?? result })
  }
  return { delegated, computers, projects, chats, models, defaultModel: context?.defaultModel, sidebarLayout: context?.sidebarLayout, families, nextDeadline }
}

// Each live row needs just its last change sequence. Bound deletion history and reset stale cursors.
export class PhoneProjection {
  private stream = randomUUID()
  private sequence = 0
  private changed = new Map<string, number>()
  private removed = new Map<string, number>()
  private computers = 0
  private projects = 0
  private models = 0
  private layout = 0
  private presence = 0
  private active = false
  private latest?: ReturnType<typeof projectInbox>
  private context: PhoneContext
  dirty = true
  /** True while any desktop window is subscribed to this hub. The background hub alone does not count. */
  computerActive = false
  constructor(context: PhoneContext) { this.context = context }

  read(): PhoneInbox {
    const previous = this.latest
    if (!previous || this.dirty || Date.now() >= (previous.nextDeadline ?? Infinity)) {
      const next = projectInbox(this.context)
      const sequence = this.sequence + 1
      const old = new Map(previous?.chats.map(chat => [chat.id, chat]))
      for (const chat of next.chats) {
        if (JSON.stringify(old.get(chat.id)) !== JSON.stringify(chat)) {
          this.changed.set(chat.id, sequence)
          this.removed.delete(chat.id)
          this.sequence = sequence
        }
        old.delete(chat.id)
      }
      for (const id of old.keys()) {
        this.removed.set(id, sequence)
        this.changed.delete(id)
        this.sequence = sequence
      }
      if (JSON.stringify(next.computers) !== JSON.stringify(previous?.computers)) this.computers = this.sequence = sequence
      if (JSON.stringify(next.projects) !== JSON.stringify(previous?.projects)) this.projects = this.sequence = sequence
      if (JSON.stringify([next.models, next.defaultModel]) !== JSON.stringify([previous?.models, previous?.defaultModel])) this.models = this.sequence = sequence
      if (JSON.stringify(next.sidebarLayout) !== JSON.stringify(previous?.sidebarLayout)) this.layout = this.sequence = sequence
      if (this.computerActive !== this.active) {
        this.active = this.computerActive
        this.presence = this.sequence = sequence
      }
      for (const [id, at] of this.removed) if (at <= this.sequence - 512) this.removed.delete(id)
      this.latest = next
      this.dirty = false
    }
    const { computers, projects, chats, models, defaultModel, sidebarLayout } = this.latest!
    return { cursor: { stream: this.stream, sequence: this.sequence }, computers, projects, chats, models, ...(defaultModel ? { defaultModel } : {}), ...(sidebarLayout ? { sidebarLayout } : {}), computerActive: this.active }
  }

  isRoot(chatId: string) {
    return this.read().chats.some(chat => chat.id === chatId && !chat.parentId)
  }

  /** A delegated chat's row and unstarted requests. They stay out of the inbox, which would grow with every task. */
  delegated(chatId: string) {
    this.read()
    return this.latest!.delegated.get(chatId)
  }

  family(chatId: string) {
    this.read()
    return this.latest!.families.get(chatId) ?? new Set<string>()
  }

  hasThread(chatId: string) {
    this.read()
    for (const members of this.latest!.families.values()) {
      if (members.has(chatId)) return true
    }
    return false
  }

  since(after?: PhoneCursor): Extract<PhoneServerMessage, { type: "changes" | "inbox" }> {
    const inbox = this.read()
    if (!after || after.stream !== this.stream || !Number.isSafeInteger(after.sequence) ||
        after.sequence < Math.max(0, this.sequence - 512) || after.sequence > this.sequence) return { type: "inbox", inbox }
    return { type: "changes", cursor: inbox.cursor,
      chats: inbox.chats.filter(chat => this.changed.get(chat.id)! > after.sequence),
      removed: [...this.removed].filter(([, at]) => at > after.sequence).map(([id]) => id),
      ...(this.computers > after.sequence && { computers: inbox.computers }),
      ...(this.projects > after.sequence && { projects: inbox.projects }),
      ...(this.models > after.sequence && { models: inbox.models, defaultModel: inbox.defaultModel }),
      ...(this.layout > after.sequence && { sidebarLayout: inbox.sidebarLayout }),
      ...(this.presence > after.sequence && { computerActive: this.active }) }
  }
}
