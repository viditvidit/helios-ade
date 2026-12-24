import { promptLiterals } from "./promptLiterals.ts"

export function chatMentions(prompt: string) {
  if (!prompt.includes("@chat:")) return []
  const literal = promptLiterals(prompt)
  return [...prompt.matchAll(/(?<!\S)@chat:\{([\w-]{1,120})\}/g)]
    .filter(match => !literal(match.index))
    .map(match => ({ kind: "chat" as const, name: match[1], token: match[0], start: match.index }))
}

export function mentionedChatIds(prompt: string) {
  return [...new Set(chatMentions(prompt).map(mention => mention.name))]
}
