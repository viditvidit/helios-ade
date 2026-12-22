import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { createWriteStream } from "node:fs"
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { join, relative, sep } from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { promisify } from "node:util"
import { activateRelease, byteLimit, isLinuxMusl } from "./releaseInstall.ts"

const execute = promisify(execFile)
const maxBytes = 512 * 1024 * 1024

// Helios pins the standalone adapter release, which carries the Claude CLI beside it. Digests come from the GitHub release.
export const claudeRelease = {
  version: "0.118.1",
  assets: {
    "darwin-arm64": { name: "claude-agent-acp-darwin-arm64.zip", sha256: "70b58429c886114e06c808ae7f3fa5367999920d2859eceaff6321aa431cabf0" },
    "darwin-x64": { name: "claude-agent-acp-darwin-x64.zip", sha256: "e3a36cbbeb9bd322ece5c8acd032a07858ad50a3a2f6b26a796caf1d8d7c54a5" },
    "linux-arm64": { name: "claude-agent-acp-linux-arm64.tar.gz", sha256: "fe94ba58d0057920098b038c367af9ccf8bdc129cdaaf4f158876b22a54907bb" },
    "linux-x64": { name: "claude-agent-acp-linux-x64.tar.gz", sha256: "803c87cf98d0b4e2b2ac14bf7d29b8c95618df77f6be6bf6b6d1170ec6b568d3" },
    "linux-arm64-musl": { name: "claude-agent-acp-linux-arm64-musl.tar.gz", sha256: "61078c8cdcb82e9ace63b7ab7ba6910e2b5d526069ca95c0ab8615f3d93d771b" },
    "linux-x64-musl": { name: "claude-agent-acp-linux-x64-musl.tar.gz", sha256: "a8da9bcf2ef1d717641e1f81a1a5b68747affe0fa0c4271a2a14eed629fd833c" },
  } as Record<string, { name: string; sha256: string }>,
}

function asset() {
  const { platform, arch } = process
  const musl = isLinuxMusl()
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
    await pipeline(Readable.fromWeb(download.body as Parameters<typeof Readable.fromWeb>[0]), byteLimit(maxBytes, "Claude Code ACP adapter download exceeds its size limit", chunk => hash.update(chunk)),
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
    await activateRelease(directory, staging, sha256)
    return claudeRelease.version
  } finally { await rm(staging, { recursive: true, force: true }) }
}
