import { randomUUID } from "node:crypto"
import { hostname } from "node:os"
import { basename } from "node:path"
import { groupActivity, rootChat, type ChatPreferences } from "../src/shared/chatActivity.ts"
import { delegationWait } from "../src/shared/delegation.ts"
import { projectVisible, type SavedProject, type SavedThread } from "../src/shared/hub.ts"
import type { PhoneChat, PhoneComputer, PhoneCursor, PhoneInbox, PhoneServerMessage } from "../src/shared/phone.ts"
import type { PhoneDesktop } from "../src/shared/phoneSettings.ts"
import { activeRun } from "../src/shared/runtime.ts"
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
    return { id: project.id, name: project.name || basename(project.directory),
      computerIds: [...new Set(store.projectRoots(project.id).map(folder => folder.hostId))] }
  })
  const { rows, nextDeadline } = groupActivity<SavedThread, SavedProject>(saved, archived, running, approvals, plans,
    tasks, view.queued ?? [], state, completed, chat => temporary.has(chat.id) ? "Temporary" : pinned.has(chat.id) ? "Pinned" : undefined, Date.now(),
    sessions => sessions, chat => chat.summary!, id => !!id && paused.has(id), false)
  const chats = rows.map(({ project, chat, status, action, active, updatedAt }): PhoneChat => {
    const tree = trees.get(chat.id)
    const last = chat.summary?.lastTurn
    const run = last && runtime.recordedRun(last.id)
    const computerId = tree?.computerId ?? (run ? run.hostId ?? "local" : chat.importInfo?.sourceHost ?? project.hostId)
    return { id: chat.id, title: (!chat.titleRenamed && last?.nativeTitle) || chat.title, projectId: project.id, computerId, pinned: pinned.has(chat.id), updatedAt,
      folder: basename(tree?.directory ?? run?.executionDirectory ?? run?.request.directory ?? chat.importInfo?.sourceDirectory ?? project.directory),
      status: status === "Needs Attention" ? "attention" : status === "Completed" ? "completed" : active ? "working" : status === "Review" ? "review" : "idle",
      ...(status === "Needs Attention" ? { action } : {}) }
  })
  const devices = runtime.devices!.catalog().devices
  const computers: PhoneComputer[] = [{ id: "local", name: hubName, kind: "laptop", available: true }]
  for (const host of runtime.executionHosts!.hosts()) {
    const device = devices.find(item => item.hostId === host.id)
    computers.push({ id: host.id, name: host.name, kind: device?.kind === "laptop" ? "laptop" : "server", available: device?.status === "connected" })
  }
  return { computers, projects, chats, families, nextDeadline }
}

// Each live row needs just its last change sequence. Bound deletion history and reset stale cursors.
export class PhoneProjection {
  private stream = randomUUID()
  private sequence = 0
  private changed = new Map<string, number>()
  private removed = new Map<string, number>()
  private computers = 0
  private projects = 0
  private latest?: ReturnType<typeof projectInbox>
  private context: PhoneContext
  dirty = true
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
      for (const [id, at] of this.removed) if (at <= this.sequence - 512) this.removed.delete(id)
      this.latest = next
      this.dirty = false
    }
    const { computers, projects, chats } = this.latest!
    return { cursor: { stream: this.stream, sequence: this.sequence }, computers, projects, chats }
  }

  family(chatId: string) {
    this.read()
    return this.latest!.families.get(chatId) ?? new Set<string>()
  }

  since(after?: PhoneCursor): Extract<PhoneServerMessage, { type: "changes" | "inbox" }> {
    const inbox = this.read()
    if (!after || after.stream !== this.stream || !Number.isSafeInteger(after.sequence) ||
        after.sequence < Math.max(0, this.sequence - 512) || after.sequence > this.sequence) return { type: "inbox", inbox }
    return { type: "changes", cursor: inbox.cursor,
      chats: inbox.chats.filter(chat => this.changed.get(chat.id)! > after.sequence),
      removed: [...this.removed].filter(([, at]) => at > after.sequence).map(([id]) => id),
      ...(this.computers > after.sequence && { computers: inbox.computers }),
      ...(this.projects > after.sequence && { projects: inbox.projects }) }
  }
}
