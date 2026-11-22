import { record, records, string } from "./acp.ts"
import type { AcpApproval } from "./acp.ts"
import type { AccountView } from "../src/shared/runtime.ts"

export const antigravityResume = "session/resume"

export function antigravityEnvironment(account: AccountView): NodeJS.ProcessEnv {
  return {
    GEMINI_HOME: account.home,
    AGY_ACP_FORCE_FILE_STORAGE: "1",
    AGY_CLI_DISABLE_AUTO_UPDATE: "1",
    ...(process.platform !== "win32" ? { BROWSER: "/usr/bin/false" } : {}),
    // Antigravity uses its file-backed Google profile in SSH environments.
    SSH_CONNECTION: process.env.SSH_CONNECTION ?? "127.0.0.1 0 127.0.0.1 0",
  }
}

export function antigravitySteering(version: unknown) {
  const [, major = "0", minor = "0"] = string(version)?.match(/^(\d+)\.(\d+)\.\d+/) ?? []
  return +major > 1 || (+major === 1 && +minor >= 5)
}

export function verifyAntigravityVersion(output: string) {
  const version = output.match(/\b(\d+)\.(\d+)\.(\d+)\b/)
  const [, major = "0", minor = "0", patch = "0"] = version ?? []
  if (+major < 1 || (+major === 1 && (+minor < 5 || (+minor === 5 && +patch < 12)))) {
    throw new Error("Antigravity CLI 1.5.12 or later is required")
  }
}

export function antigravityQuestion(params: Record<string, unknown>): AcpApproval | undefined {
  const tool = record(params.toolCall)
  const id = string(tool.toolCallId)
  if (!id?.startsWith("interaction_")) return
  const options = records(params.options).flatMap(option => {
    const id = string(option.optionId)
    return id ? [{ id, label: string(option.name)?.trim() || id }] : []
  })
  if (!options.length || new Set(options.map(option => option.id)).size !== options.length) return
  return {
    method: "session/request_permission", details: "",
    questions: [{ id, question: string(tool.title) ?? "Choose an option", options }],
    respond: input => ({ outcome: input.decision === "cancel"
      ? { outcome: "cancelled" }
      : { outcome: "selected", optionId: input.answers?.[id]?.answers[0] } }),
  }
}

export function antigravityToolTitle(update: Record<string, unknown>) {
  const title = string(update.title)
  if (title && /^(?:(?:Running|Run) )?(?:start_subagent|invoke_subagent)\??$/.test(title) && record(update._meta).is_mcp_tool_call !== true) {
    return "Antigravity subagent"
  }
  return title
}
