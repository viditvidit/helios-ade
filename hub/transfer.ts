// The file transfer format, used by the hub and sent to the device over SSH. It imports only Node modules.
// A stream is one JSON manifest line followed by each file's bytes in order.
import { createReadStream, createWriteStream } from "node:fs"
import { chmod, lstat, mkdir, readdir, realpath, rename, rm, statfs } from "node:fs/promises"
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { Readable, type Writable } from "node:stream"
import { pipeline } from "node:stream/promises"

export type Manifest = { name?: string; skipped?: number; files: { path: string; size: number; executable?: boolean }[] }
const maxFiles = 20_000
export const interrupted = "The transfer was interrupted."
const maxManifest = 8 * 1024 * 1024

export function validManifest(value: unknown): Manifest {
  const manifest = value as Manifest
  const parts = (path: unknown) => typeof path === "string" && path.length < 4096 && !/[\0\\]/.test(path) &&
    path.split("/").every(part => part && part !== "." && part !== ".." && part.toLowerCase() !== ".git")
  if (!manifest || !Array.isArray(manifest.files) || manifest.files.length > maxFiles) throw new Error(`Choose up to ${maxFiles.toLocaleString("en")} files at a time.`)
  if ((manifest.name !== undefined && (!parts(manifest.name) || manifest.name.includes("/"))) ||
    manifest.files.some(file => !parts(file?.path) || !Number.isSafeInteger(file.size) || file.size < 0 || (file.executable !== undefined && typeof file.executable !== "boolean"))) throw new Error("A file has a name or size Helios cannot transfer.")
  if (new Set(manifest.files.map(file => file.path)).size !== manifest.files.length) throw new Error("Two files have the same path.")
  return manifest
}

/** Reads one manifest and its file bytes from a stream. */
export class TransferReader {
  private source: AsyncIterator<Uint8Array>
  private rest: Uint8Array = new Uint8Array()
  constructor(source: AsyncIterable<Uint8Array>) { this.source = source[Symbol.asyncIterator]() }
  private async more() {
    const { done, value } = await this.source.next()
    if (done) throw new Error(interrupted)
    return value
  }
  async manifest() {
    const chunks: Uint8Array[] = []
    for (let size = 0; ;) {
      const chunk = this.rest.length ? this.rest : await this.more()
      const end = chunk.indexOf(10)
      chunks.push(end < 0 ? chunk : chunk.subarray(0, end))
      this.rest = end < 0 ? new Uint8Array() : chunk.subarray(end + 1)
      size += chunk.length
      if (end >= 0) return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown
      if (size > maxManifest) throw new Error("The file list is too long.")
    }
  }
  private async *bytes(size: number) {
    while (size > 0) {
      const chunk = this.rest.length ? this.rest : await this.more()
      this.rest = chunk.subarray(Math.min(size, chunk.length))
      size -= Math.min(size, chunk.length)
      yield chunk.subarray(0, chunk.length - this.rest.length)
    }
  }
  /** Writes every file to staging under its index, so no name is used until all bytes have arrived. */
  async save(manifest: Manifest, staging: string) {
    for (const [index, { size, executable }] of manifest.files.entries()) {
      await pipeline(Readable.from(this.bytes(size)), createWriteStream(join(staging, String(index)), { flags: "wx", mode: executable ? 0o766 : 0o666 }))
    }
  }
}

export async function conflicts(folder: string, manifest: Manifest) {
  const found: string[] = []
  async function conflict({ path }: Manifest["files"][number]) {
    const current = await lstat(join(folder, path)).catch(error => {
      if (error.code === "ENOENT") return
      if (error.code === "ENOTDIR") throw new Error(`Part of ${path} is a file, not a folder.`)
      throw error
    })
    if (current?.isDirectory()) throw new Error(`${path} is already a folder.`)
    return current ? path : undefined
  }
  for (let i = 0; i < manifest.files.length; i += 64) {
    const batch = await Promise.all(manifest.files.slice(i, i + 64).map(conflict))
    for (const path of batch) if (path) found.push(path)
  }
  return found
}

/** Moves staged files to their names. Folders that lead outside root through a link are refused. */
export async function place(root: string, folder: string, manifest: Manifest, staging: string, replace: boolean) {
  const prepared = new Set<string>()
  for (const [index, { path }] of manifest.files.entries()) {
    const target = join(folder, path)
    try {
      const directory = dirname(target)
      if (!prepared.has(directory)) {
        let parent = directory
        while (!(await lstat(parent).catch(error => {
          if (error.code !== "ENOENT") throw error
        }))) parent = dirname(parent)
        inside(root, await realpath(parent))
        if (parent !== directory) await mkdir(directory, { recursive: true })
        prepared.add(directory)
      }
      // A link can change between files, even in an already prepared folder.
      inside(root, await realpath(directory))
      const existing = await lstat(target).catch(error => { if (error.code !== "ENOENT") throw error })
      if (!replace && existing) throw new Error(`${path} already exists.`)
      const staged = join(staging, String(index))
      // Browser uploads have no Unix mode. Preserve the target's permissions without special bits.
      if (existing?.isFile()) await chmod(staged, existing.mode & 0o777)
      await rename(staged, target)
    } catch (error) { throw new Error(`Added ${index} of ${manifest.files.length} files, then stopped at ${path}. ${(error as Error).message}`) }
  }
}

function inside(root: string, path: string) {
  const rel = relative(root, path)
  if (rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel) || rel.split(sep).some(part => part.toLowerCase() === ".git")) throw new Error("That location is outside the project folder.")
  return path
}
const located = async (root: string, path: unknown) => {
  if (typeof path !== "string" || path.includes("\0")) throw new Error("Choose a location inside the project.")
  return inside(root, await realpath(resolve(root, path)))
}

export async function receive(root: string, path: unknown, source: AsyncIterable<Uint8Array>, options: { id: string; replace?: boolean; check?: boolean }) {
  const folder = await located(root, path)
  if (!(await lstat(folder)).isDirectory()) throw new Error("Choose a folder.")
  const reader = new TransferReader(source)
  const manifest = validManifest(await reader.manifest())
  const existing = await conflicts(folder, manifest)
  if (options.check) return existing
  if (existing.length && !options.replace) throw new Error(`${existing[0]} already exists.`)
  const { bavail, bsize } = await statfs(folder)
  if (manifest.files.reduce((sum, file) => sum + file.size, 0) > bavail * bsize) throw new Error("There is not enough free disk space for these files.")
  const staging = join(folder, `.helios-upload-${options.id}`)
  await mkdir(staging, { mode: 0o700 })
  try {
    await reader.save(manifest, staging)
    await place(root, folder, manifest, staging, Boolean(options.replace))
  } finally { await rm(staging, { recursive: true, force: true }) }
  return []
}

export async function send(root: string, path: unknown, output: Writable) {
  const target = await located(root, path)
  const manifest: Manifest = { name: basename(target), skipped: 0, files: [] }
  const visit = async (file: string, name: string) => {
    const info = await lstat(file)
    if (info.isFile()) manifest.files.push({ path: name, size: info.size, executable: Boolean(info.mode & 0o100) })
    else if (info.isDirectory()) {
      for (const entry of (await readdir(file)).sort()) if (entry.toLowerCase() !== ".git") await visit(join(file, entry), `${name}/${entry}`)
    } else if (file === target) throw new Error("Helios can only download regular files and folders.")
    else manifest.skipped!++
    if (manifest.files.length > maxFiles) throw new Error(`This folder has more than ${maxFiles.toLocaleString("en")} files.`)
  }
  await visit(target, manifest.name!)
  validManifest(manifest)
  output.write(JSON.stringify(manifest) + "\n")
  for (const { path: name, size } of manifest.files) {
    // Reads exactly the listed size. A file that shrank ends the stream early, which the receiver rejects.
    if (size) await pipeline(createReadStream(join(dirname(target), name), { end: size - 1 }), output, { end: false })
  }
}

/** Entry point on the device. */
export async function main() {
  // Losing SSH ends stdin. Stay alive long enough to remove the staged files.
  process.on("SIGHUP", () => {})
  const input = JSON.parse(Buffer.from(process.argv[1], "base64").toString("utf8"))
  try {
    const root = await realpath(input.directory)
    if (input.action === "download") await send(root, input.path, process.stdout)
    else process.stdout.write(JSON.stringify({ result: await receive(root, input.path, process.stdin, input) }))
  } catch (error) {
    process.stderr.write(JSON.stringify({ error: (error as Error).message }))
    process.exitCode = 1
  }
}
