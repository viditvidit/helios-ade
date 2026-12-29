import type { ChatPermission, Mode } from "./runner.js"
import type { AcpProviderKind, AgentMode, ProviderKind } from "./runtime.js"

export function isSupervisedMode(mode?: string) {
  return mode === "default" || mode === "supervised"
}

// Only accept "default" when the session identifies it as Agent.
export function cursorAgentMode(modes: readonly AgentMode[]) {
  return modes.find(mode => mode.id === "agent")?.id
    ?? modes.find(mode => mode.id === "default" && mode.name === "Agent")?.id
}

/** Explicit native modes take precedence. Older clients also recorded the implicit supervised default. */
export function resolveAcpMode(kind: AcpProviderKind, modes: readonly AgentMode[], permission?: ChatPermission, requested?: string) {
  if (kind === "cursor") return requested ?? cursorAgentMode(modes)
  const automatic = kind !== "acp" && permission === "workspace-auto"
  if (requested && !(automatic && isSupervisedMode(requested))) return requested
  if (kind === "acp") return undefined
  const preferred = automatic
    ? ["auto", ...(kind === "claude" ? ["acceptEdits"] : []), "default", "supervised"]
    : ["default", "supervised"]
  return preferred.find(id => modes.some(mode => mode.id === id))
}

/** One entry of the composer's single mode selector and the settings it applies to the chat. */
export type ComposerMode = { value: string; label: string; description?: string; settings: { mode: Mode; agentMode?: string; permission?: ChatPermission } }

const cursorAutoMode = "agent+auto"
const codexModes: ComposerMode[] = [
  { value: "plan", label: "Plan", description: "Read-only planning", settings: { mode: "plan" } },
  { value: "ask", label: "Ask", description: "Show approval requests from the agent", settings: { mode: "build", permission: "ask" } },
  { value: "auto-review", label: "Auto-review", description: "Let Codex review escalation requests", settings: { mode: "build", permission: "auto-review" } },
  { value: "auto", label: "Auto (sandboxed)", description: "Use workspace access without prompting for escalation", settings: { mode: "build", permission: "auto" } },
  { value: "full", label: "Full access", description: "Run without workspace or network sandboxing", settings: { mode: "build", permission: "full" } },
]

/** Codex offers Helios Plan and permissions; ACP agents offer their native modes, and Cursor adds auto-approval since it has no native auto mode. */
export function composerModes(kind: ProviderKind | undefined, modes: readonly AgentMode[], autoReview?: boolean): ComposerMode[] {
  if (!kind || kind === "codex") return codexModes.filter(mode => mode.value !== "auto-review" || autoReview)
  const agent = kind === "cursor" ? cursorAgentMode(modes) : undefined
  return modes.flatMap(({ id, name }): ComposerMode[] => {
    const native: ComposerMode = { value: id, label: name, settings: { mode: "build", agentMode: id, permission: kind !== "acp" && kind !== "cursor" && (id === "auto" || id === "acceptEdits") ? "workspace-auto" : "ask" } }
    return id === agent
      ? [native, { value: cursorAutoMode, label: "Agent · auto-approve workspace", settings: { mode: "build", agentMode: id, permission: "workspace-auto" } }]
      : [native]
  })
}

/** The selector entry for the chat's saved settings. `permission` is already resolved for the model and `agentMode` is the resolved native mode. */
export function composerModeValue(kind: ProviderKind | undefined, state: { mode: Mode; permission: ChatPermission; agentMode?: string }, options: ComposerMode[], autoReview?: boolean) {
  if (!kind || kind === "codex") return state.mode === "plan" ? "plan" : state.permission === "workspace-auto" ? autoReview ? "auto-review" : "ask" : state.permission
  if (kind === "cursor" && state.permission === "workspace-auto") {
    return options.find(option => option.settings.agentMode === state.agentMode && option.settings.permission === state.permission)?.value ?? state.agentMode
  }
  return state.agentMode
}
