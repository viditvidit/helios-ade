import { rasterMimeType } from "./chatImages.ts"

const videoMimeTypes = ["video/mp4", "video/quicktime", "video/webm"] as const
const imageMimeTypes = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const
export const replyMediaLimit = 20
const replyImageBytes = 20 * 1024 * 1024
const replyVideoBytes = 100 * 1024 * 1024
export const replyCaptionLength = 500

type MediaFile = { hash: string; name: string; caption?: string; size: number }
export type ReplyImage = MediaFile & { mimeType: typeof imageMimeTypes[number] }
export type ReplyVideo = MediaFile & { mimeType: typeof videoMimeTypes[number] }
/** An image or video an agent attached to its reply. The bytes live in the hub artifact store under `hash`. */
export type ReplyMedia = ReplyImage | ReplyVideo

export const isReplyVideo = (file: ReplyMedia): file is ReplyVideo => file.mimeType.startsWith("video/")
export const replyMediaBytes = (mimeType: string) => mimeType.startsWith("video/") ? replyVideoBytes : replyImageBytes

/** Reads the type from the leading bytes, so a renamed file cannot pass as media. */
export function replyMediaMimeType(head: Uint8Array): ReplyMedia["mimeType"] | undefined {
  const text = String.fromCharCode(...head.subarray(0, 64))
  if (text.slice(4, 8) === "ftyp") {
    const brand = text.slice(8, 12)
    // The same container also holds HEIC and AVIF images and audio, which name other brands.
    return brand === "qt  " ? "video/quicktime" : /^(?:iso[m\d]|mp4[12]|avc1|M4V.|dash|MSNV|3gp\d)$/.test(brand) ? "video/mp4" : undefined
  }
  if (text.startsWith("\x1a\x45\xdf\xa3")) return text.includes("webm") ? "video/webm" : undefined
  return rasterMimeType(head)
}

export function validateReplyMedia(value: unknown): asserts value is ReplyMedia[] {
  if (!Array.isArray(value) || value.length > replyMediaLimit) throw new Error(`A reply can have up to ${replyMediaLimit} images and videos.`)
  for (const item of value) {
    if (!item || typeof item !== "object" || typeof item.hash !== "string" || !/^[a-f0-9]{64}$/.test(item.hash) ||
        typeof item.name !== "string" || !item.name.trim() || item.name.length > 255 || /[\x00-\x1f\x7f/\\]/.test(item.name) ||
        (item.caption !== undefined && (typeof item.caption !== "string" || item.caption.length > replyCaptionLength)) ||
        ![...imageMimeTypes, ...videoMimeTypes].includes(item.mimeType) ||
        !Number.isSafeInteger(item.size) || item.size <= 0 || item.size > replyMediaBytes(item.mimeType)) throw new Error("Invalid reply media.")
  }
}
