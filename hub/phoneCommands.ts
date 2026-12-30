import { createHash, randomUUID } from "node:crypto"
import { z } from "zod"
import { modelRunsOn } from "../src/shared/devices.ts"
import { projectVisible, type SavedThread, type WorkspaceProject } from "../src/shared/hub.ts"
import type { PhoneCommand, PhoneReceipt } from "../src/shared/phone.ts"
import { promptTitle } from "../src/shared/previewText.ts"
import { modelTurnSettings } from "../src/shared/runner.ts"
import { activeRun, isAcpKind, turnPermission } from "../src/shared/runtime.ts"
import { AdmissionBusyError } from "./queuedRuns.ts"
import { ChatDeletionBusy, Conflict } from "./store.ts"
import type { PhoneContext, PhoneProjection } from "./phoneInbox.ts"

const key = z.string().regex(/^[\w-]{1,120}$/).refine(id => !Object.hasOwn(Object.prototype, id))
const chat = { id: z.string().min(1).max(256), chatId: key }
const time = z.number().int().nonnegative()
const message = { prompt: z.string().max(100_000).refine(value => !!value.trim()), createdAt: time }
const schema = z.discriminatedUnion("kind", [
  z.strictObject({ ...chat, kind: z.literal("send"), ...message }),
  z.strictObject({ ...chat, kind: z.literal("start"), ...message, projectId: key, computerId: key }),
  z.strictObject({ ...chat, kind: z.literal("stop"), runId: key }),
  z.strictObject({ ...chat, kind: z.literal("answer"), answer: z.strictObject({ id: z.string().min(1), decision: z.string().optional(),
    answers: z.record(z.string(), z.strictObject({ answers: z.array(z.string()) })).optional() }) }),
  z.strictObject({ ...chat, kind: z.literal("pin"), pinned: z.boolean() }),
  z.strictObject({ ...chat, kind: z.literal("complete"), completed: z.boolean() }),
  z.strictObject({ ...chat, kind: z.literal("read"), at: time }),
  z.strictObject({ ...chat, kind: z.literal("delete") }),
])

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value, (_, item) =>
  item && typeof item === "object" && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : item)).digest("hex")

export type MarkCommand = Extract<PhoneCommand, { kind: "pin" | "complete" | "read" }>
class UnconfirmedAnswer extends Error {}
type Context = PhoneContext & { mark: (command: MarkCommand, family: Set<string>) => void }

export class PhoneCommands {
  private context: Context
  private inbox: PhoneProjection
  private pending = new Map<string, Promise<PhoneReceipt>>()

  constructor(context: Context, inbox: PhoneProjection) {
    this.context = context
    this.inbox = inbox
    context.store.db.exec(`CREATE TABLE IF NOT EXISTS phone_commands (
      phone TEXT NOT NULL, id TEXT NOT NULL, digest TEXT NOT NULL, receipt TEXT, PRIMARY KEY(phone,id));
      UPDATE phone_commands SET receipt=json_object('id',id,'state','uncertain',
        'reason','The hub stopped before confirming this command.') WHERE receipt IS NULL`)
  }

  async run(phone: string, input: unknown): Promise<PhoneReceipt> {
    const parsed = schema.safeParse(input)
    if (!parsed.success) throw new Error("Invalid phone command")
    const command = parsed.data
    const { id } = command
    const { store } = this.context
    const hash = digest(command)
    const runId = "phone-" + digest([phone, id])
    const prior = store.db.prepare("SELECT digest,receipt FROM phone_commands WHERE phone=? AND id=?").get(phone, id)
    if (prior) {
      if (prior.digest !== hash) throw new Conflict("Command ID reused with different content")
      if (prior.receipt) return JSON.parse(String(prior.receipt))
      return this.pending.get(runId) ?? { id, state: "uncertain", reason: "The hub stopped before confirming this command." }
    }
    store.db.prepare("INSERT INTO phone_commands VALUES (?,?,?,NULL)").run(phone, id, hash)
    const result = this.settle(phone, command, runId)
    this.pending.set(runId, result)
    try { return await result } finally { this.pending.delete(runId) }
  }

  private async settle(phone: string, command: PhoneCommand, runId: string): Promise<PhoneReceipt> {
    const { store, runtime } = this.context
    const { id } = command
    let receipt: PhoneReceipt
    try {
      await this.dispatch(command, runId)
      receipt = { id, state: "accepted" }
    } catch (error) {
      const dispatched = runtime.recordedRun(runId) || store.db.prepare("SELECT 1 FROM orchestration_queue WHERE id=?").get(runId)
      if (!dispatched && error instanceof AdmissionBusyError) {
        store.db.prepare("DELETE FROM phone_commands WHERE phone=? AND id=?").run(phone, id)
        throw error
      }
      const uncertain = dispatched || (command.kind === "answer" && error instanceof UnconfirmedAnswer) || (command.kind === "stop" && runtime.recordedRun(command.runId)?.stopRequested) ||
        (command.kind === "start" && runtime.chatWorktree(command.chatId)?.state === "uncertain")
      receipt = { id, state: uncertain ? "uncertain" : "rejected", reason: error instanceof Error ? error.message : "Command failed" }
    }
    store.db.prepare("UPDATE phone_commands SET receipt=? WHERE phone=? AND id=?").run(JSON.stringify(receipt), phone, id)
    return receipt
  }

  private async dispatch(command: PhoneCommand, id: string) {
    const { store, runtime, delegations, mark } = this.context
    const { chatId } = command
    if (command.kind === "start") return this.start(command, id)
    const family = this.inbox.family(chatId)
    if (!family.has(chatId)) throw new Error("Chat unavailable")
    if (runtime.chatMoving(chatId)) throw new AdmissionBusyError("Wait for the chat move to finish.")
    switch (command.kind) {
      case "send": {
        const last = runtime.recordedRuns(chatId).findLast(run => !run.assignmentId && run.participantId)
        if (!last) throw new Error("Send the first message from the desktop to choose this chat’s account.")
        const tree = runtime.chatWorktree(chatId)
        const moved = tree && tree.computerId !== (last.hostId ?? "local")
        if (moved) {
          const move = runtime.chatMoves().find(move => move.threadId === chatId && move.state === "done")
          const saved = store.db.prepare("SELECT data FROM threads WHERE id=?").get(chatId)
          const thread: SavedThread = JSON.parse(String(saved?.data))
          const modelId = move?.modelId ?? thread.modelId
          if (!modelId || !modelRunsOn(modelId, tree.computerId)) throw new Error("Choose a model on the new computer in Helios.")
          await runtime.startInteractive({ id, threadId: chatId, prompt: command.prompt, modelId, directory: last.request.directory,
            mode: thread.mode, computerId: tree.computerId, projectFolder: tree.checkout,
            permission: thread.mode === "build" ? turnPermission(runtime.catalogModels.find(m => m.id === modelId), thread.permission) : undefined })
        } else if ((last.state === "interrupted" || last.state === "failed") && !runtime.hasQueuedFollowUps(chatId)) {
          // A new prompt after a stop is independent. A queued successor would be held for Resume.
          const { modelId, mode, permission, reasoningEffort, serviceTier, agentMode, projectFolder, directory, visualReplies } = last.request
          await runtime.startInteractive({ id, threadId: chatId, prompt: command.prompt, participantId: last.participantId,
            computerId: last.hostId ?? "local", modelId, mode, permission, reasoningEffort, serviceTier,
            agentMode, projectFolder, directory, visualReplies })
        } else runtime.queueFollowUp({ id, runId: last.id, prompt: command.prompt })
        return
      }
      case "stop": {
        const run = runtime.recordedRun(command.runId)
        if (!run || !family.has(run.threadId) || !activeRun(run.state)) throw new Error("This run is no longer active.")
        if (run.state === "uncertain") throw new Error("Reconcile this run on the desktop first.")
        await Promise.all([delegations.stopChildren(run.threadId), runtime.stop(run.threadId, run.id)])
        return
      }
      case "answer": {
        const approval = runtime.view(Number.MAX_SAFE_INTEGER).approvals.find(item => item.id === command.answer.id)
        if (!approval || !family.has(approval.threadId)) throw new Error("This request is no longer pending.")
        try { await runtime.answer(command.answer) }
        catch (error) {
          if (runtime.recordedRun(approval.runId)?.runtimeHostId || !runtime.hasApproval(approval.id, approval.runId)) {
            throw new UnconfirmedAnswer("Check the original request on the desktop. Its outcome is unconfirmed.")
          }
          throw error
        }
        return
      }
      case "delete": {
        for (const thread of family) {
          if (runtime.chatWorktree(thread) || delegations.list(thread).some(task => task.worktree)) throw new Error("Manage this chat’s worktree on the desktop.")
          if (store.threadBusy(thread) || runtime.hasQueuedFollowUps(thread) || runtime.recordedRuns(thread).some(run => activeRun(run.state))) {
            throw new ChatDeletionBusy("Finish active and queued work before deleting this chat.")
          }
        }
        this.editChats(chatId)
        return
      }
      default: mark(command, family)
    }
  }

  private editChats(chatId: string, add?: { projectId: string; thread: SavedThread }) {
    const snapshot = this.context.store.snapshot(false, false)
    const projects: WorkspaceProject[] = snapshot.projects.map(project => ({ ...project,
      sessions: project.sessions.filter(chat => chat.id !== chatId).map(({ turns: _turns, ...chat }) =>
        chat.parentThreadId === chatId ? { ...chat, parentThreadId: undefined } : chat) }))
    if (add) projects.find(p => p.id === add.projectId)!.sessions.push(add.thread)
    this.context.store.save({ id: randomUUID(), expectedRevision: snapshot.revision, projects }, chatId)
  }

  private async start(command: Extract<PhoneCommand, { kind: "start" }>, id: string) {
    const { store, runtime } = this.context
    const { chatId, computerId, projectId, prompt } = command
    if (!store.registeredProjectId(projectId)) throw new Error("Project unavailable")
    store.projectFolder(projectId, computerId)
    const models = runtime.catalogModels.length ? runtime.catalogModels : (await runtime.catalog()).models
    const project = store.snapshot(false, false).projects.find(p => p.id === projectId && projectVisible(p))
    if (!project) throw new Error("Project unavailable")
    const projectFolder = store.projectFolder(projectId, computerId)
    if (computerId !== "local" && runtime.devices!.connection(computerId).status !== "connected") throw new AdmissionBusyError("Computer unavailable")
    const desktop = this.context.desktop()
    const preferred = desktop?.defaultModel
    const selected = project.agentDefaults?.[computerId] ?? (preferred && models.some(model =>
      model.id === preferred && modelRunsOn(model.id, computerId)) ? preferred : undefined)
    const model = models.find(model => modelRunsOn(model.id, computerId) && (!selected || model.id === selected))
    if (!model) throw new Error("Choose an available default model for this computer in Project settings.")
    if (store.db.prepare("SELECT 1 FROM threads WHERE id=?").get(chatId) || runtime.recordedRuns(chatId).length ||
        runtime.chatWorktree(chatId) || store.retainChild(chatId) || /^delegate-/.test(chatId)) throw new Error("Chat ID already used")
    const mode = isAcpKind(model.providerKind) ? "build" : project.defaultMode ?? desktop?.defaultMode ?? "plan"
    const settings = { modelId: model.id, mode, permission: mode === "build" ? turnPermission(model) : undefined }
    const thread: SavedThread = { ...settings, id: chatId, title: promptTitle(prompt, undefined, "New session"), updatedAt: Date.now(), turns: [], files: [] }
    this.editChats(chatId, { projectId, thread })
    try {
      await runtime.startInteractive({ ...settings, ...modelTurnSettings(model, {}), id, threadId: chatId, directory: project.directory,
        computerId, projectFolder, prompt, visualReplies: desktop?.visualReplies, worktree: project.defaultWorktree || undefined })
    } catch (error) {
      if (!runtime.recordedRuns(chatId).length && !runtime.chatWorktree(chatId)) this.editChats(chatId)
      else if (error instanceof AdmissionBusyError) throw new Error(error.message)
      throw error
    }
  }
}
