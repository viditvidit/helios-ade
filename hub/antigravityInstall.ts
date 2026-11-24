import { spawn, execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { createWriteStream } from "node:fs"
import { chmod, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { Readable, Transform } from "node:stream"
import { pipeline } from "node:stream/promises"
import { promisify } from "node:util"
import { Acp, record } from "./acp.ts"
import { verifyAntigravityVersion } from "./acpAntigravity.ts"

const execute = promisify(execFile)
const maxBytes = 512 * 1024 * 1024
export const antigravityManifest = "https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests"

export async function antigravityRelease(signal: AbortSignal) {
  const { platform, arch } = process
  if (!["darwin", "linux", "win32"].includes(platform) || !["x64", "arm64"].includes(arch)) throw new Error("Install Antigravity manually on this platform")
  const windows = platform === "win32"
  const musl = platform === "linux" && !record(record(process.report?.getReport()).header).glibcVersionRuntime
  const suffix = musl ? "_musl" : ""
  const target = `${windows ? "windows" : platform}_${arch === "x64" ? "amd64" : arch}${suffix}`
  const response = await fetch(`${antigravityManifest}/${target}.json`, { redirect: "error", signal })
  if (!response.ok) throw new Error("Could not read Google's Antigravity release channel")
  const { version, url, sha512 } = record(await response.json())
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version) || typeof sha512 !== "string" || !/^[a-fA-F0-9]{128}$/.test(sha512) || typeof url !== "string") throw new Error("Invalid Antigravity release manifest")
  verifyAntigravityVersion(version)
  const prefix = `https://storage.googleapis.com/antigravity-public/antigravity-cli/${version}-`
  const [build, folder, asset, ...rest] = url.startsWith(prefix) ? url.slice(prefix.length).split("/") : []
  const os = platform === "darwin" ? "mac" : windows ? "windows" : "linux"
  if (!/^\d+$/.test(build ?? "") || folder !== `${windows ? "windows" : platform}-${arch === "arm64" ? "arm" : "x64"}${musl ? "-musl" : ""}` || rest.length ||
    asset !== `cli_${os}_${arch}${suffix}.${windows ? "exe" : "tar.gz"}`) throw new Error("Invalid Antigravity download address")
  return { version, url, sha512 }
}

export async function installAntigravity(directory: string, signal: AbortSignal) {
  const { version, url, sha512 } = await antigravityRelease(signal)
  const windows = process.platform === "win32"
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const staging = await mkdtemp(join(directory, ".pending-"))
  const executable = windows ? "agy.exe" : "antigravity"
  const binary = join(staging, executable)
  const archive = windows ? binary : join(staging, "download.tar.gz")
  try {
    const download = await fetch(url, { redirect: "error", signal })
    if (!download.ok || !download.body) throw new Error("Could not download Antigravity from Google")
    const hash = createHash("sha512")
    await pipeline(Readable.fromWeb(download.body as Parameters<typeof Readable.fromWeb>[0]), limit(chunk => hash.update(chunk)),
      createWriteStream(archive, { flags: "wx", mode: 0o700 }), { signal })
    if (hash.digest("hex") !== sha512.toLowerCase()) throw new Error("Antigravity download checksum mismatch")
    if (!windows) {
      const options = { signal, maxBuffer: 8192 }
      const [names, types] = await Promise.all([execute("tar", ["-tzf", archive], options), execute("tar", ["-tvzf", archive], options)])
      if (names.stdout.trim() !== executable || !types.stdout.startsWith("-") || types.stdout.trim().includes("\n")) throw new Error("Invalid Antigravity archive contents")
      const child = spawn("tar", ["-xOzf", archive, executable], { signal, stdio: ["ignore", "pipe", "ignore"] })
      const done = new Promise<void>((resolve, reject) => {
        child.once("error", reject)
        child.once("close", code => code === 0 ? resolve() : reject(new Error("Could not extract Antigravity")))
      })
      await Promise.all([done, pipeline(child.stdout, limit(), createWriteStream(binary, { flags: "wx", mode: 0o700 }), { signal })])
      await rm(archive)
    }
    await chmod(binary, 0o700)
    const profile = join(staging, "validation")
    await mkdir(profile, { mode: 0o700 })
    const env = { PATH: process.env.PATH, HOME: process.env.HOME, SystemRoot: process.env.SystemRoot, GEMINI_HOME: profile, AGY_CLI_DISABLE_AUTO_UPDATE: "1" }
    const installed = await execute(binary, ["--version"], { cwd: profile, env, signal, timeout: 30_000 })
    verifyAntigravityVersion(installed.stdout)
    const agent = new Acp(binary, ["acp"], profile, env, message => { if (message.id !== undefined) agent.reject(message.id) })
    try {
      const info = record(await agent.request("initialize", { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: "helios", version: "0.1.0" } }, 30_000))
      if (info.protocolVersion !== 1) throw new Error("The downloaded Antigravity runtime does not support ACP v1")
    } finally { await agent.close() }
    await rm(profile, { recursive: true, force: true })
    await writeFile(join(staging, "version"), version, { mode: 0o600 })
    signal.throwIfAborted()
    const release = join(directory, sha512.toLowerCase())
    try { await rename(staging, release) } catch (error) {
      if (!["EEXIST", "ENOTEMPTY"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error
    }
    await writeFile(join(directory, "active.tmp"), sha512.toLowerCase(), { mode: 0o600 })
    await rename(join(directory, "active.tmp"), join(directory, "active"))
    return version
  } finally { await rm(staging, { recursive: true, force: true }) }
}

function limit(onChunk?: (chunk: Buffer) => void) {
  let bytes = 0
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      bytes += chunk.length
      if (bytes > maxBytes) return callback(new Error("Antigravity download exceeds its size limit"))
      onChunk?.(chunk)
      callback(null, chunk)
    },
  })
}
