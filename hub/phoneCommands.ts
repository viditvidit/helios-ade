import { createHash, randomUUID } from "node:crypto"
import { z } from "zod"
import { attachmentMimeTypes, validateChatAttachments } from "../src/shared/chatAttachments.ts"
import { modelRunsOn } from "../src/shared/devices.ts"
import { projectVisible, type SavedThread, type WorkspaceProject } from "../src/shared/hub.ts"
import type { PhoneCommand, PhoneReceipt, PhoneTurnSettings } from "../src/shared/phone.ts"
import { promptTitle } from "../src/shared/previewText.ts"
import { chatPermissions, modelTurnSettings } from "../src/shared/runner.ts"
import { activeRun, isAcpKind, turnPermission } from "../src/shared/runtime.ts"
import { verifyPhoneAttachment } from "./phoneAttachments.ts"
import { AdmissionBusyError } from "./queuedRuns.ts"
import { ChatDeletionBusy, Conflict } from "./store.ts"
import type { PhoneContext, PhoneProjection } from "./phoneInbox.ts"

const key = z.string().regex(/^[\w-]{1,120}$/).refine(id => !Object.hasOwn(Object.prototype, id))
const chat = { id: key, chatId: key }
const time = z.number().int().nonnegative()
const attachment = z.strictObject({ hash: z.string(), name: z.string(), size: z.number(), mimeType: z.enum(attachmentMimeTypes) })
const message = { prompt: z.string().max(100_000), createdAt: time, attachments: z.array(attachment).optional() }
const turnSettings = {
  modelId: z.string().min(1).max(200).optional(),
  mode: z.enum(["plan", "build"]).optional(),
  permission: z.enum(chatPermissions).optional(),
  agentMode: z.string().min(1).max(120).optional(),
  reasoningEffort: z.string().min(1).max(80).optional(),
}
const schema = z.discriminatedUnion("kind", [
  z.strictObject({ ...chat, kind: z.literal("send"), ...message, ...turnSettings, computerId: key.optional() }),
  z.strictObject({ ...chat, kind: z.literal("start"), ...message, parentId: key.optional(), projectId: key, computerId: key, ...turnSettings }),
  z.strictObject({ ...chat, kind: z.literal("replace"), turnId: key, prompt: message.prompt.optional() }),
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
    if (command.kind === "start" || command.kind === "send") {
      if (command.attachments !== undefined) validateChatAttachments(command.attachments)
      if (!command.prompt.trim() && !command.attachments?.length) throw new Error("Enter a prompt or attach a file.")
    }
    const { id } = command
    const { store } = this.context
    const hash = digest(command)
    const pendingKey = JSON.stringify([phone, id])
    const prior = store.db.prepare("SELECT digest,receipt FROM phone_commands WHERE phone=? AND id=?").get(phone, id)
    if (prior) {
      if (prior.digest !== hash) throw new Conflict("Command ID reused with different content")
      if (prior.receipt) return JSON.parse(String(prior.receipt))
      return this.pending.get(pendingKey) ?? { id, state: "uncertain", reason: "The hub stopped before confirming this command." }
    }
    store.db.prepare("INSERT INTO phone_commands VALUES (?,?,?,NULL)").run(phone, id, hash)
    const result = this.settle(phone, command)
    this.pending.set(pendingKey, result)
    try { return await result } finally { this.pending.delete(pendingKey) }
  }

  private async settle(phone: string, command: PhoneCommand): Promise<PhoneReceipt> {
    const { store, runtime } = this.context
    const { id } = command
    let receipt: PhoneReceipt
    try {
      await this.dispatch(command, id)
      receipt = { id, state: "accepted" }
    } catch (error) {
      const dispatched = runtime.recordedRun(id) || store.db.prepare("SELECT 1 FROM orchestration_queue WHERE id=?").get(id)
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
    if (command.kind === "send" || command.kind === "start") {
      for (const file of command.attachments ?? []) verifyPhoneAttachment(store, file)
    }
    if (command.kind === "start") return this.start(command, id)
    const family = this.inbox.family(chatId)
    if (!family.has(chatId)) throw new Error("Chat unavailable")
    if (["pin", "complete", "delete"].includes(command.kind) && !this.inbox.isRoot(chatId)) throw new Error("Manage the parent chat instead.")
    if (runtime.chatMoving(chatId)) throw new AdmissionBusyError("Wait for the chat move to finish.")
    switch (command.kind) {
      case "replace":
      case "send": {
        const settings: PhoneTurnSettings = command.kind === "send" ? command : {}
        const last = runtime.recordedRuns(chatId).findLast(run => !run.assignmentId && run.participantId)
        if (!last) throw new Error("Send the first message from the desktop to choose this chat’s account.")
        const tree = runtime.chatWorktree(chatId)
        const lastHost = last.hostId ?? "local"
        const moved = Boolean(tree && tree.computerId !== lastHost)
        const targetComputer = settings.computerId ?? (moved && tree ? tree.computerId : lastHost)
        if (targetComputer !== "local" && runtime.devices!.connection(targetComputer).status !== "connected") {
          throw new AdmissionBusyError("Computer unavailable")
        }
        const saved = store.db.prepare("SELECT data FROM threads WHERE id=?").get(chatId)
        const thread: SavedThread | undefined = saved ? JSON.parse(String(saved.data)) : undefined
        const move = moved ? runtime.chatMoves().find(item => item.threadId === chatId && item.state === "done") : undefined
        const models = runtime.catalogModels.length ? runtime.catalogModels : (await runtime.catalog()).models
        const modelId = settings.modelId ?? (moved ? move?.modelId ?? thread?.modelId : last.request.modelId)
        if (!modelId || !modelRunsOn(modelId, targetComputer)) throw new Error("Choose a model on the selected computer.")
        const catalogModel = models.find(item => item.id === modelId)
        const sameAccount = targetComputer === lastHost && modelId.split("/")[0] === last.request.modelId.split("/")[0]
        const mode = isAcpKind(catalogModel?.providerKind) ? "build" : settings.mode ?? (moved ? thread?.mode : last.request.mode) ?? "build"
        const rawPermission = settings.permission ?? (moved ? thread?.permission : last.request.permission)
        const permission = mode === "build" ? turnPermission(catalogModel, rawPermission) : undefined
        const agentMode = isAcpKind(catalogModel?.providerKind) ? settings.agentMode ?? (sameAccount ? last.request.agentMode ?? thread?.agentMode : undefined) : undefined
        const reasoningEffort = settings.reasoningEffort !== undefined
          ? modelTurnSettings(catalogModel, { reasoningEffort: settings.reasoningEffort }).reasoningEffort
          : sameAccount ? last.request.reasoningEffort : modelTurnSettings(catalogModel, {}).reasoningEffort
        const projectFolder = tree && tree.computerId === targetComputer ? tree.checkout
          : targetComputer === lastHost ? last.request.projectFolder : store.threadFolder(chatId, targetComputer)
        const override = Boolean(settings.computerId || settings.modelId || settings.mode || settings.permission || settings.agentMode || settings.reasoningEffort)
        const busy = activeRun(last.state) || runtime.hasQueuedFollowUps(chatId)

        if (!busy) {
          const { prompt, attachments } = command.kind === "send" ? command : this.replacement(command)
          await runtime.startInteractive({
            id, threadId: chatId, prompt, attachments,
            replacesTurnId: command.kind === "replace" ? command.turnId : undefined,
            participantId: sameAccount && !moved ? last.participantId : undefined,
            computerId: targetComputer, modelId, mode, permission, reasoningEffort,
            serviceTier: sameAccount ? last.request.serviceTier : undefined,
            agentMode, projectFolder, directory: last.request.directory,
            visualReplies: last.request.visualReplies ?? this.context.desktop()?.visualReplies,
          })
        } else {
          if (command.kind === "replace") throw new Error("Finish active and queued work before resending a message.")
          const queuedSettings = override || moved ? {
            computerId: targetComputer, projectFolder, modelId, mode, permission, agentMode, reasoningEffort,
            serviceTier: sameAccount ? last.request.serviceTier : undefined,
          } : undefined
          runtime.queueFollowUp({ id, runId: last.id, prompt: command.prompt, attachments: command.attachments, settings: queuedSettings })
        }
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

  /** Only the hub supplies the original attachments and retry text. Admission checks that the turn is still visible. */
  private replacement({ chatId, turnId, prompt }: Extract<PhoneCommand, { kind: "replace" }>) {
    const { runtime, store } = this.context
    const original = runtime.recordedTurns(chatId).find(turn => turn.id === turnId)
      ?? store.orchestration.history(chatId).find(turn => turn.id === turnId)
    if (!original) throw new Error("This message can no longer be resent.")
    return { prompt: prompt ?? original.prompt, attachments: original.attachments }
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
    const { chatId, computerId, projectId, prompt, parentId, attachments } = command
    if (!store.registeredProjectId(projectId)) throw new Error("Project unavailable")
    store.projectFolder(projectId, computerId)
    const models = runtime.catalogModels.length ? runtime.catalogModels : (await runtime.catalog()).models
    const project = store.snapshot(false, false).projects.find(p => p.id === projectId && projectVisible(p))
    if (!project) throw new Error("Project unavailable")
    if (parentId && (!this.inbox.isRoot(parentId) || !project.sessions.some(chat => chat.id === parentId))) {
      throw new Error("Choose a parent chat in this project.")
    }
    const parentRun = parentId ? runtime.recordedRuns(parentId).findLast(run => !run.assignmentId) : undefined
    const projectFolder = store.projectFolder(projectId, computerId,
      parentRun && (parentRun.hostId ?? "local") === computerId ? parentRun.request.projectFolder : undefined)
    if (computerId !== "local" && runtime.devices!.connection(computerId).status !== "connected") throw new AdmissionBusyError("Computer unavailable")
    const desktop = this.context.desktop()
    const preferred = desktop?.defaultModel
    const selected = command.modelId ?? project.agentDefaults?.[computerId] ?? (preferred && models.some(model =>
      model.id === preferred && modelRunsOn(model.id, computerId)) ? preferred : undefined)
    const model = models.find(model => modelRunsOn(model.id, computerId) && (!selected || model.id === selected))
    if (!model) throw new Error(command.modelId ? "Choose an available model on the selected computer." : "Choose an available default model for this computer in Project settings.")
    if (store.db.prepare("SELECT 1 FROM threads WHERE id=?").get(chatId) || runtime.recordedRuns(chatId).length ||
        runtime.chatWorktree(chatId) || store.retainChild(chatId) || /^delegate-/.test(chatId)) throw new Error("Chat ID already used")
    const mode = isAcpKind(model.providerKind) ? "build" : command.mode ?? project.defaultMode ?? desktop?.defaultMode ?? "plan"
    const permission = mode === "build" ? turnPermission(model, command.permission) : undefined
    const agentMode = isAcpKind(model.providerKind) ? command.agentMode : undefined
    const turnModel = modelTurnSettings(model, { reasoningEffort: command.reasoningEffort })
    const settings = { modelId: model.id, mode, permission, ...(agentMode ? { agentMode } : {}), ...(turnModel.reasoningEffort ? { reasoningEffort: turnModel.reasoningEffort } : {}) }
    const thread: SavedThread = { ...settings, id: chatId, parentThreadId: parentId, title: promptTitle(prompt, attachments?.[0]?.name, "New session"), updatedAt: Date.now(), turns: [], files: [] }
    this.editChats(chatId, { projectId, thread })
    try {
      await runtime.startInteractive({ ...settings, ...turnModel, id, threadId: chatId, directory: project.directory,
        computerId, projectFolder, prompt, attachments, visualReplies: desktop?.visualReplies, worktree: parentId ? undefined : project.defaultWorktree || undefined })
    } catch (error) {
      if (!runtime.recordedRuns(chatId).length && !runtime.chatWorktree(chatId)) this.editChats(chatId)
      else if (error instanceof AdmissionBusyError) throw new Error(error.message)
      throw error
    }
  }
}
