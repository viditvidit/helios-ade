export const delegateTool = {
  name: "helios_delegate_task",
  description: "Start a linked chat for a bounded task in this project. It returns a receipt immediately. End your turn if you need the result; Helios will resume this chat when the child settles. The target checkout must already contain any code the child needs.",
  inputSchema: {
    type: "object", additionalProperties: false, required: ["id", "prompt"],
    properties: {
      id: { type: "string", description: "Stable request ID for retries" },
      prompt: { type: "string" },
      computerId: { type: "string", description: "Mapped computer ID; defaults to the current computer" },
      modelId: { type: "string", description: "Account-qualified model ID on the target computer; defaults to the current model" },
      worktree: { type: "boolean", description: "Use a dedicated Git worktree when requested" },
    },
  },
}

export const delegationStatusTool = {
  name: "helios_delegation_status",
  description: "Read this chat’s delegations and available targets. No agent is launched. Do not poll in a loop.",
  annotations: { readOnlyHint: true },
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
}
