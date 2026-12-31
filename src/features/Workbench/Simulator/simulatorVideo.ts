// iOS supplies an AVC configuration record. Android embeds its profile in the first SPS NAL.
function codec(bytes: Uint8Array, description: boolean) {
  let offset = description ? 1 : 4
  if (!description) {
    while (offset + 3 <= bytes.length) {
      if ((bytes[offset - 1] & 31) === 7 && bytes[offset - 2] === 1 && bytes[offset - 3] === 0 && bytes[offset - 4] === 0) break
      offset++
    }
  }
  if (offset + 3 > bytes.length) throw new Error("Missing H.264 configuration.")
  return "avc1." + Array.from(bytes.subarray(offset, offset + 3), byte => byte.toString(16).padStart(2, "0")).join("")
}

async function decode(url: string, signal: AbortSignal, decoder: VideoDecoder, seed: (image: ImageBitmap) => void) {
  const response = await fetch(url, { signal, cache: "no-store" })
  if (!response.ok || !response.body) throw new Error("Video unavailable.")
  const reader = response.body.getReader()
  let buffer = new Uint8Array(0)
  // Keep complete packets as views. Copy only when a packet crosses network chunks.
  async function read(size: number) {
    let partial: Uint8Array<ArrayBuffer> | undefined
    let offset = 0
    while (offset < size) {
      if (!buffer.length) {
        const { value, done } = await reader.read()
        if (done) throw new Error("Video ended.")
        buffer = value
      }
      const slice = buffer.subarray(0, size - offset)
      buffer = buffer.subarray(slice.length)
      if (slice.length === size) return slice
      partial ??= new Uint8Array(size)
      partial.set(slice, offset)
      offset += slice.length
    }
    return partial!
  }

  while (!signal.aborted) {
    const header = await read(4)
    const length = new DataView(header.buffer, header.byteOffset, 4).getUint32(0)
    if (!length || length > 16 * 1024 * 1024) throw new Error("Invalid video packet.")
    const packet = await read(length)
    const tag = packet[0]
    const data = packet.subarray(1)
    if (tag === 7) break
    if (tag === 4 && typeof createImageBitmap === "function") {
      // Show the initial still while the video decoder starts. A late still must never replace live video.
      void createImageBitmap(new Blob([data], { type: "image/jpeg" })).then(seed).catch(() => {})
    } else if (tag === 1) {
      decoder.configure({ codec: codec(data, true), description: data, optimizeForLatency: true })
    } else if (tag === 2 || tag === 3) {
      if (decoder.state === "unconfigured") {
        if (tag !== 2) continue
        decoder.configure({ codec: codec(data, false), optimizeForLatency: true })
      }
      // A network chunk can contain a whole burst. Let the decoder drain before reading more.
      if (decoder.decodeQueueSize >= 6) {
        await new Promise<void>((resolve, reject) => {
          const timer = window.setTimeout(() => reject(new Error("Video decoder stalled.")), 1000)
          decoder.addEventListener("dequeue", () => { window.clearTimeout(timer); resolve() }, { once: true })
        })
        if (signal.aborted) return
      }
      decoder.decode(new EncodedVideoChunk({ type: tag === 2 ? "key" : "delta", timestamp: Math.round(performance.now() * 1000), data }))
    }
  }
}

export function playSimulatorVideo(canvas: HTMLCanvasElement, url: string, fallback: () => void) {
  const context = canvas.getContext("2d", { alpha: false, desynchronized: true })
  if (!context) {
    fallback()
    return
  }
  let cancel: () => void
  let timeout: number | undefined
  let lastRestart = -Infinity
  let waiting = true
  const start = () => {
    const controller = new AbortController()
    let decoder: VideoDecoder | undefined
    waiting = true
    cancel = () => {
      window.clearTimeout(timeout)
      controller.abort()
      if (decoder && decoder.state !== "closed") decoder.close()
    }
    const fail = () => {
      if (controller.signal.aborted) return
      waiting = true
      cancel()
      // Preserve the last frame across a transient stream or decoder failure.
      if (performance.now() - lastRestart < 10_000) return fallback()
      lastRestart = performance.now()
      timeout = window.setTimeout(start, 150)
    }
    timeout = window.setTimeout(fail, 5000)
    try {
      decoder = new VideoDecoder({
        error: fail,
        output(frame) {
          try {
            if (controller.signal.aborted) return
            if (decoder && decoder.decodeQueueSize > 1 && performance.now() - frame.timestamp / 1000 > 40) return
            if (canvas.width !== frame.displayWidth) canvas.width = frame.displayWidth
            if (canvas.height !== frame.displayHeight) canvas.height = frame.displayHeight
            context.drawImage(frame, 0, 0)
            if (waiting) window.clearTimeout(timeout)
            waiting = false
          } catch { fail() } finally { frame.close() }
        },
      })
      void decode(url, controller.signal, decoder, image => {
        try {
          if (controller.signal.aborted || canvas.width) return
          canvas.width = image.width
          canvas.height = image.height
          context.drawImage(image, 0, 0)
        } finally { image.close() }
      }).then(fail, fail)
    } catch { fail() }
  }
  start()
  return {
    stop: () => cancel(),
    // A static screen can legitimately go quiet. Only probe for stalls after interaction.
    expectFrame() {
      if (waiting || performance.now() - lastRestart < 10_000) return
      waiting = true
      timeout = window.setTimeout(() => {
        cancel()
        lastRestart = performance.now()
        start()
      }, 1200)
    },
  }
}
