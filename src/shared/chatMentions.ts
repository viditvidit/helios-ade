import { codeFences } from "./codeFences.ts"

export function chatMentions(prompt: string) {
  if (!prompt.includes("@chat:")) return []
  const fences = codeFences(prompt)
  // Consume quoted file paths as a unit so a filename cannot grant transcript access.
  const tokens = /(?<!\S)(?:@(?:file|folder):"(?:\\.|[^"\\\n])*"|@chat:\{([\w-]{1,120})\})/g
  return [...prompt.matchAll(tokens)].flatMap(match => {
    if (!match[1] || fences.some(fence => match.index >= fence.start && match.index < fence.end)) return []
    return [{ kind: "chat" as const, name: match[1], token: match[0], start: match.index }]
  })
}

export function mentionedChatIds(prompt: string) {
  return [...new Set(chatMentions(prompt).map(mention => mention.name))]
}
