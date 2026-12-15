// Read-only discovery of MCP server entries from installed agents' native configurations on the hub computer.
// Never modifies native configs and never copies secret values silently.
import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { record } from "./acp.ts"
import { sanitizeMcpServerName, type McpDiscoveredServer } from "../src/shared/mcp.ts"

const SECRET_KEY_PATTERN = /(?:key|token|secret|pass|pwd|auth|bearer|cred|cookie|private|signature|cert)/i
const HELIOS_INTERNAL = new Set(["helios_context", "helios_mcp"])

function isSecretKey(key: string) {
  return SECRET_KEY_PATTERN.test(key)
}

function splitEnv(raw: unknown): { env?: Record<string, string>; secretEnvKeys: string[] } {
  const obj = record(raw)
  const env: Record<string, string> = {}
  const secretEnvKeys: string[] = []
  for (const [key, value] of Object.entries(obj)) {
    if (!key || typeof value !== "string") continue
    if (isSecretKey(key)) secretEnvKeys.push(key)
    else env[key] = value
  }
  return { ...(Object.keys(env).length ? { env } : {}), secretEnvKeys: secretEnvKeys.sort() }
}

function fromJsonServers(source: string, path: string, rawServers: unknown): Omit<McpDiscoveredServer, "alreadyImported">[] {
  const servers = record(rawServers)
  const results: Omit<McpDiscoveredServer, "alreadyImported">[] = []
  for (const [rawName, entryValue] of Object.entries(servers)) {
    if (!rawName || HELIOS_INTERNAL.has(rawName)) continue
    const entry = record(entryValue)
    const name = sanitizeMcpServerName(rawName)
    const url = typeof entry.url === "string" ? entry.url.trim()
      : typeof entry.serverUrl === "string" ? entry.serverUrl.trim() : undefined
    const command = typeof entry.command === "string" ? entry.command.trim() : undefined
    if (url && /^https?:\/\//i.test(url)) {
      const headers = record(entry.headers)
      const secretEnvKeys = Object.keys(headers).filter(key => isSecretKey(key) || key.toLowerCase() === "authorization")
      results.push({ key: `${source}:${path}:${rawName}`, source, sourcePath: displayPath(path), name, transport: "http", url, secretEnvKeys })
    } else if (command) {
      const args = Array.isArray(entry.args) ? entry.args.filter((a): a is string => typeof a === "string") : []
      const { env, secretEnvKeys } = splitEnv(entry.env)
      results.push({ key: `${source}:${path}:${rawName}`, source, sourcePath: displayPath(path), name, transport: "stdio", command, args, env, secretEnvKeys })
    }
  }
  return results
}

function readJsonFile(path: string): Record<string, unknown> | undefined {
  if (!existsSync(path)) return undefined
  try { return record(JSON.parse(readFileSync(path, "utf8"))) }
  catch { return undefined }
}

function unquoteToml(value: string): string {
  const trimmed = value.trim()
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    const inner = trimmed.slice(1, -1)
    return trimmed.startsWith('"') ? inner.replace(/\\(["\\ntr])/g, (_, ch: string) => ch === "n" ? "\n" : ch === "t" ? "\t" : ch === "r" ? "\r" : ch) : inner
  }
  return trimmed
}

function parseTomlStringArray(raw: string): string[] {
  const inner = raw.trim().replace(/^\[/, "").replace(/\]$/, "")
  const items: string[] = []
  const pattern = /"(?:[^"\\]|\\.)*"|'(?:[^'])*'/g
  for (const match of inner.matchAll(pattern)) items.push(unquoteToml(match[0]))
  return items
}

function parseTomlInlineTable(raw: string): Record<string, string> {
  const inner = raw.trim().replace(/^\{/, "").replace(/\}$/, "")
  const out: Record<string, string> = {}
  const pattern = /([A-Za-z0-9_.-]+|"[^"]+")\s*=\s*("(?:[^"\\]|\\.)*"|'(?:[^'])*')/g
  for (const match of inner.matchAll(pattern)) out[unquoteToml(match[1])] = unquoteToml(match[2])
  return out
}

/** Minimal read-only TOML extractor for `[mcp_servers.<name>]` sections in Codex `config.toml`. */
function readCodexToml(path: string): Omit<McpDiscoveredServer, "alreadyImported">[] {
  if (!existsSync(path)) return []
  let text: string
  try { text = readFileSync(path, "utf8") } catch { return [] }
  const sections = new Map<string, { command?: string; args?: string[]; url?: string; env: Record<string, string> }>()
  let current: { name: string; sub?: string } | undefined
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/(^|\s)#.*$/, "").trim()
    if (!line) continue
    const header = /^\[([^\]]+)\]$/.exec(line)
    if (header) {
      const parts = header[1].trim().split(".").map(part => unquoteToml(part.trim()))
      if (parts[0] === "mcp_servers" && parts[1]) {
        current = { name: parts[1], sub: parts[2] }
        if (!sections.has(parts[1])) sections.set(parts[1], { env: {} })
      } else current = undefined
      continue
    }
    if (!current) continue
    const eq = line.indexOf("=")
    if (eq <= 0) continue
    const key = unquoteToml(line.slice(0, eq).trim())
    const value = line.slice(eq + 1).trim()
    const target = sections.get(current.name)!
    if (current.sub === "env") {
      if (value.startsWith('"') || value.startsWith("'")) target.env[key] = unquoteToml(value)
    } else if (!current.sub) {
      if (key === "command") target.command = unquoteToml(value)
      else if (key === "url") target.url = unquoteToml(value)
      else if (key === "args" && value.startsWith("[")) target.args = parseTomlStringArray(value)
      else if (key === "env" && value.startsWith("{")) Object.assign(target.env, parseTomlInlineTable(value))
    }
  }
  const results: Omit<McpDiscoveredServer, "alreadyImported">[] = []
  for (const [rawName, entry] of sections) {
    if (HELIOS_INTERNAL.has(rawName)) continue
    const name = sanitizeMcpServerName(rawName)
    if (entry.url && /^https?:\/\//i.test(entry.url)) {
      results.push({ key: `Codex:${path}:${rawName}`, source: "Codex", sourcePath: displayPath(path), name, transport: "http", url: entry.url, secretEnvKeys: [] })
    } else if (entry.command) {
      const { env, secretEnvKeys } = splitEnv(entry.env)
      results.push({ key: `Codex:${path}:${rawName}`, source: "Codex", sourcePath: displayPath(path), name, transport: "stdio", command: entry.command, args: entry.args ?? [], env, secretEnvKeys })
    }
  }
  return results
}

function displayPath(path: string) {
  const home = homedir()
  return path.startsWith(home + "/") ? `~/${path.slice(home.length + 1)}` : path
}

export function discoverNativeMcpServers(existing: Array<{ name: string; command?: string; args?: string[]; url?: string }>): McpDiscoveredServer[] {
  const home = homedir()
  const codexHome = process.env.CODEX_HOME || join(home, ".codex")
  const claudeDir = process.env.CLAUDE_CONFIG_DIR || join(home, ".claude")
  const found: Omit<McpDiscoveredServer, "alreadyImported">[] = [
    ...readCodexToml(join(codexHome, "config.toml")),
    ...fromJsonServers("Claude Code", join(home, ".claude.json"), readJsonFile(join(home, ".claude.json"))?.mcpServers),
    ...fromJsonServers("Claude Code", join(claudeDir, "settings.json"), readJsonFile(join(claudeDir, "settings.json"))?.mcpServers),
    ...fromJsonServers("Claude Code", join(home, ".mcp.json"), readJsonFile(join(home, ".mcp.json"))?.mcpServers),
    ...fromJsonServers("Cursor", join(home, ".cursor", "mcp.json"), readJsonFile(join(home, ".cursor", "mcp.json"))?.mcpServers),
  ]
  const existingNames = new Set(existing.map(server => server.name.toLowerCase()))
  const existingUrls = new Set(existing.map(server => server.url).filter(Boolean))
  const existingCmds = new Set(existing.filter(server => server.command).map(server => JSON.stringify([server.command, server.args ?? []])))
  return found.map(entry => ({
    ...entry,
    alreadyImported: existingNames.has(entry.name.toLowerCase()) ||
      (Boolean(entry.url) && existingUrls.has(entry.url)) ||
      (Boolean(entry.command) && existingCmds.has(JSON.stringify([entry.command, entry.args ?? []]))),
  }))
}
