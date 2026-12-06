import { realpathSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import type { AccountView } from "../src/shared/runtime.ts"
import { acpBinary } from "./acpAgent.ts"

// Known ACP launch commands also work offline, independently of the registry.
const agents = [
  { id: "opencode", name: "OpenCode", command: "opencode", args: ["acp"], extra: () => join(homedir(), ".opencode/bin/opencode") },
  { id: "github-copilot-cli", name: "GitHub Copilot", command: "copilot", args: ["--acp"] },
  { id: "gemini", name: "Gemini CLI", command: "gemini", args: ["--acp"] },
  { id: "goose", name: "goose", command: "goose", args: ["acp"] },
  { id: "auggie", name: "Auggie CLI", command: "auggie", args: ["--acp"] },
]

function resolveCommand(binary: string) {
  try { return acpBinary({ id: "", home: "", name: binary, source: "managed", providerKind: "acp", binary }) }
  catch { return undefined }
}

function commandKey(binary: string, args: string[] = []) {
  try { return JSON.stringify([realpathSync(binary), args]) }
  catch { return undefined }
}

export function discoverAcpAgents(accounts: AccountView[]) {
  const connected = new Set(accounts.flatMap(account => {
    if (account.providerKind !== "acp" || !account.binary) return []
    const binary = resolveCommand(account.binary)
    const key = binary && commandKey(binary, account.acpArgs)
    return key ? [key] : []
  }))
  return agents.flatMap(({ id, name, command, args, extra }) => {
    const binary = resolveCommand(command) ?? (extra && resolveCommand(extra()))
    if (!binary) return []
    const key = commandKey(binary, args)
    return [{ id, name, binary, connected: key !== undefined && connected.has(key), args }]
  })
}
