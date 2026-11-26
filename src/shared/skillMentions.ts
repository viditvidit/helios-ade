import { codeFences } from "./codeFences.ts"

// A plain slash word is a skill only when the owning account recognizes its name.
export function skillMentions(text: string) {
  const fences = codeFences(text)
  return [...text.matchAll(/(?<!\S)(?:\/?\$([\w.:-]*[\w-])|\/([\w.:-]*[\w-])(?=[.,;:!?)]?(?:\s|$)))/g)]
    .filter(match => !fences.some(fence => match.index >= fence.start && match.index < fence.end))
    .map(match => ({ start: match.index, token: match[0], name: match[1] ?? match[2], kind: "skill" }))
}
