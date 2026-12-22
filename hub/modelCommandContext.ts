import { accountDevice } from "../src/shared/devices.ts"
import { modelCommand } from "../src/shared/heliosCommands.ts"

type CatalogModel = { id: string; name: string; capabilities?: { readOnlyPlan?: boolean } }
type Route = { computerId: string; projectFolder?: string; writesAllowed: boolean }

/**
 * Instructions for a `/delegate`, `/consult` or `/review` turn. The agent delegates with the exact targets the user chose.
 * Work that must not change files runs in Helios plan mode when the model enforces it, otherwise in its own worktree.
 */
export function modelCommandContext(prompt: string, models: readonly CatalogModel[], route: Route) {
  const command = modelCommand(prompt)
  if (!command) return ""
  const targets = command.targets.map(({ id, effort }) => {
    const model = models.find(entry => entry.id === id)
    const computerId = accountDevice(id.split("/")[0])?.hostId ?? "local"
    return { id, effort, name: model?.name ?? id, computerId, sameComputer: computerId === route.computerId, readOnlyPlan: model?.capabilities?.readOnlyPlan === true }
  })
  type Target = typeof targets[number]
  const folder = (target: Target) => target.sameComputer && route.projectFolder ? `, projectFolder ${JSON.stringify(route.projectFolder)}` : ""
  const call = (target: Target, fields: string) =>
    `helios_delegate_task with modelId ${JSON.stringify(target.id)} (${target.name})${target.effort ? `, reasoningEffort ${JSON.stringify(target.effort)}` : ""}, computerId ${JSON.stringify(target.computerId)}${folder(target)}, ${fields}`
  // A read-only turn may only delegate enforced read-only work.
  const blocked = (target: Target) => !target.readOnlyPlan && !route.writesAllowed
  const refuse = (target: Target) => `Don't delegate to ${target.name}; tell the user it can't run from this read-only turn and to switch modes or choose a model that supports Plan.`
  const isolated = `mode "build", worktree true, and a prompt that begins by saying not to change any files`
  const task = JSON.stringify(command.task)
  switch (command.name) {
    case "delegate": {
      const [target] = targets
      if (!route.writesAllowed) return `The user ran the Helios /delegate command, but this turn is read-only. Don't delegate; tell the user to switch to a mode that can change files.`
      return `The user ran the Helios /delegate command. Call ${call(target, `mode "build"`)}, and the user's task below as the prompt. Add only the context that agent needs from this chat. Don't do the task yourself; report the delegated result when it returns.\nTask (quoted): ${task}`
    }
    case "consult":
      return `The user ran the Helios /consult command to ask ${targets.length === 1 ? "another model" : "other models"} for a read-only answer. ${targets.map(target => blocked(target) ? refuse(target)
        : `Call ${call(target, target.readOnlyPlan ? `mode "plan", worktree false` : isolated)}`).join(" ")} Send each the user's question below with the context it needs from this chat. When the answers return, give the user each model's answer attributed by name, then your own view.\nQuestion (quoted): ${task}`
    case "review": {
      const [target] = targets
      if (blocked(target)) return `The user ran the Helios /review command. ${refuse(target)}`
      // Only a plan-mode reviewer on this computer can safely read the uncommitted files in place; others get the diff.
      const inPlace = target.readOnlyPlan && target.sameComputer
      const scope = command.task ? "the scope the user gave below" : "the uncommitted changes in this checkout"
      return `The user ran the Helios /review command. Call ${call(target, target.readOnlyPlan ? `mode "plan", worktree false` : isolated)}, and a prompt asking for a code review of ${scope}, with findings ranked by severity and file references.${inPlace ? "" : " That reviewer can't see this checkout's uncommitted files, so include the relevant `git diff HEAD` output and any untracked files in its prompt."} Don't review it yourself; relay the review when it returns.${command.task ? `\nReview scope (quoted): ${task}` : ""}`
    }
  }
}
