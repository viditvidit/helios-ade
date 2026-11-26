import type { ProjectFolder } from "./hub.js"
import { codeFences } from "./codeFences.ts"

export type ProjectReference = ProjectFolder & { path: string }

export const containsDirectory = (root: string, folder: string) => root === folder || folder.startsWith(root.endsWith("/") ? root : root + "/")
export const overlappingDirectories = (one: string, other: string) => containsDirectory(one, other) || containsDirectory(other, one)

export function projectReferenceToken(kind: "file" | "folder", { hostId, directory, path }: ProjectReference) {
  const encode = (value: string) => encodeURIComponent(value).replace(/[!'()*]/g, char => "%" + char.charCodeAt(0).toString(16))
  return `@project-${kind}:${hostId}/${encode(directory)}/${encode(path)}`
}

export function parseProjectReference(value: string): ProjectReference | undefined {
  const match = /^([\w-]{1,120})\/([^/]+)\/([^/]*)$/.exec(value)
  if (!match) return
  try {
    const directory = decodeURIComponent(match[2])
    const path = decodeURIComponent(match[3])
    if (!directory.startsWith("/") || /[\0\r\n]/.test(directory) || !projectRelativePath(path)) return
    return { hostId: match[1], directory, path }
  } catch { return }
}

export function projectRelativePath(value: unknown): value is string {
  return typeof value === "string" && !value.startsWith("/") && !value.includes("\0") &&
    value.split("/").every(part => part !== "..")
}

export function qualifiedProjectMentions(prompt: string) {
  if (!prompt.includes("@project-")) return []
  const fences = codeFences(prompt)
  return [...prompt.matchAll(/(?<!\S)@project-(file|folder):([\w%./~-]+)/g)].flatMap(match => {
    if (fences.some(fence => match.index >= fence.start && match.index < fence.end)) return []
    const target = parseProjectReference(match[2])
    return target ? [{ kind: match[1], token: match[0], offset: match.index, target }] : []
  })
}

export function agentProjectPrompt(prompt: string) {
  const mentions = qualifiedProjectMentions(prompt)
  let result = "", from = 0
  for (const { kind, token, offset, target } of mentions) {
    result += prompt.slice(from, offset) + `[project ${kind} ${JSON.stringify(target)}]`
    from = offset + token.length
  }
  return result + prompt.slice(from)
}
