import { codeFences } from "./codeFences.ts"

/** Helios commands that hand work to other models. The selected agent performs the delegation through the context bridge. */
export const modelCommands = ["delegate", "consult", "review"] as const
export type ModelCommandName = typeof modelCommands[number]

// Agent adapters choose their own model IDs, so accept any non-space text except quotes, `@`, and `#` (used for effort).
const modelId = String.raw`[^\s"'@#]+`
const effortId = String.raw`[^\s"'@#]+`
const modelRef = String.raw`${modelId}(?:#${effortId})?`

/** Splits a `@model:` token value (`<modelId>` or `<modelId>#<effort>`) into its model ID and optional reasoning effort. */
export function parseModelMention(raw: string): { id: string; effort?: string } {
  const hash = raw.indexOf("#")
  if (hash < 0) return { id: raw }
  const id = raw.slice(0, hash)
  const effort = raw.slice(hash + 1)
  return effort ? { id, effort } : { id }
}

/** `@model:<account/model>` (optionally `#<effort>`) names a model in a Helios command. */
export function modelMentions(text: string) {
  const fences = codeFences(text)
  return [...text.matchAll(new RegExp(String.raw`(?<!\S)@model:(${modelRef})(?=\s|$)`, "g"))]
    .filter(match => !fences.some(({ start, end }) => match.index >= start && match.index < end))
    .map(match => ({ start: match.index, token: match[0], kind: "model", name: match[1] }))
}

export type ModelCommandCall = { name: ModelCommandName; targets: { id: string; effort?: string }[] }

function findModelCommands(prompt: string) {
  const fences = codeFences(prompt)
  const pattern = new RegExp(String.raw`(?<!\S)\/(delegate|consult|review)((?:\s+@model:${modelRef})+)(?=\s|$)`, "gi")
  return [...prompt.matchAll(pattern)].filter(match => !fences.some(({ start, end }) => match.index >= start && match.index < end))
}

/** Each model command with its chosen models as one token, shown as a single badge. `tail` is where its last model starts. */
export function modelCommandMentions(text: string) {
  return findModelCommands(text).map(match => ({
    start: match.index, token: match[0], kind: "command", name: match[1].toLowerCase(), tail: match[0].lastIndexOf("@model:"),
  }))
}

/**
 * Every `/delegate`, `/consult` or `/review` command in a prompt, each followed by its chosen models, or undefined when one is incomplete.
 * `/consult` accepts several models; the others take one. The commands share the message's text, because a phrase such as
 * "for this part" can belong to either side of a command.
 */
export function modelCommandCalls(prompt: string): ModelCommandCall[] | undefined {
  const found = findModelCommands(prompt)
  if (!found.length) return
  const calls = found.map(match => {
    const targets = modelMentions(match[2]).map(mention => parseModelMention(mention.name))
    return { name: match[1].toLowerCase() as ModelCommandName, targets: targets.filter((target, index) => targets.findIndex(({ id }) => id === target.id) === index) }
  })
  if (calls.some(({ name, targets }) => name === "consult" ? targets.length > 4 : targets.length !== 1)) return
  const text = found.reduceRight((rest, match) => rest.slice(0, match.index) + rest.slice(match.index + match[0].length), prompt)
  if (!text.trim() && calls.some(({ name }) => name !== "review")) return
  return calls
}

/** A model command whose models are chosen but whose task is missing or which names too many models. */
export function incompleteModelCommand(prompt: string) {
  return findModelCommands(prompt).length > 0 && !modelCommandCalls(prompt)
}

/**
 * The model being searched for after a model command, or undefined. The first model is searched by typing after the command;
 * `/consult` adds more with `@` so a question that starts with a model's name isn't taken as a search.
 */
export function modelCommandQuery(prefix: string) {
  const fences = codeFences(prefix)
  const match = new RegExp(String.raw`(?:^|\s)\/(delegate|consult|review)((?:\s+@model:${modelRef})*)\s(@?)([^\s@]*)$`, "i").exec(prefix)
  if (!match) return
  const start = match.index + match[0].indexOf("/")
  if (fences.some(({ start: s, end }) => start >= s && start < end)) return
  const chosen = modelMentions(match[2]).length
  const name = match[1].toLowerCase() as ModelCommandName
  if (chosen ? name !== "consult" || chosen >= 4 || !match[3] : match[3]) return
  return { name, term: match[4], after: Boolean(match[3]) }
}
