export const assignTool = {
  name: "helios_assign_task", description: "As this chat's lead, assign a bounded task to an existing worker in an isolated workspace. Returns a durable receipt; do not wait in a loop. Use helios_team_status for results. Integration requires user review in Team.",
  inputSchema: { type: "object", properties: { id: { type: "string", description: "Stable command ID for retries" }, workerId: { type: "string" }, prompt: { type: "string" }, mode: { type: "string", enum: ["plan", "build"] } }, required: ["id", "workerId", "prompt", "mode"], additionalProperties: false },
}
export const statusTool = { name: "helios_team_status", description: "Read the chat's participants and assignment results. No agent is launched.", annotations: { readOnlyHint: true }, inputSchema: { type: "object", properties: {}, additionalProperties: false } }
