import type { ChatPermission } from "./runner.js"
import type { AcpProviderKind, AgentMode } from "./runtime.js"

export function isSupervisedMode(mode?: string) {
  return mode === "default" || mode === "supervised"
}

/** Explicit native modes take precedence. Older clients also recorded the implicit supervised default. */
export function resolveAcpMode(kind: AcpProviderKind, modes: readonly AgentMode[], permission?: ChatPermission, requested?: string) {
  const automatic = permission === "workspace-auto" && kind !== "cursor"
  if (requested && !(automatic && isSupervisedMode(requested))) return requested
  const preferred = kind === "cursor" ? ["agent"] : automatic
    ? ["auto", ...(kind === "claude" ? ["acceptEdits"] : []), "default", "supervised"]
    : ["default", "supervised"]
  return preferred.find(id => modes.some(mode => mode.id === id))
}
