import { execFile } from "node:child_process"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

/** The exact command runtime.ts gives each agent for its context server. */
const contextServer = `${process.execPath} ${fileURLToPath(new URL("./contextMcp.ts", import.meta.url))}`
/** Codex's own helper, which stays up after a turn and exits with its app-server. */
const codeModeHost = /^\/[^ ]*\/codex-code-mode-host( |$)/

/**
 * Whether an app-server runs nothing beyond itself, its helper and Helios's own context servers. A command the agent left
 * running, such as a dev server, or a user's MCP server keeps it open.
 */
export async function onlyContextServers(pid: number) {
  const { stdout } = await promisify(execFile)("ps", ["-axo", "pid=,ppid=,command="], { timeout: 5000, maxBuffer: 16 * 1024 * 1024 })
  const children = new Map<number, { pid: number; command: string }[]>()
  for (const line of stdout.split("\n")) {
    const match = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)
    if (!match) continue
    const parent = Number(match[2])
    children.set(parent, [...children.get(parent) ?? [], { pid: Number(match[1]), command: match[3] }])
  }
  const pending = [pid]
  for (const parent of pending) for (const child of children.get(parent) ?? []) {
    if (child.command.trimEnd() !== contextServer && !codeModeHost.test(child.command)) return false
    pending.push(child.pid)
  }
  return true
}
