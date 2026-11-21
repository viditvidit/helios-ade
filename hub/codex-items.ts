import type { TranscriptPart } from "../src/shared/runner.ts"
import { proposedPlanText } from "../src/shared/runtime.ts"

export type SourceMessage = { role: string; text: string; images?: string[]; time?: number; phase?: "commentary" | "reasoning"; part?: TranscriptPart }
const textContent = (value: unknown): string => typeof value === "string" ? value : Array.isArray(value)
  ? value.map(part => typeof part === "string" ? part : typeof part?.text === "string" ? part.text : "").filter(Boolean).join("\n\n") : ""

// Completed native items contain the display-level tools hidden by exec wrappers.
export function codexItem(value: unknown, time?: number): SourceMessage | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return
  const item = value as Record<string, unknown>
  // Codex emits plans as their own completed items, not AgentMessage content.
  if (item.type === "Plan" && typeof item.text === "string") return {
    role: "assistant", text: proposedPlanText(item.text), time,
  }
  if (item.type === "UserMessage" || item.type === "AgentMessage") return {
    role: item.type === "UserMessage" ? "user" : "assistant", text: textContent(item.content), time,
    ...(item.phase === "commentary" ? { phase: "commentary" } : {}),
  }
  if (item.type === "Reasoning") return { role: "assistant", text: textContent(item.summary_text), time, phase: "reasoning" }
  let name = "", output = ""
  const status = typeof item.status === "string" ? item.status : "completed"
  if (item.type === "CommandExecution") {
    const commands = Array.isArray(item.parsed_cmd) ? item.parsed_cmd : []
    name = commands.some(command => command?.type === "read" || command?.type === "list_files") ? "Read files"
      : commands.some(command => command?.type === "search") ? "Searched files" : "Ran commands"
    output = [Array.isArray(item.command) ? item.command.at(-1) : item.command, item.aggregated_output].filter(value => typeof value === "string").join("\n\n")
  } else if (item.type === "FileChange") {
    name = "Edited files"
    output = item.changes && typeof item.changes === "object" ? Object.keys(item.changes).join("\n") : ""
  } else if (item.type === "McpToolCall") {
    const tool = typeof item.tool === "string" ? item.tool : "tool"
    if (tool.includes("update_running_summary")) return
    name = `Used ${typeof item.server === "string" ? item.server.replace(/^mcp__/, "").replaceAll("_", " ") : "an integration"}`
    const result = item.result && typeof item.result === "object" ? item.result as Record<string, unknown> : {}
    output = [tool, textContent(result.content)].filter(Boolean).join("\n\n")
  } else if (item.type === "Extension" || item.type === "WebSearch") {
    name = "Searched the web"
    output = typeof item.query === "string" ? item.query : ""
  } else if (item.type === "ContextCompaction") name = "Context compacted"
  if (!name) return
  return { role: "assistant", text: "", time, part: { type: "tool", name, status, output } }
}
