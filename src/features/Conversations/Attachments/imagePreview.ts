// Bounded raster downscaling and ref-counted Object URL caching for chat and workbench images.
export const thumbnailMaxSide = 1152
export const inlineMaxSide = 1600
const maxPreviewEntries = 64
const maxPreviewBytes = 32 * 1024 * 1024
const maxConcurrentDecodes = 2

let activeDecodes = 0
const decodeQueue: (() => void)[] = []

function runDecodeSlot<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    signal?.throwIfAborted()
    const cancel = () => {
      const index = decodeQueue.indexOf(start)
      if (index >= 0) decodeQueue.splice(index, 1)
      reject(signal?.reason)
    }
    const start = () => {
      signal?.removeEventListener("abort", cancel)
      activeDecodes++
      work().then(resolve, reject).finally(() => {
        activeDecodes--
        decodeQueue.shift()?.()
      })
    }
    if (activeDecodes < maxConcurrentDecodes) start()
    else {
      decodeQueue.push(start)
      signal?.addEventListener("abort", cancel, { once: true })
    }
  })
}

/** Acquire the recording inside the decode limit. Only its first frame goes in the thumbnail cache. */
export function videoPoster(read: () => Promise<Blob>, mimeType: string, signal?: AbortSignal) {
  return runDecodeSlot(async () => {
    const recording = await read()
    signal?.throwIfAborted()
    const video = document.createElement("video")
    video.muted = true
    video.playsInline = true
    video.preload = "auto"
    const url = URL.createObjectURL(new Blob([recording], { type: mimeType }))
    let timeout: number | undefined
    try {
      await new Promise<void>((resolve, reject) => {
        timeout = window.setTimeout(() => reject(new Error("Video preview timed out")), 10_000)
        if (signal) signal.onabort = () => reject(signal.reason)
        video.onloadeddata = () => resolve()
        video.onerror = () => reject(video.error)
        video.src = url
      })
      signal?.throwIfAborted()
      const { videoWidth: width, videoHeight: height } = video
      const size = fitDimensions(width, height, thumbnailMaxSide) ?? { width, height }
      const canvas = document.createElement("canvas")
      canvas.width = size.width
      canvas.height = size.height
      const context = canvas.getContext("2d")
      if (!context || !width || !height) throw new Error("No video frame")
      context.drawImage(video, 0, 0, size.width, size.height)
      return await new Promise<Blob>((resolve, reject) => {
        // The canvas can finish encoding in the background without holding a decode slot.
        if (signal) signal.onabort = () => reject(signal.reason)
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("No video preview")), "image/jpeg", 0.86)
      })
    } finally {
      clearTimeout(timeout)
      if (signal) signal.onabort = null
      video.removeAttribute("src")
      video.load()
      URL.revokeObjectURL(url)
    }
  }, signal)
}

/** Returns aspect-preserving dimensions bounded by `maxSide`, or `undefined` if already small enough. */
export function fitDimensions(width: number, height: number, maxSide: number) {
  if (!width || !height || maxSide <= 0) return undefined
  const longest = Math.max(width, height)
  if (longest <= maxSide) return undefined
  const scale = maxSide / longest
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/** Decodes a base64 raster data URL locally without `fetch`, which Tauri's `connect-src` CSP blocks for `data:`. */
export function dataUrlToBlob(dataUrl: string): Blob | undefined {
  const match = /^data:(image\/(?:png|jpeg|gif|webp));base64,([a-z0-9+/]+={0,2})$/i.exec(dataUrl)
  if (!match) return undefined
  try {
    const binary = atob(match[2])
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return new Blob([bytes], { type: match[1].toLowerCase() })
  } catch {
    return undefined
  }
}

/** Detects animated GIF, APNG (`acTL` before `IDAT`), and animated WebP (`VP8X` animation flag). */
export async function isAnimatedRaster(blob: Blob): Promise<boolean> {
  if (blob.type === "image/gif") return true
  const head = new Uint8Array(await blob.slice(0, 64).arrayBuffer())
  if (head.length < 12) return false
  const tag = (bytes: Uint8Array, offset: number) =>
    String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3])
  if (head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46) return true
  if (tag(head, 0) === "RIFF" && tag(head, 8) === "WEBP" && head.length >= 21) {
    const first = tag(head, 12)
    return first === "ANIM" || (first === "VP8X" && (head[20] & 0x02) !== 0)
  }
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) {
    // APNG requires an `acTL` chunk before the first `IDAT`.
    let offset = 8
    for (let chunks = 0; chunks < 64 && offset + 8 <= blob.size; chunks++) {
      const header = offset + 8 <= head.length
        ? head.subarray(offset, offset + 8)
        : new Uint8Array(await blob.slice(offset, offset + 8).arrayBuffer())
      if (header.length < 8) return false
      const length = new DataView(header.buffer, header.byteOffset, 4).getUint32(0)
      const type = tag(header, 4)
      if (type === "acTL") return true
      if (type === "IDAT" || type === "IEND") return false
      offset += 12 + length
    }
  }
  return false
}

/** Downscales oversized static raster blobs once so WebKit never decodes or rescales multi-megapixel bitmaps on scroll. */
export async function downsampleImage(blob: Blob, maxSide: number): Promise<Blob> {
  if (!maxSide || typeof createImageBitmap !== "function" || await isAnimatedRaster(blob)) return blob
  return runDecodeSlot(async () => {
    let bitmap: ImageBitmap
    try { bitmap = await createImageBitmap(blob) } catch { return blob }
    try {
      const target = fitDimensions(bitmap.width, bitmap.height, maxSide)
      if (!target) return blob
      const outputType = blob.type === "image/jpeg" ? "image/jpeg" : "image/png"
      if (typeof OffscreenCanvas === "function" && typeof OffscreenCanvas.prototype.convertToBlob === "function") {
        const canvas = new OffscreenCanvas(target.width, target.height)
        const context = canvas.getContext("2d")
        if (!context) return blob
        context.imageSmoothingEnabled = true
        context.imageSmoothingQuality = "high"
        context.drawImage(bitmap, 0, 0, target.width, target.height)
        return await canvas.convertToBlob({ type: outputType, quality: 0.86 })
      }
      if (typeof document === "undefined") return blob
      const canvas = document.createElement("canvas")
      canvas.width = target.width
      canvas.height = target.height
      const context = canvas.getContext("2d")
      if (!context) return blob
      context.imageSmoothingEnabled = true
      context.imageSmoothingQuality = "high"
      context.drawImage(bitmap, 0, 0, target.width, target.height)
      const encoded = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, outputType, 0.86))
      return encoded ?? blob
    } catch {
      return blob
    } finally {
      bitmap.close()
    }
  })
}

type CacheEntry = {
  promise: Promise<string>
  controller?: AbortController
  url?: string
  bytes: number
  refs: number
  ephemeral: boolean
}

export function createImageUrlCache({
  maxEntries = maxPreviewEntries,
  maxBytes = maxPreviewBytes,
  createUrl = (blob: Blob) => URL.createObjectURL(blob),
  revokeUrl = (url: string) => URL.revokeObjectURL(url),
}: {
  maxEntries?: number
  maxBytes?: number
  createUrl?: (blob: Blob) => string
  revokeUrl?: (url: string) => void
} = {}) {
  const entries = new Map<string, CacheEntry>()
  let totalBytes = 0

  function touch(key: string, entry: CacheEntry) {
    entries.delete(key)
    entries.set(key, entry)
  }

  function evict() {
    for (const [key, entry] of entries) {
      if (entry.refs > 0 || entry.url === undefined) continue
      if (!entry.ephemeral && entries.size <= maxEntries && totalBytes <= maxBytes) continue
      entries.delete(key)
      totalBytes -= entry.bytes
      revokeUrl(entry.url)
    }
  }

  function peek(key: string) {
    const entry = entries.get(key)
    if (!entry?.url || entry.ephemeral) return undefined
    touch(key, entry)
    return entry.url
  }

  function acquire(key: string, load: (signal?: AbortSignal) => Promise<Blob>, { ephemeral = false, cancelWhenUnused = false } = {}) {
    let entry = entries.get(key)
    if (entry) {
      entry.refs++
      if (!ephemeral) entry.ephemeral = false
      touch(key, entry)
    } else {
      const controller = cancelWhenUnused ? new AbortController() : undefined
      const created: CacheEntry = { promise: undefined!, bytes: 0, refs: 1, ephemeral, controller }
      created.promise = load(controller?.signal).then(blob => {
        // A replacement load may already own this key after cancellation.
        if (entries.get(key) !== created) return ""
        created.controller = undefined
        if (created.refs === 0 && created.ephemeral) {
          entries.delete(key)
          return ""
        }
        const url = createUrl(blob)
        created.url = url
        created.bytes = blob.size
        totalBytes += blob.size
        evict()
        return url
      }, error => {
        if (entries.get(key) === created) entries.delete(key)
        throw error
      })
      entry = created
      entries.set(key, entry)
    }
    let released = false
    return {
      promise: entry.promise,
      release() {
        if (released) return
        released = true
        entry.refs = Math.max(0, entry.refs - 1)
        if (!entry.refs && entry.controller && entries.get(key) === entry) {
          entries.delete(key)
          entry.controller.abort()
        }
        evict()
      },
    }
  }

  return { peek, acquire, size: () => entries.size, bytes: () => totalBytes }
}

export const imageUrlCache = createImageUrlCache()
