import { codeFences } from "./codeFences.ts"

export function scratchpadMentions(prompt: string) {
  if (!prompt.includes("@scratchpad:")) return []
  const fences = codeFences(prompt)
  // Consume quoted file/folder paths as a unit so filenames cannot inject scratchpad access.
  const tokens = /(?<!\S)(?:@(?:file|folder):"(?:\\.|[^"\\\n])*"|@scratchpad:\{([\w-]{1,120})\})/g
  return [...prompt.matchAll(tokens)].flatMap(match => {
    if (!match[1] || fences.some(fence => match.index >= fence.start && match.index < fence.end)) return []
    return [{ kind: "scratchpad" as const, name: match[1], token: match[0], start: match.index }]
  })
}

export function mentionedScratchpadIds(prompt: string) {
  return [...new Set(scratchpadMentions(prompt).map(mention => mention.name))]
}
