import { open, realpath } from "node:fs/promises"
import { constants } from "node:fs"
import { basename, extname, isAbsolute, relative, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import type { ProviderCapabilities } from "../src/shared/runtime.ts"
import { attachmentBytes, attachmentLimit } from "../src/shared/chatAttachments.ts"
import { qualifiedProjectMentions } from "../src/shared/projectReference.ts"
import { promptLiterals } from "../src/shared/promptLiterals.ts"

const media: Record<string, [type: "image" | "audio", mimeType: string]> = {
  ".png": ["image", "image/png"], ".jpg": ["image", "image/jpeg"], ".jpeg": ["image", "image/jpeg"],
  ".webp": ["image", "image/webp"], ".gif": ["image", "image/gif"],
  ".wav": ["audio", "audio/wav"], ".mp3": ["audio", "audio/mpeg"], ".ogg": ["audio", "audio/ogg"],
}

const textFiles = new Set([".txt", ".md", ".csv", ".json", ".yaml", ".yml", ".xml", ".log", ".ts", ".tsx", ".js", ".py", ".rs", ".css", ".html"])

export async function acpAttachments(prompt: string, cwd: string, capabilities: ProviderCapabilities, antigravity: boolean, hostId: string) {
  const blocks: object[] = []
  const seen = new Set<string>()
  let remaining = attachmentBytes
  const qualified = qualifiedProjectMentions(prompt).flatMap(({ kind, target }) =>
    kind === "file" && target.hostId === hostId && target.directory === cwd ? [target.path] : [])
  const literal = promptLiterals(prompt)
  const legacy = [...prompt.matchAll(/(?<!\S)@file:("(?:[^"\\]|\\.)*"|[^\s]+)/g)].flatMap(match => {
    if (literal(match.index)) return []
    const reference = match[1]
    try { return [reference.startsWith('"') ? JSON.parse(reference) as string : reference] } catch { return [] }
  })
  for (const name of [...legacy, ...qualified]) {
    if (isAbsolute(name) || seen.has(name)) continue
    const extension = extname(name).toLowerCase()
    const format = media[extension]
    const pdf = antigravity && capabilities.embeddedContext && extension === ".pdf"
    const text = antigravity && capabilities.embeddedContext && textFiles.has(extension)
    const supportedMedia = format && (format[0] === "image" ? capabilities.images : capabilities.audio)
    if (!supportedMedia && !pdf && !text) continue
    seen.add(name)
    if (seen.size > attachmentLimit) throw new Error(`Attach at most ${attachmentLimit} supported media files per turn`)
    const path = await realpath(resolve(cwd, name))
    const inside = relative(cwd, path)
    if (!inside || inside === ".." || inside.startsWith("../") || inside.startsWith("..\\") || isAbsolute(inside)) throw new Error("Media attachments must be inside the selected workspace")
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const stat = await file.stat()
      if (!stat.isFile() || stat.size > remaining) throw new Error(`Native attachments must be regular files and total at most ${attachmentBytes / 1024 / 1024} MiB`)
      const uri = pathToFileURL(path).href
      if (pdf) { blocks.push({ type: "resource_link", uri, name: basename(name), mimeType: "application/pdf", size: stat.size }); continue }
      if (text && stat.size > 1024 * 1024) continue
      const data = Buffer.alloc(stat.size)
      const { bytesRead } = await file.read(data, 0, data.length, 0)
      if (bytesRead !== stat.size) throw new Error("An attachment changed while it was being read")
      remaining -= bytesRead
      if (text) {
        const encoding = data[0] === 0xff && data[1] === 0xfe ? "utf-16le" : data[0] === 0xfe && data[1] === 0xff ? "utf-16be" : "utf-8"
        const decoded = new TextDecoder(encoding, { fatal: true }).decode(data)
        if (decoded.includes("\0")) continue
        blocks.push({ type: "resource", resource: { uri, mimeType: "text/plain", text: decoded } })
      } else if (format) {
        blocks.push({ type: format[0], mimeType: format[1], data: data.toString("base64") })
      }
    } finally { await file.close() }
  }
  return blocks
}
