import { codeFences } from "./codeFences"

export function promptTokens(value: string) {
  const fences = codeFences(value)
  return [...value.matchAll(/(?<!\S)(?:@(file|folder):("(?:\\.|[^"\\\n])*"|[^\s@"']+)|@(device):([\w-]+)(?=\s|$)|\/?\$([\w.:-]+)(?=\s|$))/g)].flatMap(match => {
    if (fences.some(({ start, end }) => match.index >= start && match.index < end)) return []
    const [, fileKind, path, deviceKind, device, skill] = match
    try {
      return [{ start: match.index, token: match[0], kind: fileKind ?? deviceKind ?? "skill",
        name: path?.startsWith('"') ? JSON.parse(path) as string : path ?? device ?? skill }]
    } catch { return [] }
  })
}

export type PromptToken = ReturnType<typeof promptTokens>[number]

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
