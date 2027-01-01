#!/usr/bin/env node
// Local stdio MCP server for outside assistants.
// Connects to the running Helios hub over loopback and exposes a bounded tool set.
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { createInterface } from "node:readline"
import { callMcpTool, mcpTools, type McpOptions } from "./mcpTools.ts"

const SERVER_INFO = { name: "helios", version: "0.1.0" }
const SERVER_INSTRUCTIONS = "Access scoped Helios projects and chats on this computer. Approvals, questions, and reconciliation stay in Helios."

const USAGE = `Usage: node hub/mcp.ts [options]
       helios mcp [options]

Local stdio MCP server for outside assistants talking to a running Helios hub.

Options:
  --project <id|name|dir>  Restrict access to a project (repeatable; or set HELIOS_MCP_PROJECTS)
  --read-only              Expose read-only tools only (or set HELIOS_MCP_READ_ONLY=1)
  --data-dir <path>        Helios hub data directory (default: ~/.helios/hub, or HELIOS_HUB_DATA_DIR)
  -h, --help               Show this help text
`

function envProjects(): string[] {
  const raw = process.env.HELIOS_MCP_PROJECTS
  if (!raw) return []
  return raw.split(",").map(item => item.trim()).filter(Boolean)
}

function envReadOnly(): boolean {
  const raw = process.env.HELIOS_MCP_READ_ONLY?.trim().toLowerCase()
  return raw === "1" || raw === "true" || raw === "yes"
}

export function parseMcpArgs(args: string[], defaultDataDir = join(homedir(), ".helios/hub")): McpOptions & { help: boolean } {
  let dataDir = process.env.HELIOS_HUB_DATA_DIR?.trim() || defaultDataDir
  const projects = envProjects()
  let readOnly = envReadOnly()
  let help = false

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === "-h" || arg === "--help") {
      help = true
    } else if (arg === "--read-only") {
      readOnly = true
    } else if (arg === "--data-dir") {
      const value = args[++i]
      if (!value || value.startsWith("-")) throw new Error("Missing value for --data-dir")
      dataDir = value
    } else if (arg === "--project") {
      const value = args[++i]
      if (!value || value.startsWith("-")) throw new Error("Missing value for --project")
      projects.push(value.trim())
    } else {
      throw new Error(`Unknown option: ${arg}`)
    }
  }
  return { dataDir: resolve(dataDir), projects: [...new Set(projects)], readOnly, help }
}

type JsonRpcRequest = {
  jsonrpc?: string
  id?: string | number | null
  method?: string
  params?: {
    protocolVersion?: string
    name?: string
    arguments?: unknown
  }
}

export async function serveMcp(args: string[], defaultDataDir?: string): Promise<void> {
  const parsed = parseMcpArgs(args, defaultDataDir)
  if (parsed.help) {
    process.stdout.write(USAGE)
    return
  }
  const options: McpOptions = { dataDir: parsed.dataDir, projects: parsed.projects, readOnly: parsed.readOnly }
  const tools = mcpTools(options.readOnly)
  const allowedTools = new Set(tools.map(tool => tool.name))
  const pending = new Set<Promise<void>>()

  const send = (id: string | number | null, body: object) => {
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, ...body })}\n`)
  }

  const handleLine = async (line: string) => {
    if (!line.trim()) return
    let request: JsonRpcRequest
    try {
      request = JSON.parse(line) as JsonRpcRequest
    } catch {
      send(null, { error: { code: -32700, message: "Parse error" } })
      return
    }
    if (!request || typeof request !== "object" || request.id === undefined) return

    const id = request.id
    if (request.method === "initialize") {
      send(id, {
        result: {
          protocolVersion: request.params?.protocolVersion ?? "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
          instructions: SERVER_INSTRUCTIONS,
        },
      })
      return
    }
    if (request.method === "ping") {
      send(id, { result: {} })
      return
    }
    if (request.method === "tools/list") {
      send(id, { result: { tools } })
      return
    }
    if (request.method === "tools/call") {
      const name = request.params?.name
      if (typeof name !== "string" || !allowedTools.has(name)) {
        send(id, { error: { code: -32601, message: `Tool "${String(name ?? "")}" is unavailable.` } })
        return
      }
      try {
        const data = await callMcpTool(name, request.params?.arguments, options)
        send(id, { result: { content: [{ type: "text", text: JSON.stringify(data) }] } })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        send(id, { result: { isError: true, content: [{ type: "text", text: message }] } })
      }
      return
    }
    send(id, { error: { code: -32601, message: `Method not found: ${String(request.method ?? "")}` } })
  }

  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
  await new Promise<void>(resolveClose => {
    rl.on("line", line => {
      const task = handleLine(line).finally(() => pending.delete(task))
      pending.add(task)
    })
    rl.on("close", () => resolveClose())
  })
  if (pending.size) await Promise.allSettled(pending)
}

if (import.meta.main) {
  serveMcp(process.argv.slice(2)).catch(error => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  })
}
