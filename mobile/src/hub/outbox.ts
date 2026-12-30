import type { PhoneReceipt } from "@helios/shared/phone"
import { HubError } from "./api"
import { outboxRows, type OutboxCommand, type OutboxEntry } from "./storage"
import type { Withdrawn } from "./types"

const maxRetryMs = 16_000

export type Message = OutboxEntry & { command: Extract<OutboxCommand, { kind: "send" | "start" }> }
export const isMessage = (entry: OutboxEntry): entry is Message => entry.command.kind === "send" || entry.command.kind === "start"

type OutboxEvents = {
  changed(chatId: string): void
  /** The hub accepted the command. Called before the entry leaves the outbox. */
  accepted(command: OutboxCommand): void
  isLive(): boolean
  post(command: OutboxCommand): Promise<PhoneReceipt>
  newId(): string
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
  }

  get busy() { return this.entries.some(entry => !entry.failed) }
  get chatIds() { return new Set(this.entries.map(entry => entry.command.chatId)) }
  for(chatId: string) { return this.entries.filter(entry => entry.command.chatId === chatId) }

  add(command: OutboxCommand) {
    // Only the latest pin, completion or read state of a chat matters.
    if (command.kind !== "send" && command.kind !== "start") {
      for (const old of this.for(command.chatId)) if (old.command.kind === command.kind) this.drop(old.command.id)
    }
    const entry: OutboxEntry = { command }
    outboxRows.add(entry)
    this.entries = [...this.entries, entry]
    this.events.changed(command.chatId)
    void this.deliver(command.chatId)
  }

  /** Sends a failed message as a new request, because its old ID already has a final answer. */
  retry(id: string) {
    const failed = this.entries.find(entry => entry.command.id === id && entry.failed)
    if (!failed) return
    const entry: OutboxEntry = { command: { ...failed.command, id: this.events.newId() } }
    this.replace(id, entry)
    void this.deliver(entry.command.chatId)
  }

  withdraw(id: string): Withdrawn | undefined {
    const entry = this.entries.find(item => item.command.id === id)
    if (!entry || !isMessage(entry) || (entry.attempted && !entry.failed)) return
    const { kind, chatId, prompt } = entry.command
    const newChat = kind === "start"
    // Later messages have no chat to go to once its first one is withdrawn.
    const prompts = newChat ? this.for(chatId).filter(isMessage).map(item => item.command.prompt) : [prompt]
    if (newChat) this.removeChat(chatId)
    else this.drop(id)
    this.events.changed(chatId)
    return { prompt: prompts.join("\n\n"), newChat }
  }

  removeChat(chatId: string) {
    for (const entry of this.for(chatId)) this.drop(entry.command.id)
  }

  clear() { this.entries = [] }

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
        const entry = entries.find(item => !item.failed)
        // Nothing can follow a chat the hub refused to create.
        if (!entry || entries.some(item => item.failed && item.command.kind === "start")) return
        const { command } = entry
        if (!entry.attempted) this.replace(command.id, { command, attempted: true })
        try {
          const receipt = await this.events.post(command)
          attempt = 0
          if (receipt.state === "accepted") {
            this.events.accepted(command)
            this.drop(command.id)
            this.events.changed(chatId)
          } else this.fail(command, receipt.reason)
        } catch (error) {
          if (error instanceof HubError && !error.temporary) {
            // A removed phone keeps its messages, in case it is paired again.
            if (error.status === 401) return
            this.fail(command, error.message)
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

  private fail(command: OutboxCommand, reason: string) {
    // A refused pin or read state has nothing to fix, so the row returns to what the hub says.
    if (command.kind === "send" || command.kind === "start") this.replace(command.id, { command, attempted: true, failed: reason })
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
    outboxRows.remove(id)
    this.entries = this.entries.filter(entry => entry.command.id !== id)
  }
}
