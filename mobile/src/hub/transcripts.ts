import { visibleConversationTurns } from "@helios/shared/conversationHistory"
import type { SavedTurn } from "@helios/shared/hub"
import type { PhoneDelegation, PhoneServerMessage, PhoneTurnPage } from "@helios/shared/phone"
import { recordedModelName } from "@helios/shared/recordedModel"
import { RunStream } from "@helios/shared/runDelta"
import { activeRun, type Approval, type QueuedRun, type RunState } from "@helios/shared/runtime"
import { cache } from "./storage"
import type { ChatTurn } from "./types"

export const pageSize = 20
/** A larger transcript keeps fewer turns on the phone, so opening a chat stays instant. */
const savedCharacters = 1_000_000

const views = new WeakMap<SavedTurn, { state: RunState; view: ChatTurn }>()

function settledState(turn: SavedTurn): RunState {
  return turn.runState ?? (turn.stopped ? "interrupted" : turn.error ? "failed" : "completed")
}

function viewTurn(turn: SavedTurn, state: RunState = settledState(turn)): ChatTurn {
  const known = views.get(turn)
  if (known?.state === state) return known.view
  const view: ChatTurn = {
    userPrompt: !turn.senderName && !turn.continuationOf && Boolean(turn.prompt.trim() || turn.attachments?.length),
    id: turn.id, prompt: turn.prompt, providerKind: turn.providerKind, agent: turn.participantName,
    modelId: turn.modelId, model: recordedModelName(turn.modelId), reasoningEffort: turn.reasoningEffort,
    handoffFrom: turn.handoffFrom, skillNames: turn.skillNames, images: turn.images, attachments: turn.attachments, media: turn.media,
    state, startedAt: turn.startedAt ?? 0, finishedAt: turn.finishedAt, error: turn.error, parts: turn.parts, files: turn.fileChanges ?? [],
  }
  views.set(turn, { state, view })
  return view
}

type Saved = Pick<PhoneTurnPage, "before"> & { turns: SavedTurn[] }

/** One chat's transcript: saved turns, loaded pages and the live run, merged by turn ID. */
export class Transcript {
  canReplace = false
  approvals: Approval[] = []
  delegations: PhoneDelegation[] = []
  queued: QueuedRun[] = []
  loadingEarlier = false
  before: string | null = null
  private turns: SavedTurn[] = []
  /** False until there is a saved copy or a page, since live turns alone are not the whole chat. */
  private loaded = false
  /** Turns received live on the current connection. They are at least as new as any page. */
  private live = new Map<string, RunState>()
  private stream?: RunStream
  private visible?: ChatTurn[]
  private unsaved = false
  readonly chatId: string

  constructor(chatId: string) {
    this.chatId = chatId
    const saved = cache.load<Saved>(`chat:${chatId}`)
    if (saved) {
      this.loaded = true
      this.turns = saved.turns
      this.before = saved.before
    }
  }

  get views(): ChatTurn[] | undefined {
    if (!this.loaded) return
    return this.visible ??= visibleConversationTurns(this.turns, this.before !== null).map(turn => viewTurn(turn, this.live.get(turn.id) ?? settledState(turn)))
  }

  has(turnId: string) { return this.turns.some(turn => turn.id === turnId) }

  /** Nothing is saved on the hub yet for a chat this phone is still creating. */
  startEmpty() { this.loaded = true }

  /** Called before following again. What arrived on the last connection may be out of date. */
  restart() {
    this.canReplace = false
    this.stream = undefined
    this.live.clear()
  }

  mergeLatest({ turns, before }: PhoneTurnPage) {
    const current = this.turns
    const known = new Map(current.map(turn => [turn.id, turn]))
    const page = turns.map(turn => {
      const old = known.get(turn.id)
      // Unchanged turns keep their identity, so a reconnect does not draw the transcript again.
      return old && (this.live.has(turn.id) || JSON.stringify(old) === JSON.stringify(turn)) ? old : turn
    })
    const ids = new Set(page.map(turn => turn.id))
    const overlap = page.length ? current.findIndex(turn => ids.has(turn.id)) : -1
    // Pages hold settled turns only, so an active turn stays until its live frame arrives.
    // Without an overlap the phone missed more than a page. Those older turns load again on demand.
    if (overlap <= 0) this.before = before
    this.loaded = true
    this.change([...current.slice(0, Math.max(overlap, 0)), ...page, ...current.filter(turn => !ids.has(turn.id) && (this.live.has(turn.id) || (turn.runState && activeRun(turn.runState))))])
  }

  mergeEarlier({ turns, before }: PhoneTurnPage) {
    const known = new Set(this.turns.map(turn => turn.id))
    this.before = before
    this.change([...turns.filter(turn => !known.has(turn.id)), ...this.turns])
  }

  /** Applies a live frame. False means a frame is missing and the chat must be followed again. */
  read({ frame, canReplace, runs, approvals, queued, delegations }: Extract<PhoneServerMessage, { type: "chat" }>): boolean {
    if (frame === 1) {
      this.stream = new RunStream()
      this.live.clear()
    }
    this.canReplace = false
    // Frames from before the latest follow can still be in flight.
    if (!this.stream) return true
    let updates
    try { updates = this.stream.read(runs, frame) } catch {
      this.stream = undefined
      return false
    }
    this.canReplace = canReplace === true
    this.approvals = approvals
    this.queued = queued
    if (delegations !== undefined) this.delegations = delegations
    if (updates.length) {
      const turns = [...this.turns]
      for (const { turn, state } of updates) {
        if (!turn) continue
        this.live.set(turn.id, state)
        const index = turns.findLastIndex(item => item.id === turn.id)
        if (index >= 0) turns[index] = turn
        else turns.push(turn)
      }
      this.change(turns)
    }
    return true
  }

  save() {
    if (!this.unsaved || !this.loaded) return
    this.unsaved = false
    // A running state is only true while connected, so it is saved with the turn for the next offline read.
    let turns = this.turns.slice(-pageSize * 2).map(turn => this.live.has(turn.id) ? { ...turn, runState: this.live.get(turn.id) } : turn)
    let value = JSON.stringify(turns)
    while (value.length > savedCharacters && turns.length > 1) {
      turns = turns.slice(Math.ceil(turns.length / 2))
      value = JSON.stringify(turns)
    }
    if (value.length > savedCharacters) return
    const before = turns.length < this.turns.length ? turns[0].id : this.before
    cache.save(`chat:${this.chatId}`, `{"turns":${value},"before":${JSON.stringify(before)}}`)
  }

  private change(turns: SavedTurn[]) {
    this.turns = turns
    this.visible = undefined
    this.unsaved = true
  }
}
