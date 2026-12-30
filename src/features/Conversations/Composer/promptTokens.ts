import { chatMentions } from "@/shared/chatMentions"
import { scratchpadMentions } from "@/shared/scratchpadMentions"
import { skillMentions } from "@/shared/skillMentions"
import { modelCommandMentions, modelMentions } from "@/shared/heliosCommands"
import { codeFences } from "@/shared/codeFences"
import { qualifiedProjectMentions, type ProjectReference } from "@/shared/projectReference"

export type PromptToken = { start: number; token: string; kind: string; name: string; root?: ProjectReference; tail?: number }

const textToken = /(?<!\S)@(quote|element|github):("(?:\\.|[^"\\\n])*")/g

/** Rewrites quote and element tokens as links so Markdown syntax inside the quoted text cannot split them. */
export function quoteLinks(value: string) {
  if (!/@(?:quote|element|github):/.test(value)) return value
  const fences = codeFences(value)
  return value.replace(textToken, (token: string, _kind: string, _json: string, offset: number) => fences.some(({ start, end }) => offset >= start && offset < end) ? token
    : `[quote](helios-mention:${encodeURIComponent(token).replace(/[()]/g, char => char === "(" ? "%28" : "%29")})`)
}

export function promptTokens(value: string, skillNames?: readonly string[]): PromptToken[] {
  const fences = codeFences(value)
  const legacy = [...value.matchAll(/(?<!\S)(?:@(file|folder):("(?:\\.|[^"\\\n])*"|[^\s@"']+)|@(device):([\w-]+)(?=\s|$))/g)].flatMap(match => {
    if (fences.some(({ start, end }) => match.index >= start && match.index < end)) return []
    const [, fileKind, path, deviceKind, device] = match
    try {
      return [{ start: match.index, token: match[0], kind: fileKind ?? deviceKind,
        name: path?.startsWith('"') ? JSON.parse(path) as string : path ?? device }]
    } catch { return [] }
  })
  const qualified = qualifiedProjectMentions(value).map(({ kind, token, offset, target: root }) => ({
    start: offset, token, kind, name: root.path || root.directory, root,
  }))
  // `@app:<slug>` names a connected app; the hub tells the agent which enabled accounts it means.
  const apps = [...value.matchAll(/(?<!\S)@app:([a-z0-9_-]{1,80})(?=\s|$|[.,;:!?)])/gi)]
    .filter(match => !fences.some(({ start, end }) => match.index >= start && match.index < end))
    .map(match => ({ start: match.index, token: match[0], kind: "app", name: match[1].toLowerCase() }))
  // `@quote:"<JSON text>"` carries text selected from a reply or plan, and `@element:"<JSON text>"` an element picked in a preview.
  // The composer and transcript show both as pills.
  const quotes = [...value.matchAll(textToken)].flatMap(match => {
    if (fences.some(({ start, end }) => match.index >= start && match.index < end)) return []
    try { return [{ start: match.index, token: match[0], kind: match[1], name: JSON.parse(match[2]) as string }] } catch { return [] }
  })
  // Text inside a quote, element, or GitHub pill belongs to it, so a mention written there is not a second token.
  const pills = quotes.map(({ start, token }) => ({ start, end: start + token.length }))
  const outside = (entry: { start: number }) => !pills.some(({ start, end }) => entry.start > start && entry.start < end)
  const commands = modelCommandMentions(value)
  const models = modelMentions(value).filter(({ start }) => !commands.some(command => start > command.start && start < command.start + command.token.length))
  const references = [...legacy, ...qualified, ...chatMentions(value), ...scratchpadMentions(value), ...apps, ...commands, ...models].filter(outside).concat(quotes)
  const skills = skillMentions(value).filter(({ token, name }) => token.includes("$") || skillNames?.includes(name))
    .filter(skill => !references.some(entry => skill.start >= entry.start && skill.start < entry.start + entry.token.length))
  return [...references, ...skills].sort((a, b) => a.start - b.start)
}

export function nativeCommandPrompt(value: string) {
  const prompt = value.trimStart()
  // Keep the `/$` marker on dotted/namespaced commands so the hub only dispatches picker-selected ones natively.
  const command = /^\/\$[\w-]+(?=\s|$)/.exec(prompt)
  return command ? "/" + prompt.slice(2) : value
}
