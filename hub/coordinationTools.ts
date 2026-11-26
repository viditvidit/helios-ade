export const delegateTool = {
  name: "helios_delegate_task",
  description: "Start a linked chat for a bounded task only when the user asks for another agent. Use plan for a read-only review. The tool can return a result in this turn if the child can run alongside it. Use that result to finish the original request. If only a receipt is ready, finish independent work and leave the final answer for the Helios continuation. If the named target is unavailable, report its reason and keep its assigned work pending.",
  inputSchema: {
    type: "object", additionalProperties: false, required: ["id", "prompt"],
    properties: {
      id: { type: "string", description: "Stable request ID for retries" },
      prompt: { type: "string" },
      computerId: { type: "string", description: "Mapped computer ID (the ID in @device:<id> when the user names the target). Defaults to the current computer." },
      projectFolder: { type: "string", description: "Exact registered directory on the target computer" },
      modelId: { type: "string", description: "Account-qualified model ID on the target computer; defaults to the current model" },
      reasoningEffort: { type: "string", description: "Pass the requested reasoning effort here using a supported value from the target model." },
      mode: { enum: ["plan", "build"], description: "Use plan for a read-only task on a supported agent" },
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

const projectTarget = {
  hostId: { type: "string", description: "Computer ID from the Helios project folder list" },
  directory: { type: "string", description: "Exact registered directory on that computer" },
}

export const projectReadTool = {
  name: "helios_project_read",
  description: "Inspect a registered project folder on another computer. For Codex this tool is cross-computer only. ACP agents may also use it when a native read is unavailable. Prefer native reads on the current computer. Use a root-relative path for file, diff, or listing. Use changes to discover modified paths before reading diffs.",
  annotations: { readOnlyHint: true },
  inputSchema: {
    type: "object", additionalProperties: false, required: ["hostId", "directory", "operation"],
    properties: { ...projectTarget, operation: { enum: ["list", "search", "file", "changes", "diff"] }, path: { type: "string" },
      query: { type: "string" }, contents: { type: "boolean" }, staged: { type: "boolean" }, untracked: { type: "boolean" } },
  },
}

export const projectExecTool = {
  name: "helios_project_exec",
  description: "Run one bounded sandboxed edit or command in another registered project folder. For Codex the target must be on another computer. Use native tools for the active checkout and for reads on its computer. This sandbox has no network access. Use a native turn on the target checkout for Git branch creation, staging, commits, and pushes. If pending, repeat the exact same call with the same ID to get its result. Never retry an uncertain command with a new ID.",
  inputSchema: {
    type: "object", additionalProperties: false, required: ["hostId", "directory", "id", "command"],
    properties: { ...projectTarget, id: { type: "string", description: "Stable operation ID for this turn" },
      cwd: { type: "string", description: "Working directory relative to the registered folder, defaults to its root" },
      command: { type: "array", items: { type: "string" }, description: "Executable and arguments as an argv array" } },
  },
}
