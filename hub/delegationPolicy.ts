// Run-context text for a project's delegation policy. The hub applies the policy's defaults in Delegations.start.
import type { DelegationPolicy } from "../src/shared/hub.ts"

export function delegationGuidance(policy: DelegationPolicy | undefined) {
  if (!policy || policy.mode === "off") return ""
  const rule = {
    suggest: "When part of the request suits another agent or computer, propose delegating it in your reply and call helios_delegate_task only after the user agrees.",
    "read-only": "You may call helios_delegate_task without being asked for read-only work such as review or investigation. Use mode plan only on models whose supportsReadOnlyPlan is true; otherwise use build, which asks the user first. Ask the user before delegating work that changes files.",
    auto: "You may call helios_delegate_task without being asked for bounded, independent tasks that another agent or computer can do in parallel. Keep working on the original request meanwhile.",
  }[policy.mode]
  const defaults = [policy.computerId && `computer ${policy.computerId}`, policy.modelId && `model ${policy.modelId}`, policy.reasoningEffort && `reasoning effort ${policy.reasoningEffort}`,
    policy.worktree === false ? "build tasks share the checkout" : "build tasks run in a Git worktree"].filter(Boolean).join(", ")
  const routes = policy.routes?.length ? ` Computers by purpose, so pick the one that fits the task: ${policy.routes.map(route => `${route.computerId} (${route.note})`).join("; ")}.` : ""
  return `Helios delegation policy for this project: ${rule} Omitted target fields default to: ${defaults}.${routes} Delegate only what is useful; never delegate from a delegated chat.`
}
