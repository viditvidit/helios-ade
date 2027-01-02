import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { setTimeout as delay } from "node:timers/promises"
import { hubAgent, releaseOf } from "./hubAgent.ts"
import { desktopCommands, main as launchWeb } from "./webLauncher.ts"
import { linkCommand } from "./hubCommand.ts"
import { savedLoginPath } from "./loginPath.ts"
import { chats, send, watch } from "./cliChats.ts"
import { alive, lockOwner, readConnection } from "./hubConnection.ts"
import { serveMcp } from "./mcp.ts"

type Agent = ReturnType<typeof hubAgent>
type Health = {
  pid: number, release: string, uptimeMs: number, activeRuns: number,
  uncertainRuns: number, blockers: string[], canStopForUpdate: boolean,
}

async function probe(agent: Agent, previousPid?: number, connection: { port: number; pid: number; token: string } | undefined = readConnection(agent.dataDir)) {
  if (!connection || connection.pid === previousPid || !alive(connection.pid)) return
  try {
    const response = await fetch(`http://127.0.0.1:${connection.port}/hub/health`, {
      headers: { Authorization: "Bearer " + connection.token }, redirect: "error", signal: AbortSignal.timeout(1000),
    })
    if (!response.ok) return
    const health = await response.json() as Health
    if (health.pid === connection.pid) return { connection, health }
  } catch { return }
}

function startupError(agent: Agent) {
  try {
    const error = JSON.parse(readFileSync(join(agent.dataDir, "startup-error.json"), "utf8"))
    if (error.code === "port_in_use") error.message = `Port ${agent.port} is already in use. Stop the process using it and retry.`
    return error
  } catch { return undefined }
}

function fail(code: string, message: string): never {
  throw Object.assign(new Error(message), { code })
}

/** Waits up to 15 s for a hub other than previousPid to answer, failing early on a recorded startup error. */
async function started(agent: Agent, since: number, previousPid?: number, lockHeld?: string | false) {
  const deadline = Date.now() + 15_000
  for (;;) {
    const live = await probe(agent, previousPid)
    if (live) return live
    const error = startupError(agent)
    if (error?.at >= since) fail(error.code, error.message)
    if (Date.now() >= deadline) {
      if (lockHeld) fail("lock_held", lockHeld)
      fail("timeout", "The bundled hub could not start. Quit other Helios instances using the same data directory and retry.")
    }
    await delay(100)
  }
}

async function ensure(agent: Agent, options: Parameters<Agent["install"]>[0]) {
  const bundledRelease = releaseOf(options.source)
  agent.rotate()
  const previousPid = readConnection(agent.dataDir)?.pid
  let live = await probe(agent)
  if (!live) {
    const since = Date.now()
    // A hub holding the lock is starting or being respawned by launchd: wait for it rather than start another.
    const owner = lockOwner(agent.dataDir)
    if (!owner) {
      // Nothing is running, so this is the safe moment to move the agent to the bundled release.
      agent.install(options)
      agent.reload()
      agent.start()
    }
    live = await started(agent, since, owner ? undefined : previousPid, owner && `Another Helios hub (pid ${owner.pid}) is using ${agent.dataDir} and is not answering. Stop it before starting a new one.`)
    if (!owner) agent.prune()
  }
  const { port, token, pid } = live.connection
  const { release } = live.health
  return { ok: true, port, token, pid, release, bundledRelease, updateAvailable: release !== bundledRelease }
}

async function checkStop(agent: Agent, force: boolean) {
  const live = await probe(agent)
  if (!live) {
    if (lockOwner(agent.dataDir)) fail("lock_held", "Cannot verify whether the running hub can stop.")
    return
  }
  const { canStopForUpdate, blockers } = live.health
  if (!canStopForUpdate || (blockers.length && !force)) {
    fail("upgrade_blocked", blockers.join(" ") || "Reconcile pending work before stopping the hub.")
  }
}

export async function run(args: string[], agent = hubAgent()) {
  if (args[0] === "mcp") {
    await serveMcp(args.slice(1), agent.dataDir)
    return
  }
  const json = args.includes("--json")
  const [group, command, ...flags] = args.filter(arg => arg !== "--json")
  if (!json && !desktopCommands.has(group)) {
    const { version } = JSON.parse(readFileSync(join(import.meta.dirname, "../package.json"), "utf8"))
    return launchWeb(args, { web: join(import.meta.dirname, "../dist"), version })
  }
  const take = (name: string) => {
    const index = flags.indexOf(name)
    if (index < 0) return
    const value = flags.splice(index, 2)[1]
    if (!value || value.startsWith("-")) throw new Error("Missing value for " + name)
    return value
  }
  const flag = (name: string) => {
    const index = flags.indexOf(name)
    if (index < 0) return false
    flags.splice(index, 1)
    return true
  }
  const done = () => {
    if (flags.length) throw new Error("Unexpected argument " + flags[0])
  }
  if (group === "web") {
    const { values, positionals } = parseArgs({
      args: args.slice(1), allowPositionals: true,
      options: { code: { type: "boolean" }, dev: { type: "boolean" }, json: { type: "boolean" } },
    })
    const [folder, ...extra] = positionals
    if (extra.length) throw new Error("Usage: helios web [folder] [--code] [--dev]")
    let live
    if (values.dev) {
      const directory = join(agent.dataDir, "..", "hub-dev")
      const owner = lockOwner(directory)
      if (owner) {
        const token = readFileSync(join(directory, ".env.helios-dev"), "utf8").trim()
        live = await probe(agent, undefined, { pid: owner.pid, token, port: 1421 })
      }
      if (!live) throw new Error("Start the development desktop with npm run tauri dev first.")
    } else live = await probe(agent)
    if (!live) {
      if (!agent.installedPlist()) throw new Error("Open Helios on this computer first.")
      const since = Date.now()
      agent.start()
      live = await started(agent, since)
    }
    const { port, token } = live.connection
    const response = await fetch(`http://127.0.0.1:${port}/web/launch`, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000),
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ directory: folder && resolve(folder), open: !values.code }),
    })
    if (response.status === 404) throw new Error("Update and restart the desktop hub to use Local Web.")
    const result = await response.json()
    if (!response.ok) throw new Error(result.error ?? "Could not open Local Web.")
    if (json) return result
    return result.opened ? "Opened Helios in your browser." : `Open ${result.url} and enter ${result.code} within two minutes.`
  }
  if (group === "open") {
    done()
    execFileSync("/usr/bin/open", ["-a", "Helios"])
    return { ok: true, message: command ? "Opened Helios. Chat links are unsupported." : "Opened Helios." }
  }
  if (group === "cli" && command === "install") {
    const dir = resolve(take("--dir") ?? agent.binDir)
    done()
    const path = linkCommand(dir, join(agent.current, "helios"), true)
    // The desktop's own PATH lacks folders added by shell startup files.
    const paths = [...process.env.PATH?.split(":") ?? [], ...savedLoginPath(join(agent.dataDir, "login-path.json")) ?? []]
    return { path, onPath: paths.includes(dir) }
  }
  if (group === "chats") {
    const rest = [command, ...flags].filter(Boolean) as string[]
    flags.splice(0, flags.length, ...rest)
    const project = take("--project")
    const attention = flag("--attention")
    done()
    const list = await chats(agent.dataDir, { project, attention })
    if (json) return { chats: list }
    return list.map(chat => `${chat.id.slice(0, 8)}  ${chat.state.padEnd(15)}  ${chat.project}  ·  ${chat.title}`).join("\n") || "No chats."
  }
  if (group === "send") {
    const [prompt, ...extra] = flags
    if (!command || prompt === undefined || extra.length) throw new Error('Usage: helios send <chat> "<message>"')
    const result = await send(agent.dataDir, command, prompt)
    return json ? result : `Queued for "${result.title}". It runs on the chat's saved route once the chat is idle. Follow it with: helios watch ${result.chat.slice(0, 8)}`
  }
  if (group === "watch") {
    if (!command) throw new Error("Usage: helios watch <chat>")
    done()
    const result = await watch(agent.dataDir, command, text => { if (!json) process.stdout.write(text) })
    process.exitCode = result.exitCode
    return json ? result : result.message ? "\n" + result.message : undefined
  }
  if (group !== "hub") throw new Error("Expected hub, chats, send, watch, mcp, web, cli install or open.")
  switch (command) {
    case "status": {
      done()
      const plist = agent.installedPlist()
      const installed = Boolean(plist)
      const live = await probe(agent)
      if (!live) return { running: false, installed, startupError: startupError(agent) }
      const { pid, release, uptimeMs, activeRuns, uncertainRuns, blockers, canStopForUpdate } = live.health
      return { running: true, pid, release, uptimeMs, activeRuns, uncertainRuns, blockers, canStopForUpdate, installed, plist }
    }
    case "logs": {
      const follow = flag("-f")
      done()
      if (json) return { logs: execFileSync("/usr/bin/tail", ["-n", "100", agent.log], { encoding: "utf8" }) }
      execFileSync("/usr/bin/tail", [...follow ? ["-f"] : [], "-n", "100", agent.log], { stdio: "inherit" })
      return
    }
    case "start": {
      done()
      if (await probe(agent)) break
      const since = Date.now()
      agent.start()
      await started(agent, since)
      break
    }
    case "uninstall":
      done()
      await checkStop(agent, false)
      agent.uninstall()
      break
    case "stop": {
      const force = flag("--force")
      done()
      await checkStop(agent, force)
      await agent.stop()
      break
    }
    case "install":
    case "restart":
    case "ensure": {
      const force = command === "restart" && flag("--force")
      const source = take("--source")
      const node = take("--node")
      done()
      if ((source || node || command !== "restart") && (!source || !node)) throw new Error("Supply both --source and --node.")
      const options = source && node ? { source, node } : undefined
      if (command === "ensure") return ensure(agent, options!)
      if (command === "install") return { ok: true, release: agent.install(options!) }
      await checkStop(agent, force)
      const since = Date.now()
      const previousPid = readConnection(agent.dataDir)?.pid
      if (options) {
        agent.install(options)
        await agent.stop()
        agent.reload()
        agent.start()
      } else agent.restart()
      await started(agent, since, previousPid)
      if (options) agent.prune()
      break
    }
    default: throw new Error("Unknown hub command.")
  }
  return { ok: true }
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const json = args.includes("--json")
  try {
    const result = await run(args)
    if (result !== undefined) console.log(typeof result === "string" ? result : json ? JSON.stringify(result) : "token" in result ? "Hub ready." : result)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const code = (error as NodeJS.ErrnoException).code
    if (json && args[0] !== "mcp") console.log(JSON.stringify({ ok: false, code: ["port_in_use", "upgrade_blocked", "lock_held", "timeout"].includes(String(code)) ? code : ["chats", "send", "watch", "web"].includes(args[0]) ? "hub" : "launchctl", message }))
    else console.error(message)
    process.exitCode = 1
  }
}
