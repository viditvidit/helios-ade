import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { lstat, mkdir, realpath, rename, rm } from "node:fs/promises"
import { homedir } from "node:os"
import { extname, join } from "node:path"
import { Transform, type Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import type { Hosts } from "./hosts.ts"
import { remoteFiles } from "./remotePackage.ts"
import { remoteRuntime } from "./remoteRuntime.ts"
import { interrupted, place, TransferReader, validManifest, type Manifest } from "./transfer.ts"

type Location = { hostId: string; directory: string }
const script = Object.values(remoteFiles(["hub/transfer.ts"]))[0] + "\nawait main()\n"
const reported = (stderr: string) => {
  try { return String((JSON.parse(stderr.slice(stderr.lastIndexOf('{"error"'))) as { error: string }).error) } catch { return }
}

/** Streams files between this computer and a device over SSH, without holding them in memory. */
export class DeviceTransfers {
  private active = new Map<string, { done: number; total?: number; cancel: () => void }>()
  private hosts: Hosts
  constructor(hosts: Hosts) { this.hosts = hosts }

  progress(id: string) { const entry = this.active.get(id); return { done: entry?.done, total: entry?.total } }
  cancel(id: string) { this.active.get(id)?.cancel(); return {} }

  private prepare(location: Location, input: Record<string, unknown>) {
    const host = this.hosts.host(location.hostId), ssh = this.hosts.ssh(host)
    const argument = Buffer.from(JSON.stringify({ ...input, directory: location.directory })).toString("base64")
    const command = remoteRuntime(host.node, ["--input-type=module", "-e", script, argument])
    return { args: ["-T", ...ssh.args, command], env: ssh.env }
  }
  private open({ args, env }: { args: string[]; env: NodeJS.ProcessEnv }) {
    const child = spawn("ssh", args, { env })
    let stderr = ""
    child.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-4096) })
    child.stdin.on("error", () => {})
    const closed = new Promise<number | null>(resolve => { child.once("error", () => resolve(null)); child.once("close", resolve) })
    return { child, closed, failure: () => reported(stderr) }
  }

  private async track<T>(id: unknown, cancel: () => void, work: (count: Transform) => Promise<T>) {
    if (typeof id !== "string" || !/^[-\w]{1,120}$/.test(id) || this.active.has(id)) throw new Error("Missing operation identity")
    const entry = { done: 0, cancel }
    this.active.set(id, entry)
    try { return await work(new Transform({ transform(chunk, _encoding, next) { entry.done += chunk.length; next(null, chunk) } })) }
    finally { this.active.delete(id) }
  }

  /** Files already at the destination, so the user can confirm replacing them. The body holds only the manifest. */
  async check(location: Location, path: string, body: Readable) {
    const { child, closed, failure } = this.open(this.prepare(location, { action: "upload", path, check: true }))
    let stdout = ""
    child.stdout.on("data", chunk => { stdout += chunk })
    await pipeline(body, child.stdin).catch(() => {})
    if (await closed !== 0) throw new Error(failure() ?? "Could not reach the device.")
    return (JSON.parse(stdout) as { result: string[] }).result
  }

  async upload(location: Location, input: { id: string; path: string; replace: boolean }, body: Readable, check: () => void) {
    const ssh = this.prepare(location, { action: "upload", ...input })
    await this.hosts.write(location, { ...input, command: "upload" } as { id: string }, async () => {
      const { child, closed, failure } = this.open(ssh)
      child.stdout.resume()
      return this.track(input.id, () => child.kill(), async count => {
        // The device moves files into place only after the last byte, so an unfinished stream has changed nothing.
        const delivered = await pipeline(body, count, child.stdin).then(() => true, () => { child.kill(); return false })
        if (await closed === 0) return { result: null }
        const error = failure()
        if (error && error !== interrupted) return { error }
        if (!delivered || error) return { error: "Upload stopped. No files were added." }
        return { uncertain: true, error: "The upload could not be confirmed. Check the folder, then review the operation in Settings → Devices." }
      })
    }, check)
    return {}
  }

  async download(location: Location, input: { id: string; path: string }) {
    const { child, closed, failure } = this.open(this.prepare(location, { action: "download", path: input.path }))
    child.stdin.end()
    const downloads = join(homedir(), "Downloads")
    const staging = join(downloads, `.helios-download-${randomUUID()}`)
    try {
      return await this.track(input.id, () => child.kill(), async count => {
        const reader = new TransferReader(child.stdout.pipe(count))
        let manifest: Manifest
        try {
          manifest = validManifest(await reader.manifest())
          if (!manifest.name) throw new Error("The device returned no file name.")
          this.active.get(input.id)!.total = manifest.files.reduce((sum, file) => sum + file.size, 0)
          await mkdir(downloads, { recursive: true })
          await mkdir(staging, { mode: 0o700 })
          await reader.save(manifest, staging)
          if (await closed !== 0) throw new Error(interrupted)
        } catch (error) {
          child.kill(); await closed
          throw new Error(failure() ?? ((error as NodeJS.ErrnoException).code === "ENOSPC" ? "There is not enough free disk space on this computer." : "Download stopped. Nothing was saved."), { cause: error })
        }
        const ready = join(staging, "ready")
        // A folder with no files still arrives as an empty folder.
        await mkdir(manifest.files[0]?.path === manifest.name ? ready : join(ready, manifest.name), { recursive: true })
        await place(await realpath(staging), await realpath(ready), manifest, staging, false)
        const extension = extname(manifest.name), stem = manifest.name.slice(0, manifest.name.length - extension.length)
        for (let n = 1; n < 1000; n++) {
          const name = n === 1 ? manifest.name : `${stem} ${n}${extension}`
          if (await lstat(join(downloads, name)).catch(() => undefined)) continue
          await rename(join(ready, manifest.name), join(downloads, name))
          return { name, skipped: manifest.skipped ?? 0 }
        }
        throw new Error("Too many items with this name are in the Downloads folder.")
      })
    } finally { await rm(staging, { recursive: true, force: true }) }
  }
}
