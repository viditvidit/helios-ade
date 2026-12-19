import { codeFences } from "./codeFences.ts"

/** Helios commands that hand work to other models. The selected agent performs the delegation through the context bridge. */
export const modelCommands = ["delegate", "consult", "review"] as const
export type ModelCommandName = typeof modelCommands[number]

// Agent adapters choose their own model IDs, so accept any non-space text except quotes and `@`.
const modelId = String.raw`[^\s"'@]+`

/** `@model:<account/model>` names a model in a Helios command. */
export function modelMentions(text: string) {
  const fences = codeFences(text)
  return [...text.matchAll(new RegExp(String.raw`(?<!\S)@model:(${modelId})(?=\s|$)`, "g"))]
    .filter(match => !fences.some(({ start, end }) => match.index >= start && match.index < end))
    .map(match => ({ start: match.index, token: match[0], kind: "model", name: match[1] }))
}

/** A leading `/delegate`, `/consult` or `/review` followed by the chosen models. `/consult` accepts several models; the others take one. */
export function modelCommand(prompt: string): { name: ModelCommandName; modelIds: string[]; task: string } | undefined {
  const match = new RegExp(String.raw`^\s*\/(delegate|consult|review)((?:\s+@model:${modelId})+)(?:\s+([\s\S]*))?$`, "i").exec(prompt)
  if (!match) return
  const name = match[1].toLowerCase() as ModelCommandName
  const modelIds = [...new Set(modelMentions(match[2]).map(mention => mention.name))]
  const task = match[3]?.trim() ?? ""
  if ((name !== "consult" && modelIds.length !== 1) || modelIds.length > 4 || (name !== "review" && !task)) return
  return { name, modelIds, task }
}

/** A model command whose models are chosen but whose task is missing or which names too many models. */
export function incompleteModelCommand(prompt: string) {
  const match = new RegExp(String.raw`^\s*\/(delegate|consult|review)\s+@model:`, "i").exec(prompt)
  return Boolean(match && !modelCommand(prompt))
}

/**
 * The model being searched for after a model command, or undefined. The first model is searched by typing after the command;
 * `/consult` adds more with `@` so a question that starts with a model's name isn't taken as a search.
 */
export function modelCommandQuery(prefix: string) {
  const match = new RegExp(String.raw`^\s*\/(delegate|consult|review)((?:\s+@model:${modelId})*)\s(@?)([^\s@]*)$`, "i").exec(prefix)
  if (!match) return
  const chosen = modelMentions(match[2]).length
  const name = match[1].toLowerCase() as ModelCommandName
  if (chosen ? name !== "consult" || chosen >= 4 || !match[3] : match[3]) return
  return { name, term: match[4], after: Boolean(match[3]) }
}
