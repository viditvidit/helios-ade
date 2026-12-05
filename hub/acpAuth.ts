import { record, records, string } from "./acp.ts"
import type { AcpAuthMethod } from "../src/shared/runtime.ts"

const envName = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/
const reservedEnv = /^(?:HELIOS_|PATH$|HOME$|NODE_OPTIONS$|LD_|DYLD_)/i
const literalArgs = (args: unknown): args is string[] => Array.isArray(args) && args.length <= 64 &&
  args.every(arg => typeof arg === "string" && arg.length <= 4096 && !arg.includes("\0"))

export function acpWebUrl(value: unknown) {
  if (typeof value !== "string" || value.length > 8192) return
  try {
    const url = new URL(value)
    if (url.protocol === "https:" && !url.username && !url.password) return url
  } catch { /* Malformed address. */ }
}

/** Terminal sign-in reruns the agent's own executable with the method's extra arguments and environment. */
export function terminalLaunch(method: Record<string, unknown>) {
  const meta = record(method._meta)
  const terminal = method.type === "terminal" ? method : meta["terminal-auth"] ?? meta.terminal
  if (!terminal) return
  const { args = [], env } = record(terminal)
  if (!literalArgs(args)) return
  return {
    args,
    env: Object.fromEntries(Object.entries(record(env)).filter(([name, value]) =>
      envName.test(name) && !reservedEnv.test(name) && typeof value === "string" && !value.includes("\0"))) as Record<string, string>,
  }
}

export function acpAuthMethods(methods: Record<string, unknown>[]): AcpAuthMethod[] {
  return methods.slice(0, 32).flatMap(method => {
    const id = string(method.id)
    const type = terminalLaunch(method) ? "terminal" : method.type === "env_var" ? "env_var" : (method.type ?? "agent") === "agent" ? "agent" : undefined
    if (!id || id.length > 128 || !type) return []
    const envVarNames = type === "env_var" ? records(method.vars).flatMap(variable => {
      const name = string(variable.name)
      return name && envName.test(name) && !reservedEnv.test(name) ? [name] : []
    }).slice(0, 16) : []
    const link = acpWebUrl(method.link)?.href
    return [{
      id, type, name: string(method.name)?.trim().slice(0, 160) || id, description: string(method.description)?.slice(0, 1024),
      ...(envVarNames.length ? { envVarNames } : {}), ...(link ? { link } : {}),
    }]
  })
}
