// Images and videos an agent chose to attach to its reply. The run's computer reads and checks the file; the
// coordinating hub keeps its own copy, so a removed worktree or disconnected device cannot break the reply.
import { constants, existsSync } from "node:fs"
import { open, readlink, realpath, type FileHandle } from "node:fs/promises"
import { basename, resolve } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { sanitizeAttachmentName } from "../src/shared/chatImages.ts"
import { workspaceFile } from "./workspaceApproval.ts"
import { replyCaptionLength, replyMediaBytes, replyMediaLimit, replyMediaMimeType, validateReplyMedia, type ReplyMedia } from "../src/shared/replyMedia.ts"
import type { Devices } from "./devices.ts"
import type { StoredRun } from "./orchestrationStore.ts"
import type { Runtime } from "./runtime.ts"
import type { Store } from "./store.ts"

type Receipt = { state: "completed"; attached: Omit<ReplyMedia, "hash">[] } | { state: "running"; note: string }
const running: Receipt = { state: "running", note: "Still copying. Repeat the same call to check. Finished files appear beneath this reply." }

// macOS refuses a symlink anywhere in the path while opening. Node has no name for this flag.
const O_NOFOLLOW_ANY = 0x20000000
const noSymlinks = process.platform === "darwin" ? O_NOFOLLOW_ANY : constants.O_NOFOLLOW

/** Opens the exact path that was checked, so a folder swapped for a symlink after the check cannot lead outside the workspace. */
async function openChecked(path: string): Promise<FileHandle> {
  const file = await open(path, constants.O_RDONLY | noSymlinks | constants.O_NONBLOCK)
  try {
    // Linux reports where the opened file really is.
    if (process.platform !== "darwin" && await readlink(`/proc/self/fd/${file.fd}`) !== path) throw new Error("The file moved while it was being opened.")
    return file
  } catch (error) { await file.close(); throw error }
}

export class ReplyMediaFiles {
  private store: Store
  private runtime: Runtime
  private devices: Devices
  private jobs = new Map<string, Promise<ReplyMedia[]>>()
  constructor(store: Store, runtime: Runtime, devices: Devices) {
    this.store = store; this.runtime = runtime; this.devices = devices
  }

  /**
   * Handles the tool call on the computer running the agent. `relay` hands the checked files to the coordinating hub
   * when that is another computer. Files are identified by content, so repeating a call never duplicates them.
   */
  attach(run: StoredRun, input: unknown, relay?: (media: ReplyMedia[]) => Promise<unknown>) {
    if (run.state !== "running" || run.stopRequested) throw new Error("The requesting turn is no longer active")
    return this.once(run, input, 20_000, async () => {
      const media = await this.capture(run, input)
      if (!relay) return this.record(run, media)
      while ((await relay(media) as Receipt).state === "running") await delay(1000)
      return media
    })
  }

  /** Copies files a device already checked into this hub. The device sync is serial, so this answers quickly and is asked again. */
  receive(run: StoredRun, input: unknown) {
    const media = (input as { media?: unknown } | undefined)?.media
    validateReplyMedia(media)
    const hostId = run.runtimeHostId
    if (!hostId) throw new Error("Only a connected device can hand over reply media")
    return this.once(run, input, 250, async () => {
      for (const file of media) {
        if (existsSync(this.store.artifactPath(file.hash))) continue
        const saved = await this.store.putArtifactStream(await this.devices.artifact(hostId, file.hash), file.size)
        if (saved.size !== file.size || saved.hash !== file.hash) throw new Error(`${file.name} changed while it was being copied from the device.`)
      }
      return this.record(run, media)
    })
  }

  private async once(run: StoredRun, input: unknown, wait: number, work: () => Promise<ReplyMedia[]>): Promise<Receipt> {
    const key = JSON.stringify([run.id, input])
    let job = this.jobs.get(key)
    if (!job) {
      job = work()
      this.jobs.set(key, job)
      // Keep a slow copy's result (including errors) until the bridge's next poll.
      const expire = () => setTimeout(() => {
        if (this.jobs.get(key) === job) this.jobs.delete(key)
      }, 30_000).unref()
      void job.then(expire, expire)
    }
    const media = await Promise.race([job, delay(wait, undefined, { ref: false })]).catch(error => {
      this.jobs.delete(key)
      throw error
    })
    if (!media) return running
    this.jobs.delete(key)
    return { state: "completed", attached: media.map(({ hash: _hash, ...file }) => file) }
  }

  private record(run: StoredRun, media: ReplyMedia[]) {
    this.runtime.attachMedia(run.id, media)
    return media
  }

  private async capture(run: StoredRun, input: unknown) {
    const files = (input as { files?: unknown } | undefined)?.files
    if (!Array.isArray(files) || !files.length || files.length > replyMediaLimit) throw new Error(`Choose 1 to ${replyMediaLimit} files.`)
    if (run.hostId) throw new Error("Attaching files needs an agent account on the computer where this turn runs.")
    const directory = run.executionDirectory ?? run.request.directory
    const roots = run.workspaceRoots ?? [directory]
    const media: ReplyMedia[] = []
    for (const file of files as ({ path?: unknown; caption?: unknown } | null)[]) {
      const path = file?.path, caption = file?.caption
      if (typeof path !== "string" || !path || path.length > 4096 || path.includes("\0")) throw new Error("Each file needs a path.")
      if (caption !== undefined && typeof caption !== "string") throw new Error("Use text for a caption.")
      media.push(await this.save(path, resolve(directory, path), roots, caption?.replace(/\s+/g, " ").trim().slice(0, replyCaptionLength)))
    }
    return media
  }

  private async save(label: string, path: string, roots: string[], caption?: string): Promise<ReplyMedia> {
    const physical = await realpath(path).catch(() => { throw new Error(`${label} was not found on this computer.`) })
    if (!workspaceFile(physical, roots, false)) throw new Error(`Choose a regular file in this turn's workspace. Copy ${label} there first if needed.`)
    const file = await openChecked(physical).catch(() => { throw new Error(`${label} changed while it was being opened. Try again.`) })
    try {
      const stat = await file.stat()
      if (!stat.isFile() || stat.nlink !== 1) throw new Error(`${label} must be a regular file without hard links.`)
      const head = Buffer.alloc(64)
      const { bytesRead } = await file.read(head, 0, head.length, 0)
      const mimeType = replyMediaMimeType(head.subarray(0, bytesRead))
      if (!mimeType) throw new Error(`${label} is not a supported image (PNG, JPEG, GIF, WebP) or video (MP4, MOV, WebM).`)
      const limit = replyMediaBytes(mimeType)
      if (stat.size > limit) throw new Error(`${label} is larger than the ${limit / 1024 / 1024} MiB limit for this type.`)
      const { hash, size } = await this.store.putArtifactStream(file.createReadStream({ start: 0, autoClose: false }), limit)
      if (size !== stat.size || (await file.stat()).mtimeMs !== stat.mtimeMs) throw new Error(`${label} changed while it was being copied. Finish writing it first.`)
      return { hash, name: sanitizeAttachmentName(basename(path)), mimeType, size, ...(caption && { caption }) }
    } finally { await file.close() }
  }
}
