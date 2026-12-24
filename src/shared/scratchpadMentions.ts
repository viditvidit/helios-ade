import { promptLiterals } from "./promptLiterals.ts"

export function scratchpadMentions(prompt: string) {
  if (!prompt.includes("@scratchpad:")) return []
  const literal = promptLiterals(prompt)
  return [...prompt.matchAll(/(?<!\S)@scratchpad:\{([\w-]{1,120})\}/g)]
    .filter(match => !literal(match.index))
    .map(match => ({ kind: "scratchpad" as const, name: match[1], token: match[0], start: match.index }))
}

export function mentionedScratchpadIds(prompt: string) {
  return [...new Set(scratchpadMentions(prompt).map(mention => mention.name))]
}
