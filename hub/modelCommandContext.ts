import { accountDevice } from "../src/shared/devices.ts"
import { modelCommandCalls } from "../src/shared/heliosCommands.ts"

type CatalogModel = { id: string; name: string; capabilities?: { readOnlyPlan?: boolean } }
type Route = { computerId: string; projectFolder?: string; writesAllowed: boolean }

/**
 * Instructions for a turn with `/delegate`, `/consult` or `/review` commands. The agent delegates with the exact targets the user chose
 * and writes each task itself, since the message can mix several tasks with work of its own.
 * Work that must not change files runs in Helios plan mode when the model enforces it, otherwise in its own worktree.
 */
export function modelCommandContext(prompt: string, models: readonly CatalogModel[], route: Route) {
  const calls = modelCommandCalls(prompt)
  if (!calls) return ""
  const lines = calls.map(({ name, targets }) => `- /${name}: ${targets.map(({ id, effort }) => {
    const model = models.find(entry => entry.id === id)
    const label = model?.name ?? id
    const computerId = accountDevice(id.split("/")[0])?.hostId ?? "local"
    const sameComputer = computerId === route.computerId
    const readOnlyPlan = model?.capabilities?.readOnlyPlan === true
    // A read-only turn may only delegate enforced read-only work.
    if (!route.writesAllowed && (name === "delegate" || !readOnlyPlan)) {
      return `Don't delegate to ${label}. Tell the user it can't run from this read-only turn and to switch modes${name === "delegate" ? "" : " or choose a model that supports Plan"}.`
    }
    const mode = name === "delegate" ? `mode "build"` : readOnlyPlan ? `mode "plan", worktree false` : `mode "build", worktree true, and a prompt that begins by saying not to change any files`
    // Only a plan-mode reviewer on this computer can safely read the uncommitted files in place; others get the diff.
    const diff = name === "review" && !(readOnlyPlan && sameComputer)
      ? ` It can't see this checkout's uncommitted files, so include the relevant \`git diff HEAD\` output and any untracked files in its prompt.` : ""
    return `Call helios_delegate_task with modelId ${JSON.stringify(id)} (${label})${effort ? `, reasoningEffort ${JSON.stringify(effort)}` : ""}, computerId ${JSON.stringify(computerId)}${
      sameComputer && route.projectFolder ? `, projectFolder ${JSON.stringify(route.projectFolder)}` : ""}, ${mode}.${diff}`
  }).join(" ")}`)
  const used = new Set(calls.map(call => call.name))
  return [
    "The user's message has these Helios commands. Make each call yourself, all before waiting for any result, and give each agent only its own part of the message. If the user means an earlier delegated chat, continue it with continueTaskId.",
    ...lines,
    used.has("delegate") && "Leave each /delegate part to its agent and do the rest of the message yourself. If the user wants you and that agent on the same task, work on it too, and tell the agent how you are splitting it so your changes don't overlap.",
    used.has("consult") && "For /consult, ask the user's question and form your own view while the answers are pending. Then give each model's answer attributed by name, followed by your view.",
    used.has("review") && "For /review, ask for findings ranked by severity with file references, on the scope the user gave or otherwise the uncommitted changes in this checkout. Relay the review; add your own only if the user asks for it.",
  ].filter(Boolean).join("\n")
}
