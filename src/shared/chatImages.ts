export function isRasterImageData(value: unknown): value is string {
  return typeof value === "string" && value.length <= 23_000_000 &&
    /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/]+={0,2}$/i.test(value)
}

export function rasterMimeType(bytes: Uint8Array) {
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte)) return "image/png"
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg"
  const signature = String.fromCharCode(...bytes.subarray(0, 12))
  if (signature.startsWith("GIF87a") || signature.startsWith("GIF89a")) return "image/gif"
  if (signature.startsWith("RIFF") && signature.slice(8) === "WEBP") return "image/webp"
}
