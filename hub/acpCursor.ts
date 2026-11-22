import { randomUUID } from "node:crypto"
import { records, string } from "./acp.ts"
import type { NativeItem } from "../src/shared/runtime.ts"
import type { AcpApproval } from "./acp.ts"


export function cursorApproval(method: string, params: Record<string, unknown>): AcpApproval | undefined {
  if (method === "cursor/create_plan" && typeof params.plan === "string") return {
    method, details: params.plan,
    options: [{ id: "accept", label: "Approve plan" }, { id: "decline", label: "Decline plan" }],
    respond: input => ({ outcome: { outcome: input.decision === "accept" ? "accepted" : input.decision === "decline" ? "rejected" : "cancelled" } }),
  }
  if (method !== "cursor/ask_question") return
  const questions = records(params.questions).map(q => ({
    id: string(q.id) ?? "", question: string(q.prompt) ?? "", multiple: q.allowMultiple === true,
    options: records(q.options).flatMap(option => typeof option.id === "string" && typeof option.label === "string" ? [{ id: option.id, label: option.label }] : []),
  }))
  if (!questions.length || questions.some(q => !q.id || !q.question || !q.options.length)) return
  return {
    method, details: string(params.title) ?? "", questions,
    respond: input => ({ outcome: input.decision === "cancel" ? { outcome: "cancelled" } : {
      outcome: "answered", answers: questions.map(q => ({ questionId: q.id, selectedOptionIds: input.answers?.[q.id]?.answers })),
    } }),
  }
}

export function cursorItem(method: string, params: Record<string, unknown>): NativeItem | undefined {
  if (method === "cursor/task") return {
    id: string(params.toolCallId) ?? randomUUID(), type: "mcpToolCall", childAgent: true, tool: string(params.description) ?? "Cursor subagent",
    aggregatedOutput: string(params.prompt), status: typeof params.durationMs === "number" ? "completed" : "running",
  }
  if (method === "cursor/generate_image") return {
    id: string(params.toolCallId) ?? randomUUID(), type: "mcpToolCall", tool: "Generated image",
    aggregatedOutput: string(params.filePath) ?? string(params.description),
  }
}

export function cursorTodos(params: Record<string, unknown>, previous: NativeItem | undefined): NativeItem {
  const todos = new Map<string, { text: string; status: string }>(params.merge === true && Array.isArray(previous?.result) ? previous.result : [])
  for (const item of records(params.todos)) {
    if (typeof item.id === "string" && typeof item.content === "string") todos.set(item.id, { text: item.content, status: string(item.status) ?? "pending" })
  }
  return { id: "cursor-todos", type: "mcpToolCall", tool: "Todos", result: [...todos],
    aggregatedOutput: [...todos.values()].map(item => `[${item.status}] ${item.text}`).join("\n") }
}
