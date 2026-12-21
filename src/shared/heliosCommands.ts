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

function findModelCommandMatch(prompt: string) {
  const fences = codeFences(prompt)
  const pattern = new RegExp(String.raw`(?:^|\s)\/(delegate|consult|review)((?:\s+@model:${modelRef})+)(?=\s|$)`, "gi")
  for (const match of prompt.matchAll(pattern)) {
    const start = match.index + match[0].indexOf("/")
    if (fences.some(({ start: s, end }) => start >= s && start < end)) continue
    return { match, start, end: match.index + match[0].length }
  }
}

/** A `/delegate`, `/consult` or `/review` command anywhere in a prompt, followed by the chosen models. `/consult` accepts several models; the others take one. */
export function modelCommand(prompt: string): { name: ModelCommandName; modelIds: string[]; targets: { id: string; effort?: string }[]; task: string } | undefined {
  const found = findModelCommandMatch(prompt)
  if (!found) return
  const { match, start, end } = found
  const name = match[1].toLowerCase() as ModelCommandName
  const seen = new Set<string>()
  const targets: { id: string; effort?: string }[] = []
  for (const mention of modelMentions(match[2])) {
    const parsed = parseModelMention(mention.name)
    if (seen.has(parsed.id)) continue
    seen.add(parsed.id)
    targets.push(parsed)
  }
  const task = [prompt.slice(0, start).trim(), prompt.slice(end).trim()].filter(Boolean).join(" ")
  if ((name !== "consult" && targets.length !== 1) || targets.length > 4 || (name !== "review" && !task)) return
  return { name, modelIds: targets.map(target => target.id), targets, task }
}

/** A model command whose models are chosen but whose task is missing or which names too many models. */
export function incompleteModelCommand(prompt: string) {
  return Boolean(findModelCommandMatch(prompt) && !modelCommand(prompt))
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
