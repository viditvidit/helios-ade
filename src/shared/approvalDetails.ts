import type { Approval } from "./runtime.js"

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

const text = (value: unknown) => typeof value === "string" && value.trim() ? value : undefined

export function approvalFields(details: string) {
  try { return record(JSON.parse(details)) }
  catch { return {} }
}

export function isAcpPermission(approval: Approval) {
  return approval.method === "session/request_permission" &&
    (approval.providerKind === "cursor" || approval.providerKind === "antigravity")
}

export function acpPermissionSummary(approval: Approval, fields: Record<string, unknown>) {
  const antigravity = approval.providerKind === "antigravity"
  const args = record(fields.args)
  const rawInput = record(fields.rawInput)
  const title = text(fields.title)?.trim()
  const name = text(fields.name)
  const execution = fields.kind === "execute" || (antigravity && name === "run_command")
  const requestedCommand = text(fields.command) ?? (execution
    ? (antigravity ? text(args.CommandLine) ?? text(rawInput.CommandLine) : title)
    : undefined)
  const command = !antigravity && requestedCommand === title
    ? requestedCommand?.replace(/^`([\s\S]*)`$/, "$1")
    : requestedCommand
  const locations = Array.isArray(fields.locations) ? fields.locations : []
  const paths = [...new Set(locations.flatMap(location => {
    const path = text(record(location).path)
    return path ? [path] : []
  }))]
  return {
    execution, edit: fields.kind === "edit", command, paths,
    action: title && title !== requestedCommand ? title : command ? undefined : name?.replaceAll("_", " "),
    cwd: text(fields.cwd) ?? (antigravity ? text(args.Cwd) ?? text(rawInput.Cwd) : undefined),
  }
}
