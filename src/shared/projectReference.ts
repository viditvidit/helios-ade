import type { ProjectFolder } from "./hub.js"
import { codeFences } from "./codeFences.ts"
import { inferDevicePlatform, isInsideDevicePath, looksAbsoluteDevicePath, sameDevicePath, splitDevicePath, type DevicePlatform } from "./devicePaths.ts"

export type ProjectReference = ProjectFolder & { path: string }

// Absolute folders name their platform by syntax (a drive letter or UNC prefix is Windows), so the root decides how they compare.
// Windows comparisons ignore case and separator spelling; POSIX comparisons stay exact.
export const containsDirectory = (root: string, folder: string, platform: DevicePlatform = inferDevicePlatform(root)) =>
  sameDevicePath(root, folder, platform) || isInsideDevicePath(root, folder, platform)
export const overlappingDirectories = (one: string, other: string, platform?: DevicePlatform) =>
  containsDirectory(one, other, platform) || containsDirectory(other, one, platform)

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
    // The reference does not name its computer, so either platform's absolute form is accepted; the device validates it.
    if (!looksAbsoluteDevicePath(directory) || /[\0\r\n]/.test(directory) || !projectRelativePath(path)) return
    return { hostId: match[1], directory, path }
  } catch { return }
}

export function projectRelativePath(value: unknown): value is string {
  return typeof value === "string" && !looksAbsoluteDevicePath(value) && !value.includes("\0") &&
    splitDevicePath(value, "win32").every(part => part !== "..")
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
