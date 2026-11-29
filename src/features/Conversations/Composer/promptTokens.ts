import { chatMentions } from "@/shared/chatMentions"
import { scratchpadMentions } from "@/shared/scratchpadMentions"
import { skillMentions } from "@/shared/skillMentions"
import { codeFences } from "@/shared/codeFences"
import { qualifiedProjectMentions, type ProjectReference } from "@/shared/projectReference"

export type PromptToken = { start: number; token: string; kind: string; name: string; root?: ProjectReference }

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
  const references = [...legacy, ...qualified, ...chatMentions(value), ...scratchpadMentions(value), ...apps]
  const skills = skillMentions(value).filter(({ token, name }) => token.includes("$") || skillNames?.includes(name))
    .filter(skill => !references.some(entry => skill.start >= entry.start && skill.start < entry.start + entry.token.length))
  return [...references, ...skills].sort((a, b) => a.start - b.start)
}

export function nativeCommandPrompt(value: string) {
  if (!value.includes("/$")) return value
  const leadingCommand = /^\s*\/[\w-]+(?=\s|$)/.test(value)
  let command = ""
  let prompt = ""
  let offset = 0
  for (const { start, token, name } of promptTokens(value)) {
    if (!token.startsWith("/$") || !/^[\w-]+$/.test(name)) continue
    prompt += value.slice(offset, start)
    if (leadingCommand || command) prompt += "/" + name
    else command = "/" + name
    offset = start + token.length
  }
  prompt += value.slice(offset)
  return command ? [command, prompt.trim()].filter(Boolean).join(" ") : prompt
}
