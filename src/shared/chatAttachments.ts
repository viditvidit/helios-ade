export const attachmentMimeTypes = ["image/png", "image/jpeg", "image/gif", "image/webp", "text/plain"] as const
export const attachmentLimit = 20
export const attachmentBytes = 32 * 1024 * 1024
export const textAttachmentBytes = 256 * 1024

export type ChatAttachment = {
  hash: string
  name: string
  mimeType: typeof attachmentMimeTypes[number]
  size: number
}

export function validateChatAttachments(value: unknown): asserts value is ChatAttachment[] {
  if (!Array.isArray(value) || value.length > attachmentLimit) throw new Error(`Attach up to ${attachmentLimit} files per message.`)
  let total = 0
  for (const item of value) {
    if (!item || typeof item !== "object" || typeof item.hash !== "string" || !/^[a-f0-9]{64}$/.test(item.hash) ||
        typeof item.name !== "string" || !item.name.trim() || item.name.length > 255 || /[\x00-\x1f\x7f/\\]/.test(item.name) ||
        !attachmentMimeTypes.includes(item.mimeType) || !Number.isSafeInteger(item.size) || item.size < 0) throw new Error("Invalid attachment.")
    if (item.mimeType === "text/plain" && item.size > textAttachmentBytes) throw new Error("Text attachments can be up to 256 KiB each.")
    total += item.size
  }
  if (total > attachmentBytes) throw new Error(`Attachments can total up to ${attachmentBytes / 1024 / 1024} MiB per message.`)
}
