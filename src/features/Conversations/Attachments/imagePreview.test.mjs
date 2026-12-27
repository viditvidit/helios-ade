import assert from "node:assert/strict"
import test from "node:test"
import { createImageUrlCache, downsampleImage, fitDimensions } from "./imagePreview.ts"

test("fitDimensions preserves aspect ratio and never upscales", () => {
  assert.deepEqual(fitDimensions(1440, 8000, 1152), { width: 207, height: 1152 })
  assert.deepEqual(fitDimensions(4064, 2324, 1152), { width: 1152, height: 659 })
  assert.equal(fitDimensions(800, 600, 1152), undefined)
  assert.equal(fitDimensions(1152, 648, 1152), undefined)
  assert.equal(fitDimensions(0, 100, 1152), undefined)
})

test("downsampleImage skips animated GIFs unchanged", async () => {
  const gif = new Blob([new Uint8Array([0x47, 0x49, 0x46])], { type: "image/gif" })
  assert.equal(await downsampleImage(gif, 512), gif)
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
