// The package and the desktop command share the same foreground web hub.
import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { once } from "node:events"
import { rmSync, statSync } from "node:fs"
import { createServer } from "node:net"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { createInterface } from "node:readline"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import { connectionPath, lockOwner, readConnection, writePrivateJson } from "./hubConnection.ts"

// Separate from the desktop's ~/.helios/hub and hub-dev, so this hub never opens their databases.
const profile = join(homedir(), ".helios/hub-web")
const server = fileURLToPath(new URL("./server.ts", import.meta.url))
// The desktop app's `helios` command owns these. See cli.ts.
export const desktopCommands = new Set(["hub", "chats", "send", "watch", "cli", "open", "web", "mcp"])

const help = `Open a folder in Helios, in your browser.

Usage
  helios [folder]          Open a folder (default: the current one)
  helios serve [folder]    Print a one-time link instead of opening a browser

Options
  --port <number>          Use this port (default: any free port)
  -h, --help               Show this help
  -v, --version            Show the version

For a folder named like a command, write its path: helios ./serve
Helios runs until you press Ctrl+C. Chats and settings are kept in ~/.helios/hub-web,
separate from the desktop app.`

type Address = { port: number, token: string }

function parse(args: string[]) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: { port: { type: "string" }, help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "v" } },
  })
  if (values.help) return "help"
  if (values.version) return "version"
  const serve = positionals[0] === "serve"
  const [folder = ".", ...extra] = serve ? positionals.slice(1) : positionals
  if (!serve && desktopCommands.has(folder)) {
    throw new Error(`"helios ${folder}" belongs to the Helios desktop app. To open a folder with that name, use ./${folder}`)
  }
  if (extra.length) throw new Error(`Unexpected argument ${extra[0]}. Choose one folder.`)
  const port = values.port === undefined ? 0 : Number(values.port)
  if (values.port !== undefined && (!/^\d+$/.test(values.port) || port > 65535)) throw new Error("Choose a port from 0 to 65535.")
  const directory = resolve(folder)
  if (!statSync(directory, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`${directory} is not a folder.`)
  return { serve, port, directory }
}

async function call({ port, token }: Address, path: string, body?: object) {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: body ? "POST" : "GET", body: body && JSON.stringify(body),
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    redirect: "error", signal: AbortSignal.timeout(10_000),
  })
  const result = await response.json().catch(() => ({})) as Record<string, unknown>
  if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : `The Helios hub answered ${path} with ${response.status}.`)
  return result
}

/** False when the browser could not be started. Some openers stay alive with the browser, so silence counts as success. */
function openBrowser(url: string) {
  return new Promise<boolean>(resolve => {
    const child = spawn(process.platform === "darwin" ? "/usr/bin/open" : "xdg-open", [url], { stdio: "ignore", detached: true })
    const timer = setTimeout(() => resolve(true), 3000)
    const settle = (opened: boolean) => { clearTimeout(timer); resolve(opened) }
    child.once("error", () => settle(false))
    child.once("exit", code => settle(code === 0))
    child.unref()
  })
}

/** Trades the folder for a one-time code, so the page never sees the hub's own token. */
async function connectBrowser(address: Address, directory: string, serve: boolean) {
  const { code } = await call(address, "/web/launch", { directory })
  if (typeof code !== "string" || !code) throw new Error("The Helios hub did not return a launch code.")
  const origin = `http://127.0.0.1:${address.port}/`
  const url = `${origin}#code=${encodeURIComponent(code)}`
  if (!serve && await openBrowser(url)) return
  console.log(`${serve ? "" : "Helios could not open your browser.\n"}Open this one-time link on this computer:\n  ${url}\nOr open ${origin} and enter the code ${code}\nRun the same command again for a new link.`)
}

async function requireWeb(address: Address) {
  const health = await call(address, "/hub/health")
  if (health.web !== true) throw new Error("This Helios hub does not support the browser.")
  return health
}

async function requireFreePort(port: number) {
  const probe = createServer().listen(port, "127.0.0.1")
  try { await once(probe, "listening") }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EADDRINUSE") throw new Error(`Port ${port} is already in use. Choose another with --port.`)
    throw error
  }
  probe.close()
  await once(probe, "close")
}

/** Opens a folder in the hub another terminal owns. That terminal keeps control of when it stops. */
async function attach(pid: number, directory: string, serve: boolean) {
  const connection = readConnection(profile)
  const health = connection?.pid === pid && await requireWeb(connection).catch(() => undefined)
  if (!connection || !health || health.pid !== pid) {
    throw new Error(`Helios is already using ${profile} (pid ${pid}) but is not ready. If it is starting, try again shortly. Otherwise press Ctrl+C in its terminal first.`)
  }
  console.log(`Helios is already running at http://127.0.0.1:${connection.port}/ (pid ${pid}). Stop it from the terminal that started it.`)
  await connectBrowser(connection, directory, serve)
}

async function run(web: string, release: string, directory: string, port: number, serve: boolean) {
  if (port) await requireFreePort(port)
  const token = randomBytes(32).toString("hex")
  // A Helios terminal or agent passes its own hub's settings down. Keep only the user's executable overrides.
  const env = Object.fromEntries(Object.entries(process.env)
    .filter(([key]) => !key.startsWith("HELIOS_") || key.endsWith("_BIN") || key === "HELIOS_CLAUDE_CLI"))
  // Detached, so Ctrl+C reaches the hub once through stop() and not its agents directly.
  // The hub shuts down when the IPC channel closes, so it cannot outlive this process.
  const child = spawn(process.execPath, [server, "--web", web, "--data-dir", profile], {
    detached: true, stdio: ["ignore", "pipe", "inherit", "ipc"],
    env: { ...env, HELIOS_HUB_TOKEN: token, HELIOS_HUB_PORT: String(port), HELIOS_HUB_RELEASE: release },
  })
  const exited = new Promise<number>((resolve, reject) => {
    child.once("error", reject)
    child.once("exit", code => resolve(code ?? 1))
  })
  let stopping = false
  const stop = () => {
    if (stopping) return
    stopping = true
    console.log("\nStopping Helios…")
    child.kill("SIGTERM")
  }
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, stop)

  const listening = new Promise<number>(resolve => {
    createInterface({ input: child.stdout! }).on("line", line => {
      const match = /^Helios hub listening on 127\.0\.0\.1:(\d+)$/.exec(line)
      if (match) resolve(Number(match[1]))
      else console.log(line)
    })
  })
  const actualPort = await Promise.race([listening, exited.then(() => undefined)])
  if (actualPort === undefined) {
    if (stopping) return
    throw new Error("Helios could not start.")
  }
  const pid = child.pid!
  try {
    const address = { port: actualPort, token }
    await requireWeb(address)
    // Lets a second `helios` open another folder here instead of starting a second hub.
    writePrivateJson(connectionPath(profile), { ...address, pid, release, startedAt: Date.now() })
    console.log(`Helios is running at http://127.0.0.1:${actualPort}/\nChats and settings are kept in ${profile}, separate from the desktop app.\nClosing the browser tab leaves Helios running. Press Ctrl+C here to stop it.`)
    await connectBrowser(address, directory, serve)
  } catch (error) {
    if (!stopping) {
      stop()
      await exited
      throw error
    }
  } finally {
    const code = await exited
    if (readConnection(profile)?.pid === pid) rmSync(connectionPath(profile), { force: true })
    if (code && !stopping) process.exitCode = code
  }
}

export async function main(args: string[], { web, version }: { web: string, version: string }) {
  try {
    const options = parse(args)
    if (options === "help") return console.log(help)
    if (options === "version") return console.log(version)
    const { directory, port, serve } = options
    const owner = lockOwner(profile)
    if (owner) await attach(owner.pid, directory, serve)
    else await run(web, version, directory, port, serve)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
