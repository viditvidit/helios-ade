import type { ChatAttachment } from "@helios/shared/chatAttachments"
import type { PhoneReceipt } from "@helios/shared/phone"
import { clearFiles, discardDraftFile, draftFiles, localFiles, removeFiles, saveFiles } from "./attachments"
import { HubError } from "./api"
import { outboxRows, type OutboxCommand, type OutboxEntry } from "./storage"
import type { DraftAttachment, Withdrawn } from "./types"

const maxRetryMs = 16_000

export type Message = OutboxEntry & { command: Extract<OutboxCommand, { kind: "send" | "start" }> }
export const isMessage = (entry: OutboxEntry): entry is Message => entry.command.kind === "send" || entry.command.kind === "start"

type OutboxEvents = {
  changed(chatId: string): void
  /** The hub accepted the command. Called before the entry leaves the outbox. */
  accepted(command: OutboxCommand): void
  isLive(): boolean
  post(command: OutboxCommand): Promise<PhoneReceipt>
  upload(file: DraftAttachment): Promise<ChatAttachment>
}

/**
 * Commands saved on the phone until the hub confirms them. Each chat delivers in order, one at a time, and a slow chat
 * never holds another. A retry repeats the same command ID, which the hub acts on once.
 */
export class Outbox {
  private entries = outboxRows.load()
  private delivering = new Set<string>()
  private wakeups = new Set<() => void>()
  private events: OutboxEvents

  constructor(events: OutboxEvents) {
    this.events = events
    for (const entry of this.entries) {
      if (entry.files && !entry.copyFailed) entry.files = localFiles(entry.command.id, entry.files)
    }
  }

  get busy() { return this.entries.some(entry => !entry.failed) }
  get chatIds() { return new Set(this.entries.map(entry => entry.command.chatId)) }
  for(chatId: string) { return this.entries.filter(entry => entry.command.chatId === chatId) }

  add(command: OutboxCommand, files?: DraftAttachment[]) {
    // Only the latest pin, completion or read state of a chat matters.
    if (command.kind !== "send" && command.kind !== "start") {
      for (const old of this.for(command.chatId)) if (old.command.kind === command.kind) this.drop(old.command.id)
    }
    const entry: OutboxEntry = { command }
    if (files?.length) {
      try { entry.files = saveFiles(command.id, files) }
      catch {
        // Keep the picker URIs editable if the phone couldn't make durable copies.
        entry.files = files
        entry.copyFailed = true
        entry.failed = "Couldn’t save attachments. Check phone storage or choose the files again."
      }
    }
    outboxRows.add(entry)
    if (!entry.copyFailed) files?.forEach(discardDraftFile)
    this.entries = [...this.entries, entry]
    this.events.changed(command.chatId)
    void this.deliver(command.chatId)
  }

  /** Upload failures have no command receipt. A final refusal requires editing the message. */
  retry(id: string) {
    const failed = this.entries.find(entry => entry.command.id === id && entry.failed)
    if (!failed || failed.attempted || failed.copyFailed) return
    const entry = { ...failed, failed: undefined }
    this.replace(id, entry)
    void this.deliver(entry.command.chatId)
  }

  withdraw(id: string): Withdrawn | undefined {
    const entry = this.entries.find(item => item.command.id === id)
    if (!entry || !isMessage(entry) || entry.uncertain || (entry.attempted && !entry.failed)) return
    const { kind, chatId } = entry.command
    const newChat = kind === "start"
    // Later messages have no chat to go to once its first one is withdrawn.
    const messages = newChat ? this.for(chatId).filter(isMessage) : [entry]
    const prompts = messages.map(item => item.command.prompt).filter(Boolean)
    const attachments = messages.flatMap(item => {
      if (!item.files) return []
      return item.copyFailed ? item.files : draftFiles(item.files)
    })
    if (newChat) this.removeChat(chatId)
    else this.drop(id)
    this.events.changed(chatId)
    return { prompt: prompts.join("\n\n"), newChat, attachments: attachments.length ? attachments : undefined }
  }

  removeChat(chatId: string) {
    for (const entry of this.for(chatId)) this.drop(entry.command.id)
  }

  clear() { this.entries = []; clearFiles() }

  /** Delivers everything waiting, without sitting out a retry delay. */
  wake() {
    for (const wake of this.wakeups) wake()
    for (const chatId of this.chatIds) void this.deliver(chatId)
  }

  private async deliver(chatId: string) {
    if (this.delivering.has(chatId)) return
    this.delivering.add(chatId)
    let attempt = 0
    try {
      while (this.events.isLive()) {
        const entries = this.for(chatId)
        let entry = entries.find(item => !item.failed)
        // Nothing can follow a chat the hub refused to create.
        if (!entry || entries.some(item => item.failed && item.command.kind === "start")) return
        if (entry.command.kind === "start" && entry.command.parentId &&
            this.for(entry.command.parentId).some(item => item.command.kind === "start")) return
        try {
          // Save each upload receipt before posting. A restart resumes at the
          // first missing file, or repeats exactly the same command.
          if (isMessage(entry) && entry.files?.length && !entry.attempted) {
            const { command, files } = entry
            const attachments = [...(command.attachments ?? [])]
            for (const file of files.slice(attachments.length)) {
              attachments.push(await this.events.upload(file))
              if (!this.entries.includes(entry)) break
              entry = { ...entry, command: { ...command, attachments: [...attachments] } }
              this.replace(command.id, entry)
              if (!this.events.isLive()) break
            }
            if (!this.entries.includes(entry) || !this.events.isLive()) continue
          }
          const { command } = entry
          if (!entry.attempted) {
            entry = { ...entry, attempted: true }
            this.replace(command.id, entry)
          }
          const receipt = await this.events.post(command)
          if (!this.entries.includes(entry)) continue
          attempt = 0
          if (receipt.state === "accepted") {
            this.events.accepted(command)
            this.drop(command.id)
            this.events.changed(chatId)
            if (command.kind === "start") {
              for (const { command: child } of this.entries) {
                if (child.kind === "start" && child.parentId === chatId) void this.deliver(child.chatId)
              }
            }
          } else this.fail(entry, receipt.reason, receipt.state === "uncertain")
        } catch (error) {
          if (!this.entries.includes(entry)) continue
          if (error instanceof HubError && !error.temporary) {
            // A removed phone keeps its messages, in case it is paired again.
            if (error.status === 401) return
            this.fail(entry, error.message)
            continue
          }
          await this.pause(Math.min(1_000 * 2 ** attempt++, maxRetryMs))
        }
      }
    } finally {
      this.delivering.delete(chatId)
    }
  }

  private pause(ms: number) {
    return new Promise<void>(resolve => {
      const done = () => {
        clearTimeout(timer)
        this.wakeups.delete(done)
        resolve()
      }
      const timer = setTimeout(done, ms)
      this.wakeups.add(done)
    })
  }

  private fail(entry: OutboxEntry, reason: string, uncertain = false) {
    const { command } = entry
    // A refused pin or read state has nothing to fix, so the row returns to what the hub says.
    if (command.kind === "send" || command.kind === "start") this.replace(command.id, { ...entry, uncertain, failed: reason })
    else {
      this.drop(command.id)
      this.events.changed(command.chatId)
    }
  }

  private replace(id: string, entry: OutboxEntry) {
    if (!this.entries.some(item => item.command.id === id)) return
    outboxRows.update(id, entry)
    this.entries = this.entries.map(item => item.command.id === id ? entry : item)
    this.events.changed(entry.command.chatId)
  }

  private drop(id: string) {
    const entry = this.entries.find(item => item.command.id === id)
    outboxRows.remove(id)
    this.entries = this.entries.filter(entry => entry.command.id !== id)
    if (entry?.files) removeFiles(id)
  }
}
