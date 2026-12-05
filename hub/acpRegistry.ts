import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { constants, createWriteStream } from "node:fs"
import { access, chmod, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm } from "node:fs/promises"
import { basename, delimiter, dirname, join } from "node:path"
import { Readable, Transform } from "node:stream"
import { pipeline } from "node:stream/promises"
import { promisify } from "node:util"
import { acpBinary, acpEnvironment, AcpAgent } from "./acpAgent.ts"
import type { AcpAccount } from "./acpAgent.ts"
import { customAcpConfig } from "./acpAccount.ts"
import type { AcpConfig } from "./acpAccount.ts"
import { record, records, string } from "./acp.ts"
import { containsDirectory } from "../src/shared/projectReference.ts"

const execute = promisify(execFile)
const registryUrl = "https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json"
const agentIdPattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/
// Only exact releases install, so an account never moves to a new version without an update.
const exactPackage = /^((?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*)(?:@|==)v?(\d+\.\d+\.\d+(?:[-+][\w.+-]*)?)$/i

function packageVersion(spec: unknown) {
  const match = typeof spec === "string" && spec.length <= 256 ? exactPackage.exec(spec) : undefined
  return match ? { name: match[1]!, version: match[2]! } : undefined
}

function commandPath(command: string) {
  const segments = command.replace(/^\.\//, "").split("/")
  return command.startsWith("/") || segments.some(segment => !segment || segment === "." || segment === ".." || /[\0-\x1f]/.test(segment))
    ? undefined : segments
}

function platformTarget() {
  const os = process.platform === "darwin" ? "darwin" : process.platform === "linux" ? "linux" : undefined
  const arch = process.arch === "arm64" ? "aarch64" : process.arch === "x64" ? "x86_64" : undefined
  const libc = os === "linux" && !record(record(process.report.getReport()).header).glibcVersionRuntime ? "-musl" : ""
  return os && arch ? `${os}-${arch}${libc}` : undefined
}

type RegistryAgent = { id: string; name: string; version: string; description: string; distribution: Record<string, unknown> }

async function registry(signal?: AbortSignal): Promise<RegistryAgent[]> {
  const timeout = AbortSignal.timeout(30_000)
  const response = await fetch(registryUrl, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
  if (!response.ok || !response.body) throw new Error("Could not load the ACP Registry")
  const chunks: Uint8Array[] = []
  let bytes = 0
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    bytes += chunk.byteLength
    if (bytes > 1024 * 1024) throw new Error("The ACP Registry exceeds its size limit")
    chunks.push(chunk)
  }
  return records(record(JSON.parse(Buffer.concat(chunks).toString("utf8"))).agents).flatMap(entry => {
    const { id, name, version } = entry
    return typeof id === "string" && agentIdPattern.test(id) && typeof name === "string" && name.trim() &&
      typeof version === "string" && version.length > 0 && version.length <= 128
      ? [{ id, name: name.trim().slice(0, 80), version, description: (string(entry.description) ?? "").slice(0, 1024), distribution: record(entry.distribution) }]
      : []
  })
}

function runner(name: string) {
  try { return acpBinary({ id: "", home: "", name, source: "managed", providerKind: "acp", binary: name }) }
  catch { return undefined }
}

function selectDistribution(agent: RegistryAgent, target = platformTarget()) {
  const binary = target && record(record(agent.distribution.binary)[target])
  if (binary && typeof binary.archive === "string") return { kind: "binary" as const, spec: binary }
  const npx = record(agent.distribution.npx)
  const npm = runner("npm")
  const npmPackage = packageVersion(npx.package)
  if (npm && npmPackage) return { kind: "npm" as const, spec: npx, command: npm, ...npmPackage }
  const uvx = record(agent.distribution.uvx)
  const uv = runner("uv")
  const uvPackage = packageVersion(uvx.package)
  if (uv && uvPackage) return { kind: "uv" as const, spec: uvx, command: uv, ...uvPackage }
}

export async function registryAgents() {
  const target = platformTarget()
  return (await registry()).map(agent => ({ id: agent.id, name: agent.name, version: agent.version, description: agent.description,
    available: Boolean(selectDistribution(agent, target)) }))
}

const maxBytes = 1024 * 1024 * 1024

async function downloadBinary(spec: Record<string, unknown>, directory: string, signal: AbortSignal) {
  const url = new URL(String(spec.archive))
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("The registry archive must use HTTPS")
  const segments = commandPath(String(spec.cmd ?? ""))
  if (!segments) throw new Error("The registry executable has an unsafe path")
  const asset = join(directory, "download")
  const response = await fetch(url, { redirect: "follow", signal })
  if (!response.ok || !response.body || new URL(response.url).protocol !== "https:") throw new Error("Could not download the ACP Registry agent")
  const hash = createHash("sha256")
  let bytes = 0
  const limit = new Transform({ transform(chunk: Buffer, _encoding, callback) {
    bytes += chunk.length
    if (bytes > maxBytes) return callback(new Error("The registry download exceeds its size limit"))
    hash.update(chunk)
    callback(null, chunk)
  } })
  await pipeline(Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]), limit, createWriteStream(asset, { flags: "wx", mode: 0o600 }), { signal })
  if (spec.sha256 !== undefined && (typeof spec.sha256 !== "string" || hash.digest("hex") !== spec.sha256.toLowerCase())) {
    throw new Error("ACP Registry download checksum mismatch")
  }
  const root = join(directory, "runtime")
  const binary = join(root, ...segments)
  const zip = /\.zip$/i.test(url.pathname)
  if (zip || /\.(?:tar\.gz|tgz|tar\.bz2|tbz2|tar\.xz)$/i.test(url.pathname)) {
    await mkdir(root, { mode: 0o700 })
    // tar and Python's zipfile both refuse absolute and parent-relative entries; macOS tar also reads zip.
    const [command, args] = zip && process.platform !== "darwin"
      ? ["python3", ["-I", "-m", "zipfile", "-e", asset, root]]
      : ["tar", ["-xf", asset, "-C", root, "--no-same-owner"]]
    await execute(command, args, { signal, env: { PATH: "/usr/bin:/bin:/usr/local/bin", LC_ALL: "C" } }).catch(error => {
      if (signal.aborted) throw signal.reason
      throw new Error("Could not extract the ACP Registry archive: " + String(error.stderr ?? error).trim().slice(-512))
    })
    await rm(asset)
  } else {
    await mkdir(dirname(binary), { recursive: true, mode: 0o700 })
    await rename(asset, binary)
  }
  if (!containsDirectory(await realpath(root), await realpath(binary))) throw new Error("The registry executable is outside its release")
  await chmod(binary, 0o700)
  return binary
}

async function installPackage(
  agent: RegistryAgent,
  selected: Extract<NonNullable<ReturnType<typeof selectDistribution>>, { kind: "npm" | "uv" }>,
  directory: string, env: NodeJS.ProcessEnv, signal: AbortSignal,
) {
  const { command, kind, name, version } = selected
  const path = [dirname(command), dirname(process.execPath), env.PATH].filter(Boolean).join(delimiter)
  const installEnv: NodeJS.ProcessEnv = { ...env, PATH: path }
  const options = { cwd: directory, env: installEnv, signal, maxBuffer: 1024 * 1024 }
  let commands: string[]
  let preferred: string[]
  if (kind === "npm") {
    // npm propagates npmrc settings into child environments. The allow-scripts
    // environment variable is rejected for project installs, even when its
    // original value came from npmrc, which npm reads itself.
    for (const key of Object.keys(options.env)) {
      if (key.toLowerCase() === "npm_config_allow_scripts") delete options.env[key]
    }
    await execute(command, ["install", "--prefix", directory, "--no-audit", "--no-fund", "--save-exact", `${name}@${version}`], options)
    const manifest = record(JSON.parse(await readFile(join(directory, "node_modules", name, "package.json"), "utf8")))
    if (manifest.name !== name || manifest.version !== version) throw new Error("The npm package did not match the registry version")
    const unscoped = name.split("/").at(-1)!
    commands = typeof manifest.bin === "string" ? [unscoped] : Object.keys(record(manifest.bin))
    preferred = [agent.id, unscoped, unscoped.replace(/-acp$/u, "")]
  } else {
    const bin = join(directory, "node_modules", ".bin")
    await execute(command, ["tool", "install", `${name}==${version}`], {
      ...options, env: { ...options.env, UV_TOOL_DIR: join(directory, "tools"), UV_TOOL_BIN_DIR: bin },
    })
    commands = await readdir(bin)
    preferred = [agent.id, name, name.replace(/-acp$/u, "")]
  }
  const entry = preferred.find(name => commands.includes(name)) ?? (commands.length === 1 ? commands[0] : undefined)
  if (!entry || !/^[a-zA-Z0-9_][\w.-]*$/.test(entry)) throw new Error("The registry package does not identify a single executable")
  const binary = join(directory, "node_modules", ".bin", basename(entry))
  if (!containsDirectory(await realpath(directory), await realpath(binary))) throw new Error("The package executable is outside its release")
  await access(binary, constants.X_OK)
  return binary
}

export async function setupRegistryAgent(
  id: unknown, directory: string, account: AcpAccount, signal: AbortSignal,
  activate: (config: AcpConfig, name: string) => void,
) {
  if (typeof id !== "string" || !agentIdPattern.test(id)) throw new Error("Choose an ACP Registry agent")
  const agent = (await registry(signal)).find(entry => entry.id === id)
  if (!agent) throw new Error("This agent is no longer in the ACP Registry")
  const selected = selectDistribution(agent)
  if (!selected) throw new Error("No matching binary or supported package runner is available on this computer")
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const release = await mkdtemp(join(directory, "release-"))
  try {
    const env = acpEnvironment(account)
    const binary = selected.kind === "binary" ? await downloadBinary(selected.spec, release, signal)
      : await installPackage(agent, selected, release, env, signal)
    const distributionEnv = Object.fromEntries(Object.entries(record(selected.spec.env)).filter(([name, value]) =>
      /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !/^HELIOS_/i.test(name) && typeof value === "string" &&
      value.length <= 4096 && !value.includes("\0"))) as Record<string, string>
    if (selected.kind === "npm" && !distributionEnv.PATH) {
      distributionEnv.PATH = [dirname(selected.command), dirname(process.execPath), env.PATH].filter(Boolean).join(delimiter)
    }
    const config = {
      ...customAcpConfig({ binary, args: selected.spec.args ?? [] }),
      registryId: agent.id, registryVersion: agent.version, env: distributionEnv,
    }
    const probe = new AcpAgent({ ...account, ...config }, binary, release, { ...env, ...distributionEnv }, () => {})
    const close = () => { void probe.close().catch(() => {}) }
    signal.addEventListener("abort", close, { once: true })
    try {
      signal.throwIfAborted()
      await probe.initialize()
    } finally {
      signal.removeEventListener("abort", close)
      await probe.close()
    }
    signal.throwIfAborted()
    activate(config, agent.name)
  } catch (error) {
    await rm(release, { recursive: true, force: true })
    throw error
  }
}
