import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { createWriteStream } from "node:fs"
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from "node:fs/promises"
import { join, relative, sep } from "node:path"
import { Readable, Transform } from "node:stream"
import { pipeline } from "node:stream/promises"
import { promisify } from "node:util"
import { record } from "./acp.ts"

const execute = promisify(execFile)
const maxBytes = 512 * 1024 * 1024

// Helios pins the standalone adapter release, which carries the Claude CLI beside it. Digests come from the GitHub release.
export const claudeRelease = {
  version: "0.113.0",
  assets: {
    "darwin-arm64": { name: "claude-agent-acp-darwin-arm64.zip", sha256: "68064a101b35cb4b671861270909435c083fdcd35701043394d6e376b192b482" },
    "darwin-x64": { name: "claude-agent-acp-darwin-x64.zip", sha256: "3ecfe12daa3171bc9a2dbdb07b616ac053e360aa548f69c61f051b8450d9078b" },
    "linux-arm64": { name: "claude-agent-acp-linux-arm64.tar.gz", sha256: "b695145e2ef07bb8ff9ce8aa9277e5538ff834a6c625fc4b5710116ded228abf" },
    "linux-x64": { name: "claude-agent-acp-linux-x64.tar.gz", sha256: "493595c4caef6dfb5d20f187ae96f887188262a281b0db95bb794d1977ddaf02" },
    "linux-arm64-musl": { name: "claude-agent-acp-linux-arm64-musl.tar.gz", sha256: "1d0bc41870ea7eab5cd1c0d499143fc6ee8a47bdfa59cad0daf467166c32a04f" },
    "linux-x64-musl": { name: "claude-agent-acp-linux-x64-musl.tar.gz", sha256: "f57b8a21a9519f7864449f835a9d99dddebd630d94c352ebd23b946569f1a9b8" },
  } as Record<string, { name: string; sha256: string }>,
}

function asset() {
  const { platform, arch } = process
  const musl = platform === "linux" && !record(record(process.report?.getReport()).header).glibcVersionRuntime
  const found = claudeRelease.assets[`${platform}-${arch}${musl ? "-musl" : ""}`]
  if (!found) throw new Error("Install the Claude Code ACP adapter manually on this platform and set its binary path")
  return found
}

/** The adapter executable of the active managed release, if one is installed. */
export async function activeClaude(directory: string) {
  const active = await readFile(join(directory, "active"), "utf8").catch(error => {
    if (error.code === "ENOENT") return ""
    throw error
  })
  if (!/^[a-f0-9]{64}$/.test(active)) return
  const release = join(directory, active)
  const [entry, version] = await Promise.all([readFile(join(release, "entry"), "utf8"), readFile(join(release, "version"), "utf8")])
  return { binary: join(release, entry), version }
}

export async function installClaude(directory: string, signal: AbortSignal) {
  const { name, sha256 } = asset()
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const staging = await mkdtemp(join(directory, ".pending-"))
  const archive = join(staging, name)
  const files = join(staging, "runtime")
  try {
    const download = await fetch(`https://github.com/agentclientprotocol/claude-agent-acp/releases/download/v${claudeRelease.version}/${name}`, { signal })
    if (!download.ok || !download.body) throw new Error("Could not download the Claude Code ACP adapter from GitHub")
    const hash = createHash("sha256")
    await pipeline(Readable.fromWeb(download.body as Parameters<typeof Readable.fromWeb>[0]), limit(chunk => hash.update(chunk)),
      createWriteStream(archive, { flags: "wx", mode: 0o600 }), { signal })
    if (hash.digest("hex") !== sha256) throw new Error("Claude Code ACP adapter download checksum mismatch")
    const zip = name.endsWith(".zip")
    const listing = await execute(zip ? "unzip" : "tar", zip ? ["-Z1", archive] : ["-tzf", archive], { signal, maxBuffer: 4 * 1024 * 1024 })
    const names = listing.stdout.split("\n").filter(Boolean)
    if (!names.length || names.some(entry => entry.startsWith("/") || entry.split("/").includes(".."))) throw new Error("Invalid Claude Code ACP adapter archive contents")
    const entry = names.filter(entry => /(?:^|\/)claude-agent-acp$/.test(entry)).sort((a, b) => a.length - b.length)[0]
    if (!entry) throw new Error("The Claude Code ACP adapter archive has no executable")
    await mkdir(files, { mode: 0o700 })
    if (zip) await execute("ditto", ["-x", "-k", archive, files], { signal })
    else await execute("tar", ["-xzf", archive, "-C", files, "--no-same-owner"], { signal })
    await rm(archive)
    const binary = await realpath(join(files, entry))
    if (relative(files, binary).startsWith(`..${sep}`)) throw new Error("Invalid Claude Code ACP adapter archive contents")
    const installed = await execute(binary, ["--version"], { env: { PATH: process.env.PATH, HOME: process.env.HOME }, signal, timeout: 30_000 })
    if (installed.stdout.trim() !== claudeRelease.version) throw new Error("The downloaded Claude Code ACP adapter reported an unexpected version")
    await writeFile(join(staging, "entry"), join("runtime", entry), { mode: 0o600 })
    await writeFile(join(staging, "version"), claudeRelease.version, { mode: 0o600 })
    signal.throwIfAborted()
    const release = join(directory, sha256)
    try { await rename(staging, release) } catch (error) {
      if (!["EEXIST", "ENOTEMPTY"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error
    }
    await writeFile(join(directory, "active.tmp"), sha256, { mode: 0o600 })
    await rename(join(directory, "active.tmp"), join(directory, "active"))
    return claudeRelease.version
  } finally { await rm(staging, { recursive: true, force: true }) }
}

function limit(onChunk: (chunk: Buffer) => void) {
  let bytes = 0
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      bytes += chunk.length
      if (bytes > maxBytes) return callback(new Error("Claude Code ACP adapter download exceeds its size limit"))
      onChunk(chunk)
      callback(null, chunk)
    },
  })
}
