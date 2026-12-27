import assert from "node:assert/strict"
import test from "node:test"
import { createImageUrlCache, dataUrlToBlob, downsampleImage, fitDimensions, isAnimatedRaster } from "./imagePreview.ts"

test("fitDimensions preserves aspect ratio and never upscales", () => {
  assert.deepEqual(fitDimensions(1440, 8000, 1152), { width: 207, height: 1152 })
  assert.deepEqual(fitDimensions(4064, 2324, 1152), { width: 1152, height: 659 })
  assert.equal(fitDimensions(800, 600, 1152), undefined)
  assert.equal(fitDimensions(1152, 648, 1152), undefined)
  assert.equal(fitDimensions(0, 100, 1152), undefined)
})

function pngChunk(type, data) {
  const chunk = new Uint8Array(12 + data.length)
  new DataView(chunk.buffer).setUint32(0, data.length)
  for (let i = 0; i < 4; i++) chunk[4 + i] = type.charCodeAt(i)
  chunk.set(data, 8)
  return chunk
}

function makePng(chunks) {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const total = sig.length + chunks.reduce((sum, part) => sum + part.length, 0)
  const out = new Uint8Array(total)
  out.set(sig, 0)
  let offset = sig.length
  for (const part of chunks) { out.set(part, offset); offset += part.length }
  return new Blob([out], { type: "image/png" })
}

function makeWebp(chunkType, flags = 0) {
  const bytes = new Uint8Array(30)
  const writeTag = (offset, tag) => { for (let i = 0; i < 4; i++) bytes[offset + i] = tag.charCodeAt(i) }
  writeTag(0, "RIFF")
  writeTag(8, "WEBP")
  writeTag(12, chunkType)
  bytes[20] = flags
  return new Blob([bytes], { type: "image/webp" })
}

test("dataUrlToBlob decodes base64 image data URLs locally without fetch", async () => {
  const raw = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const url = `data:image/png;base64,${Buffer.from(raw).toString("base64")}`
  const blob = dataUrlToBlob(url)
  assert.ok(blob)
  assert.equal(blob.type, "image/png")
  assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), raw)
  assert.equal(dataUrlToBlob("https://example.com/a.png"), undefined)
  assert.equal(dataUrlToBlob("data:text/plain;base64,SGk="), undefined)
})

test("isAnimatedRaster detects GIF, APNG, and animated WebP while allowing static rasters", async () => {
  const gif = new Blob([new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0])], { type: "image/gif" })
  assert.equal(await isAnimatedRaster(gif), true)
  assert.equal(await downsampleImage(gif, 512), gif)

  const staticPng = makePng([pngChunk("IHDR", new Uint8Array(13)), pngChunk("IDAT", new Uint8Array(4))])
  const apng = makePng([pngChunk("IHDR", new Uint8Array(13)), pngChunk("acTL", new Uint8Array(8)), pngChunk("IDAT", new Uint8Array(4))])
  const apngAfterMeta = makePng([pngChunk("IHDR", new Uint8Array(13)), pngChunk("tEXt", new Uint8Array(128)), pngChunk("acTL", new Uint8Array(8)), pngChunk("IDAT", new Uint8Array(4))])
  assert.equal(await isAnimatedRaster(staticPng), false)
  assert.equal(await isAnimatedRaster(apng), true)
  assert.equal(await isAnimatedRaster(apngAfterMeta), true)
  assert.equal(await downsampleImage(apng, 512), apng)

  const staticWebp = makeWebp("VP8X", 0x10)
  const animatedWebp = makeWebp("VP8X", 0x12)
  assert.equal(await isAnimatedRaster(staticWebp), false)
  assert.equal(await isAnimatedRaster(animatedWebp), true)
  assert.equal(await downsampleImage(animatedWebp, 512), animatedWebp)
})

test("createImageUrlCache deduplicates, enforces byte budget, and respects active refs", async () => {
  let nextId = 0
  const revoked = []
  const cache = createImageUrlCache({
    maxEntries: 4,
    maxBytes: 100,
    createUrl: blob => `blob:${++nextId}:${blob.size}`,
    revokeUrl: url => revoked.push(url),
  })

  // Concurrent acquires share one load and one Object URL.
  let loads = 0
  const loadA = () => { loads++; return Promise.resolve(new Blob([new Uint8Array(60)])) }
  const a1 = cache.acquire("att:a:1152", loadA)
  const a2 = cache.acquire("att:a:1152", loadA)
  const [urlA1, urlA2] = await Promise.all([a1.promise, a2.promise])
  assert.equal(loads, 1)
  assert.equal(urlA1, urlA2)
  assert.equal(cache.peek("att:a:1152"), urlA1)

  // Over byte budget while A still has active refs: A must NOT be revoked yet.
  const b = cache.acquire("att:b:1152", () => Promise.resolve(new Blob([new Uint8Array(60)])))
  await b.promise
  assert.deepEqual(revoked, [])

  // Releasing one ref on A keeps it alive; releasing the second allows eviction.
  a1.release()
  assert.deepEqual(revoked, [])
  a2.release()
  assert.deepEqual(revoked, [urlA1])
  assert.equal(cache.peek("att:a:1152"), undefined)
  b.release()

  // Ephemeral full-res entries are not peekable and revoke immediately on release.
  const full = cache.acquire("att:c:full", () => Promise.resolve(new Blob([new Uint8Array(200)])), { ephemeral: true })
  const urlFull = await full.promise
  assert.equal(cache.peek("att:c:full"), undefined)
  full.release()
  assert.ok(revoked.includes(urlFull))

  // Failed loads clear the cache entry so a subsequent retry runs again.
  let attempts = 0
  await assert.rejects(cache.acquire("att:fail:1152", () => {
    attempts++
    return Promise.reject(new Error("boom"))
  }).promise, /boom/)
  const retry = cache.acquire("att:fail:1152", () => {
    attempts++
    return Promise.resolve(new Blob([new Uint8Array(10)]))
  })
  assert.match(await retry.promise, /^blob:/)
  assert.equal(attempts, 2)
  retry.release()
})
