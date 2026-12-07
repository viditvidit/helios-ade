export type RasterImageMimeType = "image/png" | "image/jpeg" | "image/gif" | "image/webp"

const rasterExtensions: Record<RasterImageMimeType, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/gif": ".gif",
  "image/webp": ".webp",
}

export function isRasterImageData(value: unknown): value is string {
  return typeof value === "string" && value.length <= 23_000_000 &&
    /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/]+={0,2}$/i.test(value)
}

export function rasterImageMimeType(type: string, name: string): RasterImageMimeType | undefined {
  if (Object.hasOwn(rasterExtensions, type)) return type as RasterImageMimeType
  if (!type || type === "application/octet-stream") {
    const suffix = /\.(png|jpe?g|gif|webp)$/i.exec(name)?.[1].toLowerCase()
    const normalized = suffix === "jpg" ? "jpeg" : suffix
    if (normalized && Object.hasOwn(rasterExtensions, `image/${normalized}`)) return `image/${normalized}` as RasterImageMimeType
  }
}

export function sanitizeAttachmentName(name: string, imageMime?: RasterImageMimeType, pasted = false) {
  const labeled = pasted && imageMime && !/\.(?:png|jpe?g|gif|webp)$/i.test(name)
    ? `Pasted image${rasterExtensions[imageMime]}` : name
  return labeled.replace(/[\x00-\x1f\x7f/\\]/g, "_").slice(0, 255)
}

export function rasterMimeType(bytes: Uint8Array) {
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte)) return "image/png"
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg"
  const signature = String.fromCharCode(...bytes.subarray(0, 12))
  if (signature.startsWith("GIF87a") || signature.startsWith("GIF89a")) return "image/gif"
  if (signature.startsWith("RIFF") && signature.slice(8) === "WEBP") return "image/webp"
}
