import { isUtf8 } from "node:buffer"
import { createHash } from "node:crypto"
import { statSync } from "node:fs"
import { validateChatAttachments, type ChatAttachment } from "../src/shared/chatAttachments.ts"
import { rasterMimeType } from "../src/shared/chatImages.ts"
import type { Store } from "./store.ts"

function verifyBytes(bytes: Buffer, file: ChatAttachment) {
  if (file.mimeType === "text/plain" ? !isUtf8(bytes) || bytes.includes(0) : rasterMimeType(bytes) !== file.mimeType) {
    throw new Error(`Unsupported attachment data: ${file.name}`)
  }
}

export function savePhoneAttachment(store: Store, bytes: Buffer, name: string, mimeType?: string) {
  const files = [{ name, mimeType, size: bytes.length, hash: createHash("sha256").update(bytes).digest("hex") }]
  validateChatAttachments(files)
  verifyBytes(bytes, files[0])
  store.putArtifact(bytes)
  return files[0]
}

// A command can reference a pre-existing artifact. Check size before loading it into memory.
export function verifyPhoneAttachment(store: Store, file: ChatAttachment) {
  if (statSync(store.artifactPath(file.hash), { throwIfNoEntry: false })?.size !== file.size) {
    throw new Error(`Attachment missing or changed: ${file.name}`)
  }
  verifyBytes(store.artifact(file.hash), file)
}
