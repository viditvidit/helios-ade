// Ask-first delegation: a new delegation waits for the user's answer on the shared hub approval card.
// The agent repeats the same call (same id) until the answer arrives, as it does for app actions.
import type { DelegationInput } from "../src/shared/delegation.ts"
import type { DelegationPolicy } from "../src/shared/hub.ts"
import type { StoredRun } from "./orchestrationStore.ts"
import type { Runtime } from "./runtime.ts"

type Request = { runId: string; input: string; state: "approval" | "allowed" | "declined" | "cancelled" }

/** Ask first always asks. Reviews and investigation asks only for work that changes files. A follow-up to a chat the user already approved does not ask again, unless it turns read-only work into a build. */
const needsApproval = (policy: DelegationPolicy | undefined, input: DelegationInput) => {
  const writes = input.mode !== "plan"
  if (typeof input.continueTaskId === "string") return policy?.mode === "read-only" && input.mode === "build"
  return policy?.mode === "suggest" || (policy?.mode === "read-only" && writes)
}

export class DelegationApprovals {
  private requests = new Map<string, Request>()
  private runtime: Runtime

  constructor(runtime: Runtime) {
    this.runtime = runtime
    const answer = runtime.answerProjectCommand
    runtime.answerProjectCommand = (id, decision) => {
      const request = this.requests.get(id)
      if (!request) return answer(id, decision)
      if (request.state === "approval") request.state = decision === "accept" ? "allowed" : decision === "cancel" ? "cancelled" : "declined"
    }
    const ended = runtime.projectRunEnded
    runtime.projectRunEnded = id => {
      ended(id)
      for (const [key, request] of this.requests) if (request.runId === id) this.requests.delete(key)
    }
  }

  /** Returns what to tell the agent while approval is pending or refused, or undefined once the delegation may start. */
  gate(run: StoredRun, policy: DelegationPolicy | undefined, input: DelegationInput) {
    if (!needsApproval(policy, input)) return
    if (typeof input.id !== "string" || !/^[\w-]{1,120}$/.test(input.id)) throw new Error("Provide a stable operation ID for this delegation")
    const key = `delegation-${run.id}-${input.id}`
    const text = JSON.stringify({ ...input, threadId: undefined })
    const request = this.requests.get(key)
    if (request) {
      if (request.input !== text) throw new Error("Delegation identity reused with different parameters")
      if (request.state === "approval") return { state: "approval", message: "Waiting for the user to approve this delegation. Tell them what you proposed, then repeat the exact same call to check." }
      if (request.state === "allowed") return
      return { state: request.state, error: `The user ${request.state} this delegation. Do the work yourself or ask what they prefer.` }
    }
    this.requests.set(key, { runId: run.id, input: text, state: "approval" })
    const computer = input.computerId ?? policy?.computerId
    const model = input.modelId ?? policy?.modelId
    try {
      this.runtime.addProjectApproval(run, key, {
        reason: `Delegate to ${computer ?? "the same computer"} · ${model ?? "the chat’s model"} · ${input.mode === "plan" ? "read-only" : "can change files"}`,
        delegation: true, arguments: { task: input.prompt, ...(input.projectFolder && { folder: input.projectFolder }), ...(input.worktree !== undefined && { worktree: input.worktree }) },
      })
    } catch (error) { this.requests.delete(key); throw error }
    return { state: "approval", message: "Waiting for the user to approve this delegation. Tell them what you proposed, then repeat the exact same call to check." }
  }
}
