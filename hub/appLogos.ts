// Catalog logos cached on disk as data URLs, so the desktop gets them in one request and loads no remote images.
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const LOGO_LIMIT = 64 * 1024
const MEMORY_LIMIT = 64
const CONCURRENCY = 6
const RETRY_AFTER = 86_400_000
const slugPattern = /^[a-z0-9_-]{1,80}$/i

export class AppLogos {
  private directory: string
  private iconFor: (slug: string) => string | undefined
  private memory = new Map<string, { value: string | null; expires?: number }>()
  private queue: string[] = []
  private queued = new Set<string>()
  private active = 0
  constructor(directory: string, iconFor: (slug: string) => string | undefined) {
    this.directory = directory
    this.iconFor = iconFor
    mkdirSync(directory, { recursive: true, mode: 0o700 })
  }

  private file(slug: string) { return join(this.directory, createHash("sha256").update(slug).digest("hex").slice(0, 32)) }

  private remember(slug: string, entry: { value: string | null; expires?: number }) {
    this.memory.delete(slug)
    this.memory.set(slug, entry)
    if (this.memory.size > MEMORY_LIMIT) this.memory.delete(this.memory.keys().next().value!)
  }

  /** Whether the logo is already cached on disk (or awaiting its failure retry), without reading it into memory. */
  private hasCached(slug: string) {
    const remembered = this.memory.get(slug)
    if (remembered) {
      if (remembered.expires === undefined || Date.now() < remembered.expires) return true
      this.memory.delete(slug)
    }
    const file = this.file(slug)
    if (existsSync(file)) return true
    if (existsSync(`${file}.none`)) return Date.now() < statSync(`${file}.none`).mtimeMs + RETRY_AFTER
    return false
  }

  /** A cached logo, `null` when the app has none, or `undefined` when it still needs fetching. */
  private cached(slug: string) {
    const remembered = this.memory.get(slug)
    if (remembered) {
      if (remembered.expires === undefined || Date.now() < remembered.expires) {
        this.remember(slug, remembered)
        return remembered.value
      }
      this.memory.delete(slug)
    }
    const file = this.file(slug)
    if (existsSync(file)) {
      const value = readFileSync(file, "utf8") || null
      this.remember(slug, { value })
      return value
    }
    // A failed fetch is retried after a day rather than on every page view.
    if (existsSync(`${file}.none`)) {
      const expires = statSync(`${file}.none`).mtimeMs + RETRY_AFTER
      if (Date.now() < expires) { this.remember(slug, { value: null, expires }); return null }
    }
    return undefined
  }

  /** Returns cached logos now and fetches the rest in the background. */
  get(slugs: unknown) {
    if (!Array.isArray(slugs) || slugs.length > 500) throw new Error("Request up to 500 app logos at a time.")
    const logos: Record<string, string | null> = {}
    const pending: string[] = []
    for (const slug of new Set(slugs)) {
      if (typeof slug !== "string" || !slugPattern.test(slug)) continue
      const value = this.cached(slug)
      if (value === undefined) { pending.push(slug); this.enqueue(slug) } else logos[slug] = value
    }
    return { logos, pending }
  }

  /** Fetches every catalog logo once, a few at a time, so later pages open with logos ready. */
  warm(slugs: string[]) {
    for (const slug of slugs) if (slugPattern.test(slug) && !this.hasCached(slug)) this.enqueue(slug)
  }

  private enqueue(slug: string) {
    if (this.queued.has(slug)) return
    this.queued.add(slug)
    this.queue.push(slug)
    this.pump()
  }
  private pump() {
    while (this.active < CONCURRENCY && this.queue.length) {
      const slug = this.queue.shift()!
      this.active++
      void this.fetch(slug).finally(() => { this.active--; this.queued.delete(slug); this.pump() })
    }
  }
  private async fetch(slug: string) {
    const icon = this.iconFor(slug)
    const file = this.file(slug)
    let value: string | null = null
    if (icon?.startsWith("https://")) {
      try {
        const response = await fetch(icon, { signal: AbortSignal.timeout(10_000) })
        const type = response.headers.get("content-type")?.split(";")[0].trim() ?? ""
        const bytes = Buffer.from(await response.arrayBuffer())
        if (response.ok && type.startsWith("image/") && bytes.length <= LOGO_LIMIT) value = `data:${type};base64,${bytes.toString("base64")}`
      } catch { /* Network failures retry after a day. */ }
    }
    if (value) {
      writeFileSync(file, value, { mode: 0o600 })
      if (this.memory.has(slug) || this.memory.size < MEMORY_LIMIT) this.remember(slug, { value })
    } else {
      writeFileSync(`${file}.none`, "", { mode: 0o600 })
      if (this.memory.has(slug) || this.memory.size < MEMORY_LIMIT) this.remember(slug, { value: null, expires: Date.now() + RETRY_AFTER })
    }
  }
}
