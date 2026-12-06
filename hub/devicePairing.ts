import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import { readFileSync, renameSync, writeFileSync } from "node:fs"

// Device side of LAN pairing. The device shows a one-time code; the coordinator exchanges it for a bearer token.
// The device keeps only a SHA-256 hash of each token, so a copied data directory cannot be replayed as a token.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789" // 32 symbols: a random byte modulo 32 is unbiased.
const CODE_LENGTH = 10
const CODE_TTL_MS = 5 * 60_000
const MAX_ATTEMPTS = 5
const digest = (value: string) => createHash("sha256").update(value).digest("hex")

// Written without parameter properties: the hub runs under Node's type stripping, which rejects them.
export class DevicePairing {
  private code?: { digest: string; expiresAt: number; attempts: number }
  private tokens: string[]
  private readonly file: string
  constructor(file: string) {
    this.file = file
    try { this.tokens = JSON.parse(readFileSync(file, "utf8")) as string[] }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
      this.tokens = []
    }
  }

  /** Issues the single code to show on the device, replacing any earlier one. */
  issueCode(now = Date.now()) {
    const code = Array.from(randomBytes(CODE_LENGTH), byte => ALPHABET[byte % ALPHABET.length]).join("")
    this.code = { digest: digest(code), expiresAt: now + CODE_TTL_MS, attempts: 0 }
    return { code, expiresAt: this.code.expiresAt }
  }

  /** Exchanges a code for a new token. Wrong, expired, or used codes fail the same way. */
  redeem(input: unknown, now = Date.now()): string {
    const pending = this.code
    const attempt = typeof input === "string" ? digest(input.toUpperCase()) : ""
    if (!pending || now > pending.expiresAt || !attempt || !timingSafeEqual(Buffer.from(attempt), Buffer.from(pending.digest))) {
      if (pending) { pending.attempts++; if (pending.attempts >= MAX_ATTEMPTS || now > pending.expiresAt) this.code = undefined }
      throw new Error("The pairing code is invalid or expired. Create a new code on the device.")
    }
    this.code = undefined
    const token = randomBytes(32).toString("hex")
    this.tokens.push(digest(token))
    this.persist()
    return token
  }

  /** Whether a code is still waiting to be redeemed. */
  pending(): boolean {
    return this.code !== undefined
  }

  accepts(token: unknown): boolean {
    if (typeof token !== "string" || !token) return false
    const hashed = Buffer.from(digest(token))
    return this.tokens.some(stored => timingSafeEqual(Buffer.from(stored), hashed))
  }

  revoke(token: string): boolean {
    const hashed = digest(token)
    const remaining = this.tokens.filter(stored => stored !== hashed)
    if (remaining.length === this.tokens.length) return false
    this.tokens = remaining
    this.persist()
    return true
  }

  private persist() {
    const temporary = `${this.file}.next`
    writeFileSync(temporary, JSON.stringify(this.tokens), { mode: 0o600 })
    renameSync(temporary, this.file)
  }
}
