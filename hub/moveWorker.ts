import { createHash } from "node:crypto"
import { mkdirSync, rmSync } from "node:fs"
import { pipeline } from "node:stream/promises"
import { open, rm } from "node:fs/promises"
import { join } from "node:path"
import { moveId, moveLimit } from "../src/shared/chatMove.ts"
import { captureSource, inspectUnpacked, knownCommits, inspectSource, sharesHistory, bundleStamp, unpackBundle, type Bundle, type BundleReceipt, type Unpacked } from "./chatTransfer.ts"
import { WorktreePreparationRejected } from "./gitWorktree.ts"
import type { Runtime } from "./runtime.ts"
import type { Store } from "./store.ts"

export type MoveCommand =
  | { command: "moveKnown" }
  | { command: "moveShared"; known: string[] }
  | { command: "moveSnapshot"; id: string; known: string[] }
  | { command: "moveDiscard"; id: string }
  | { command: "moveUnpack"; id: string; workerId: string; bundle: Bundle }
  | { command: "moveSettle"; id: string; workerId: string; bundle: Pick<Bundle, "base" | "snapshot"> }
/** What the destination's receipt says about a move. `absent` also cancels it, so a late request cannot create anything. */
export type MoveOutcome = { state: "created"; result: Unpacked } | { state: "absent"; reason?: string } | { state: "incomplete"; directory: string }
type Receipt = Unpacked | { inspected: true; reason?: string; incomplete?: string }

/** Runs one computer's side of a move. DeviceService holds the checkout lock and calls it on the hub and on each device. */
export class MoveWorker {
  private store: Store
  private runtime: Runtime
  private bundles: string
  private received = new Map<string, BundleReceipt>()
  private worktrees: string
  constructor(store: Store, runtime: Runtime, directory: string) {
    this.store = store; this.runtime = runtime
    this.bundles = join(directory, "moves")
    // Settings → Worktrees looks for chat worktrees here on the hub, and device cleanup accepts only `contributors`.
    this.worktrees = join(directory, process.env.HELIOS_DEVICE === "1" ? "contributors" : "worktrees")
    // A restart ends every transfer, so staged bundles are never used again.
    rmSync(this.bundles, { recursive: true, force: true })
  }
  bundle(id: string) {
    if (typeof id !== "string" || !moveId.test(id)) throw new Error("Invalid move")
    mkdirSync(this.bundles, { recursive: true, mode: 0o700 })
    return join(this.bundles, id + ".bundle")
  }
  /** Stage once. Unpack checks the digest before importing any objects into Git. */
  async receive(id: string, size: number, stream: AsyncIterable<Uint8Array>) {
    if (!Number.isSafeInteger(size) || size <= 0 || size > moveLimit) throw new Error("Invalid transfer size")
    const path = this.bundle(id)
    const file = await open(path, "wx", 0o600)
    const hash = createHash("sha256")
    let received = 0
    try {
      await pipeline(stream, async function* (chunks) {
        for await (const chunk of chunks) {
          received += chunk.length
          if (received > size) throw new Error("The transfer was larger than expected.")
          hash.update(chunk)
          yield chunk
        }
      }, file.createWriteStream())
      if (received !== size) throw new Error("The transfer was interrupted.")
      // Bound receipts for abandoned uploads. A cache miss just rehashes the file.
      if (this.received.size >= 64) this.received.delete(this.received.keys().next().value!)
      this.received.set(id, { size, sha256: hash.digest("hex"), stamp: await bundleStamp(path) })
      return { size }
    } catch (error) {
      await rm(path, { force: true })
      throw error
    } finally { await file.close() }
  }
  async run(input: MoveCommand, directory: string): Promise<unknown> {
    switch (input.command) {
      case "moveKnown": return { commits: await knownCommits(directory) }
      case "moveShared": return sharesHistory(directory, input.known)
      case "moveSnapshot": {
        if (this.runtime.workspaceActive(directory, false, "local")) throw new Error("Wait for other work in the source folder to finish.")
        const path = this.bundle(input.id)
        try { return await captureSource(input.id, await inspectSource(directory, input.known), path) }
        catch (error) { await rm(path, { force: true }); throw error }
      }
      case "moveDiscard": await rm(this.bundle(input.id), { force: true }); return {}
      case "moveUnpack": return this.unpack(input, directory)
      case "moveSettle": return this.settle(input, directory)
      default: throw new Error("Invalid device workspace command")
    }
  }
  private receipt(id: string) {
    const row = this.store.db.prepare("SELECT digest,result FROM device_operations WHERE id=?").get(id)
    return row && { digest: String(row.digest), result: row.result ? JSON.parse(String(row.result)) as Receipt : undefined }
  }
  private save(id: string, result: Receipt) { this.store.db.prepare("UPDATE device_operations SET result=? WHERE id=?").run(JSON.stringify(result), id) }

  private async unpack(input: Extract<MoveCommand, { command: "moveUnpack" }>, directory: string) {
    const path = this.bundle(input.id)
    const digest = createHash("sha256").update(JSON.stringify([directory, input])).digest("hex")
    const old = this.receipt(input.id)
    if (old) {
      if (old.result && "inspected" in old.result) throw new WorktreePreparationRejected(old.result.reason ?? "This move was already settled. It will not be repeated.")
      if (old.digest !== digest) throw new Error("Workspace command identity reused")
      if (!old.result) throw new Error("The outcome of this move is unknown. Check it before moving the chat again.")
      return old.result
    }
    try {
      if (this.store.db.prepare("SELECT 1 FROM device_operations WHERE directory=? AND result IS NULL").get(directory)) {
        throw new WorktreePreparationRejected("Resolve the uncertain workspace operation in the destination folder first.")
      }
      const result = await unpackBundle(directory, this.worktrees, input.workerId, path, input.bundle, () => {
        this.store.db.prepare("INSERT INTO device_operations VALUES (?,?,?,NULL)").run(input.id, directory, digest)
      }, this.received.get(input.id))
      this.save(input.id, result)
      return result
    } catch (error) {
      if (error instanceof WorktreePreparationRejected) this.save(input.id, { inspected: true, reason: error.message })
      throw error
    } finally { this.received.delete(input.id); await rm(path, { force: true }) }
  }
  private async settle({ id, workerId, bundle }: Extract<MoveCommand, { command: "moveSettle" }>, directory: string): Promise<MoveOutcome> {
    this.received.delete(id)
    await rm(this.bundle(id), { force: true })
    if (!/^chat-[\w-]{1,80}$/.test(workerId)) throw new Error("Invalid move")
    let result = this.receipt(id)?.result
    if (!result) {
      const found = await inspectUnpacked(this.worktrees, workerId, bundle)
      result = "workspace" in found ? found : "incomplete" in found ? { inspected: true, incomplete: found.incomplete } : { inspected: true }
      this.store.db.prepare("INSERT INTO device_operations VALUES (?,?,'',?) ON CONFLICT(id) DO UPDATE SET result=excluded.result WHERE device_operations.result IS NULL")
        .run(id, directory, JSON.stringify(result))
    }
    if (!("inspected" in result)) return { state: "created", result }
    return result.incomplete ? { state: "incomplete", directory: result.incomplete } : { state: "absent", reason: result.reason }
  }
}
