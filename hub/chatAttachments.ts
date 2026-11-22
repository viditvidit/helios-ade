import { createHash } from "node:crypto"
import { validateChatAttachments, type ChatAttachment } from "../src/shared/chatAttachments.ts"
import { rasterMimeType } from "../src/shared/chatImages.ts"
import type { Store } from "./store.ts"

export function readChatAttachment(store: Store, file: ChatAttachment) {
  const bytes = store.artifact(file.hash)
  if (bytes.length !== file.size) throw new Error(`Attachment size changed: ${file.name}`)
  return bytes
}

export function importChatAttachments(store: Store, files: ChatAttachment[] | undefined, encoded: string[] | undefined) {
  if (files === undefined && encoded === undefined) return
  validateChatAttachments(files)
  if (!Array.isArray(encoded) || files.length !== encoded.length) throw new Error("Attachment data is missing.")
  const contents = files.map((file, index) => {
    const data = encoded[index]
    if (typeof data !== "string" || data.length !== 4 * Math.ceil(file.size / 3) || !/^[a-z0-9+/]*={0,2}$/i.test(data)) throw new Error("Invalid attachment data.")
    const bytes = Buffer.from(data, "base64")
    if (bytes.length !== file.size || createHash("sha256").update(bytes).digest("hex") !== file.hash) throw new Error("Attachment data does not match its receipt.")
    return bytes
  })
  for (const bytes of contents) store.putArtifact(bytes)
}

export function attachmentInputs(store: Store, files: ChatAttachment[] | undefined, provider: "codex" | "acp", imagesAllowed = true) {
  return (files ?? []).map(file => {
    const bytes = readChatAttachment(store, file)
    if (file.mimeType === "text/plain") {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
      if (text.includes("\0")) throw new Error(`Unsupported text encoding: ${file.name}`)
      return { type: "text", text: `User attachment: ${JSON.stringify({ name: file.name, text })}` }
    }
    if (!imagesAllowed) throw new Error("The selected agent does not accept image attachments.")
    if (rasterMimeType(bytes) !== file.mimeType) throw new Error(`Unsupported image data: ${file.name}`)
    const data = bytes.toString("base64")
    return provider === "codex" ? { type: "image", url: `data:${file.mimeType};base64,${data}` }
      : { type: "image", mimeType: file.mimeType, data }
  })
}
