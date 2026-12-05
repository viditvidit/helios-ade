import { isAbsolute } from "node:path"
import { record } from "./acp.ts"

export type AcpConfig = {
  binary: string
  acpArgs: string[]
  registryId?: string
  registryVersion?: string
  env?: Record<string, string>
  keyNames?: string[]
  authMethod?: string
}

export function customAcpConfig(value: unknown): AcpConfig {
  const { binary, args = [] } = record(value)
  if (typeof binary !== "string" || !binary || binary.length > 4096 ||
    /[\0\r\n]/.test(binary) || (!isAbsolute(binary) && !/^[a-zA-Z0-9_][\w.-]*$/.test(binary))) {
    throw new Error("Enter an absolute executable path or a command on this computer’s PATH")
  }
  if (!Array.isArray(args) || args.length > 64 ||
    !args.every(arg => typeof arg === "string" && arg.length <= 4096 && !arg.includes("\0"))) {
    throw new Error("Enter up to 64 literal arguments")
  }
  return { binary, acpArgs: args }
}

export function storedAcpConfig(value: unknown): AcpConfig | undefined {
  return typeof value === "string" ? JSON.parse(value) as AcpConfig : undefined
}

export function publicAcpConfig(value: unknown) {
  const config = storedAcpConfig(value)
  if (!config) return {}
  const { binary, acpArgs, registryId, registryVersion, keyNames, authMethod } = config
  return { binary, acpArgs, registryId, registryVersion, keySaved: Boolean(keyNames?.length), authMethod }
}
