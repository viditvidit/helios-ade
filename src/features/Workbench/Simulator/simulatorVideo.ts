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
      if (decoder.decodeQueueSize > 12) throw new Error("Video decoder stalled.")
      decoder.decode(new EncodedVideoChunk({ type: tag === 2 ? "key" : "delta", timestamp: Math.round(performance.now() * 1000), data }))
    }
  }
}

export function playSimulatorVideo(canvas: HTMLCanvasElement, url: string, fallback: () => void) {
  const controller = new AbortController()
  const context = canvas.getContext("2d", { alpha: false, desynchronized: true })
  if (!context) return fallback()
  const timeout = window.setTimeout(fail, 5000)
  let decoder: VideoDecoder | undefined
  function stop() {
    window.clearTimeout(timeout)
    controller.abort()
    if (decoder && decoder.state !== "closed") decoder.close()
  }
  function fail() {
    if (controller.signal.aborted) return
    stop()
    fallback()
  }
  try {
    decoder = new VideoDecoder({
      error: fail,
      output(frame) {
        try {
          if (controller.signal.aborted) return
          window.clearTimeout(timeout)
          if (canvas.width !== frame.displayWidth) canvas.width = frame.displayWidth
          if (canvas.height !== frame.displayHeight) canvas.height = frame.displayHeight
          context.drawImage(frame, 0, 0)
        } finally {
          frame.close()
        }
      },
    })
    void decode(url, controller.signal, decoder, image => {
      try {
        if (controller.signal.aborted || canvas.width) return
        canvas.width = image.width
        canvas.height = image.height
        context.drawImage(image, 0, 0)
      } finally {
        image.close()
      }
    }).then(fail, fail)
  } catch { fail() }
  return stop
}
