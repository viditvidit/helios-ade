import { createHash, randomUUID } from "node:crypto"
import * as fs from "node:fs"
import { rm } from "node:fs/promises"
import { modelRunsOn } from "../src/shared/devices.ts"
import { moveLimit, moveRunning, moveSize, type ChatMoveReview, type ChatMoveView, type MoveNeedsCheckout, type SourceReview } from "../src/shared/chatMove.ts"
import { activeRun } from "../src/shared/runtime.ts"
import type { Bundle, Unpacked } from "./chatTransfer.ts"
import type { ChatWorktrees } from "./chatWorktrees.ts"
import type { Devices } from "./devices.ts"
import type { DeviceService } from "./deviceService.ts"
import { WorktreePreparationRejected } from "./gitWorktree.ts"
import type { Hosts } from "./hosts.ts"
import type { MoveCommand, MoveOutcome } from "./moveWorker.ts"
import type { Runtime } from "./runtime.ts"
import type { Store } from "./store.ts"

type Place = { computerId: string; directory: string }
/** `workerId` names the new worktree. Each transfer gets its own, so no attempt can meet an earlier one's folder. */
export type Transfer = { id: string; workerId: string; source: Place; destination: Place }
type Reviewed = Transfer & { projectId: string; threadId: string; upload?: boolean; known: string[]; review: SourceReview }
type Move = ChatMoveView & Transfer & { bundle?: Bundle }

const transferTimeout = 600_000
const message = (error: unknown) => error instanceof Error ? error.message : String(error)
class UnknownOutcome extends Error {}

/** Moves an idle chat and its code to another computer. Only a user's request from the desktop starts one. */
export class ChatMoves {
  private store: Store
  private runtime: Runtime
  private hosts: Hosts
  private devices: Devices
  private service: DeviceService
  private worktrees: ChatWorktrees
  private reviews = new Map<string, Reviewed>()
  private otherWork: (threadId: string) => boolean
  private environmentNames: (place: Place) => Promise<string[]>

  constructor(store: Store, runtime: Runtime, hosts: Hosts, devices: Devices, service: DeviceService, worktrees: ChatWorktrees, environmentNames: (place: Place) => Promise<string[]>) {
    this.store = store; this.runtime = runtime; this.hosts = hosts; this.devices = devices; this.service = service; this.worktrees = worktrees; this.environmentNames = environmentNames
    store.db.exec("CREATE TABLE IF NOT EXISTS chat_moves(id TEXT PRIMARY KEY,thread_id TEXT NOT NULL,data TEXT NOT NULL)")
    const busy = this.otherWork = store.threadBusy
    store.threadBusy = id => busy(id) || this.rows(id).some(move => moveRunning(move.state) || move.state === "uncertain")
    runtime.chatMoving = id => this.rows(id).some(move => moveRunning(move.state))
    runtime.chatMoves = () => this.view()
    for (const move of this.rows()) {
      if (!moveRunning(move.state)) continue
      // Only unpacking can have created something on the destination.
      this.save(move.state === "unpacking" ? { ...move, state: "uncertain", error: "Helios restarted during the move." }
        : { ...move, state: "failed", error: "Helios restarted during the transfer. The chat stayed on its original computer." })
    }
  }

  private rows(threadId?: string): Move[] {
    const rows = threadId === undefined ? this.store.db.prepare("SELECT m.data FROM chat_moves m JOIN threads t ON t.id=m.thread_id ORDER BY m.rowid").all()
      : this.store.db.prepare("SELECT data FROM chat_moves WHERE thread_id=? ORDER BY rowid").all(threadId)
    return rows.map(row => JSON.parse(String(row.data)))
  }
  private move(id: unknown) {
    const row = this.store.db.prepare("SELECT data FROM chat_moves WHERE id=?").get(String(id))
    if (!row) throw new Error("This move is no longer available.")
    return JSON.parse(String(row.data)) as Move
  }
  private save(move: Move) {
    this.store.db.prepare("INSERT INTO chat_moves VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data").run(move.id, move.threadId, JSON.stringify(move))
    this.runtime.touch()
    return move
  }
  view(): ChatMoveView[] {
    return this.rows().map(({ id, threadId, modelId, sourceId, destinationId, state, error, startedAt }) => ({ id, threadId, modelId, sourceId, destinationId, state, error, startedAt }))
  }

  /** Runs one step on the computer that owns the folder, under that folder's operation lock. */
  private async at<T>(place: Place, command: MoveCommand, timeout?: number): Promise<T> {
    const input = { ...command, directory: place.directory }
    if (place.computerId === "local") return await this.service.workspace(input) as T
    try { return await this.devices.call<T>(place.computerId, "/device/workspace", input, timeout) }
    catch (error) {
      if (message(error) === "Invalid device workspace command") throw new Error(`Update the Helios device runtime on ${this.name(place.computerId)} in Settings → Updates, then try again.`)
      throw error
    }
  }
  private name(computerId: string) { return computerId === "local" ? "this computer" : this.hosts.host(computerId).name }

  private requireIdle(threadId: string) {
    if (this.runtime.recordedRuns(threadId).some(run => activeRun(run.state))) throw new Error("Wait for this chat’s response to finish before moving it.")
    if (this.runtime.hasQueuedFollowUps(threadId)) throw new Error("Send or remove this chat’s queued messages before moving it.")
    if (this.otherWork(threadId)) throw new Error("Finish this chat’s delegated work and worktree setup before moving it.")
    const pending = this.rows(threadId).find(move => moveRunning(move.state) || move.state === "uncertain")
    if (pending) throw new Error(pending.state === "uncertain" ? "Check this chat’s previous move first." : "This chat is already moving.")
  }
  /** The checkout the chat last worked in. */
  private source(threadId: string, projectId: string): Place {
    const worktree = this.runtime.chatWorktree(threadId)
    if (worktree) {
      if (worktree.state !== "ready" || (worktree.computerId === "local" && this.runtime.removedTree(worktree.directory))) throw new Error("This chat’s worktree is unavailable. Check it in Settings → Worktrees.")
      return { computerId: worktree.computerId, directory: worktree.directory }
    }
    const run = this.runtime.recordedRuns(threadId).findLast(run => !run.assignmentId)
    if (!run) throw new Error("Send a message in this chat before moving it.")
    const place = { computerId: run.runtimeHostId ?? run.hostId ?? "local", directory: run.executionDirectory ?? run.request.directory }
    if (!this.store.projectFolders(projectId, place.computerId).includes(place.directory)) throw new Error("The folder this chat last used is no longer part of its project.")
    return place
  }

  async review(threadId: string, destinationId: string): Promise<ChatMoveReview | MoveNeedsCheckout> {
    const thread = this.store.db.prepare("SELECT project_id,data FROM threads WHERE id=?").get(String(threadId))
    if (!thread) throw new Error("Send a message in this chat before moving it.")
    if (JSON.parse(String(thread.data)).parentThreadId || this.runtime.delegatedWorkspace(threadId)) throw new Error("Side chats and delegated chats stay with their parent chat.")
    this.requireIdle(threadId)
    const projectId = String(thread.project_id)
    const source = this.source(threadId, projectId)
    if (source.computerId === destinationId) throw new Error("This chat already works on that computer.")
    for (const id of [source.computerId, destinationId]) {
      if (id === "local") continue
      if (this.devices.connection(id).status !== "connected") throw new Error(`${this.name(id)} is unavailable. Reconnect it in Settings → Devices.`)
      this.devices.requireCurrentCatalog(id)
    }
    const folders = this.store.projectFolders(projectId, destinationId)
    if (!folders.length) return { needsCheckout: true, reason: `This project has no folder on ${this.name(destinationId)} yet.` }
    for (const directory of folders) {
      const destination = { computerId: destinationId, directory }
      // A project can also register folders that are not Git repositories or have no commits.
      const history = await this.at<{ commits: string[]; upload?: boolean }>(destination, { command: "moveKnown" }).catch(error => {
        if (/not a Git repository|no commits yet/.test(message(error))) return undefined
        throw error
      })
      if (!history) continue
      const { commits: known, upload } = history
      const [review, names, present] = await Promise.all([
        this.at<SourceReview>(source, { command: "moveReview", known }, transferTimeout),
        this.environmentNames(source), this.environmentNames(destination),
      ])
      if (!review.shared) continue
      const id = `move-${randomUUID()}`
      const workerId = `chat-${createHash("sha256").update(id).digest("hex").slice(0, 10)}`
      // A slower review for another destination can finish later, so keep recent ones instead of one per chat.
      if (this.reviews.size >= 20) this.reviews.delete(this.reviews.keys().next().value!)
      // When the destination has HEAD, capture only needs that boundary, not thousands of commit IDs.
      const boundary = known.includes(review.base) ? [review.base] : known
      this.reviews.set(id, { id, projectId, threadId, workerId, source, destination, known: boundary, review, upload })
      return { id, threadId, source: { ...source, branch: review.branch }, destination: { ...destination, branch: `helios/${workerId}` }, review,
        otherFolders: this.runtime.chatWorktree(threadId) ? [] : this.store.projectFolders(projectId, source.computerId).filter(folder => folder !== source.directory),
        missingEnvironment: names.filter(name => !present.includes(name)) }
    }
    return { needsCheckout: true, reason: `No folder of this project on ${this.name(destinationId)} shares Git history with ${source.directory}.` }
  }

  /** The desktop starts the transfer after checking the selected destination. */
  start(id: string, modelId: string, untracked: string[]) {
    const reviewed = this.reviews.get(id)
    if (!reviewed) {
      if (this.store.db.prepare("SELECT 1 FROM chat_moves WHERE id=?").get(String(id))) return
      throw new Error("Choose the computer again.")
    }
    const { threadId, source, destination, review } = reviewed
    if (!Array.isArray(untracked) || untracked.some(path => !review.untracked.some(file => file.path === path))) throw new Error("Choose untracked files from the review.")
    if (review.refusal) throw new Error(review.refusal)
    if (moveSize(review, untracked) > moveLimit) throw new Error(`The move exceeds ${moveLimit / 1024 / 1024} MB. Ignore large untracked files or push and fetch commits first.`)
    const account = [...this.runtime.accounts(), ...this.devices.accounts()].find(account => account.id === String(modelId).split("/")[0])
    if (!account || account.error || account.authRequired || !modelRunsOn(modelId, destination.computerId)) throw new Error("Choose a signed-in account and model on the destination computer.")
    this.requireIdle(threadId)
    // A folder can be unlinked while the computers compare their Git histories.
    this.store.threadFolder(threadId, destination.computerId, destination.directory)
    const current = this.source(threadId, reviewed.projectId)
    if (current.computerId !== source.computerId || current.directory !== source.directory) throw new Error("This chat changed checkouts. Choose the computer again.")
    this.reviews.delete(id)
    this.store.db.prepare("DELETE FROM chat_moves WHERE thread_id=?").run(threadId)
    const move = this.save({ id, threadId, modelId, workerId: reviewed.workerId, source, destination, sourceId: source.computerId, destinationId: destination.computerId, state: "capturing", startedAt: Date.now() })
    void this.run(move, reviewed, untracked)
  }

  private async run(move: Move, reviewed: Reviewed, untracked: string[]) {
    try {
      const bundle = await this.capture(reviewed, untracked, state => { move = this.save({ ...move, state }) })
      move = this.save({ ...move, state: "unpacking", bundle })
      this.switch(move, await this.unpack(move, bundle))
    } catch (error) {
      const uncertain = error instanceof UnknownOutcome
      this.save({ ...move, state: uncertain ? "uncertain" : "failed", error: message(error) })
      // One look at the receipt often settles a dropped connection. The transfer itself is never repeated.
      if (uncertain) await this.check(move.id).catch(() => { /* The user can check again when the computer is reachable. */ })
    }
  }

  /** Captures the source and stages the bundle on the destination. Nothing exists there yet, so a failure needs no cleanup by the user. */
  private async capture(transfer: Reviewed, untracked: string[], progress: (state: "sending") => void): Promise<Bundle> {
    const { id, source, destination, review, known, upload } = transfer
    const staged = this.service.moves.bundle(id)
    try {
      const bundle = await this.at<Bundle>(source, { command: "moveCapture", id, review, known, untracked }, transferTimeout)
      progress("sending")
      if (source.computerId !== "local") {
        const stream = await this.devices.download(source.computerId, `/device/moves/${id}`)
        await this.service.moves.receive(id, bundle.size, stream)
      }
      if (destination.computerId !== "local") {
        if (upload) await this.devices.call(destination.computerId, `/device/moves/${id}`, await fs.openAsBlob(staged), transferTimeout)
        // Older devices support downloads only. Select the transport before sending anything.
        else await this.hosts.call(destination.computerId, { command: "receiveMove", coordinatorId: this.store.hubId, id, size: bundle.size, sha256: bundle.sha256 }, fs.createReadStream(staged))
        await rm(staged, { force: true })
      }
      return bundle
    } catch (error) {
      await rm(staged, { force: true })
      throw error
    } finally {
      if (source.computerId !== "local") void this.at(source, { command: "moveDiscard", id }).catch(() => { /* The device clears staged files when it restarts. */ })
    }
  }

  /** Creates the verified worktree from a staged bundle. A rejection created nothing; any other failure has an unknown outcome. */
  async unpack({ id, workerId, destination }: Transfer, bundle: Bundle): Promise<Unpacked> {
    let result: Unpacked
    try { result = await this.at<Unpacked>(destination, { command: "moveUnpack", id, workerId, bundle }, transferTimeout) }
    catch (error) {
      if (error instanceof WorktreePreparationRejected) throw error
      throw new UnknownOutcome(message(error))
    }
    if (result.base !== bundle.base || result.snapshot !== bundle.snapshot) {
      throw new Error(`${this.name(destination.computerId)} created ${result.workspace} from a different commit. Update its Helios device runtime in Settings → Updates.`)
    }
    return result
  }

  private worktree({ threadId, destination, workerId }: Move, { workspace, base }: Pick<Unpacked, "workspace" | "base">) {
    return { threadId, computerId: destination.computerId, checkout: destination.directory, projectFolder: destination.directory, directory: workspace, branch: `helios/${workerId}`, base, workerId }
  }
  /** Points the chat at its new worktree, unless it went on working where it was. */
  private switch(move: Move, result: Unpacked) {
    const worktree = this.worktree(move, result)
    if (this.runtime.chatWorktree(move.threadId)?.directory !== worktree.directory) {
      const continued = this.runtime.recordedRuns(move.threadId).some(run => (run.turn.startedAt ?? 0) > move.startedAt) || this.runtime.hasQueuedFollowUps(move.threadId) || this.otherWork(move.threadId)
      if (continued) {
        this.worktrees.retain(worktree)
        this.save({ ...move, state: "failed", error: `This chat continued on ${this.name(move.sourceId)}, so it stayed there. The copy is in ${result.workspace} on ${this.name(move.destinationId)}.` })
        return
      }
    }
    this.store.transaction(() => {
      this.runtime.adoptChatWorktree(worktree)
      this.save({ ...move, state: "done", error: undefined })
    })
    this.runtime.setup?.begin(worktree)
  }

  /** Settles a move with an unknown outcome from the destination's own receipt. */
  async check(id: string) {
    const move = this.move(id)
    if (move.state !== "uncertain" || !move.bundle) throw new Error("This move does not need checking.")
    const { base, snapshot } = move.bundle
    const outcome = await this.at<MoveOutcome>(move.destination, { command: "moveSettle", id, workerId: move.workerId, bundle: { base, snapshot } }, transferTimeout)
    if (this.move(id).state !== "uncertain") return
    if (outcome.state === "created") return this.switch(move, outcome.result)
    if (outcome.state === "incomplete") this.worktrees.retain(this.worktree(move, { workspace: outcome.directory, base }))
    this.save({ ...move, state: "failed", error: outcome.state === "incomplete"
      ? `The move stopped partway, so the chat stayed on ${this.name(move.sourceId)}. Inspect the partial copy in ${outcome.directory} on ${this.name(move.destinationId)}.`
      : `Nothing was created on ${this.name(move.destinationId)}, so the chat stayed on ${this.name(move.sourceId)}.${outcome.reason ? ` ${outcome.reason}` : ""}` })
  }
  /** Clears a settled move once the desktop has shown it. */
  dismiss(id: string) {
    const move = this.move(id)
    if (move.state !== "done" && move.state !== "failed") throw new Error("Check this move before dismissing it.")
    this.store.db.prepare("DELETE FROM chat_moves WHERE id=?").run(id)
    this.runtime.touch()
  }
}
