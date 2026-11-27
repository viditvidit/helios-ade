import { randomUUID } from "node:crypto"
import type { CursorUsageLogin } from "../src/shared/usage.ts"
import { loginCallback } from "./agentLogin.ts"
import { SshPasswords } from "./sshPasswords.ts"
import { cursorAccessToken, CursorAuthorizationExpired, cursorBackend, cursorCliIdentity, cursorQuotaIdentity, readCursorQuota, sameCursorAccount } from "./cursorQuota.ts"
import type { CursorCli, CursorReport } from "./cursorQuota.ts"
import { cursorUsage } from "./usageLimits.ts"
import { acpBinary, acpEnvironment } from "./acpAgent.ts"
import type { AcpAccount } from "./acpAgent.ts"

type Attempt = {
  id: string
  controller: AbortController
  link: Promise<string>
  state: "pending" | "connected" | "failed"
  error?: string
}

function officialEndpoint(env: NodeJS.ProcessEnv) {
  return !env.CURSOR_API_ENDPOINT || env.CURSOR_API_ENDPOINT.replace(/\/$/, "") === cursorBackend
}

export class CursorUsageAuth {
  private readonly vault: SshPasswords
  private attempts = new Map<string, Attempt>()
  constructor(hubId: string) { this.vault = new SshPasswords(hubId, "cursor-usage") }

  active(id?: string) {
    return id ? this.attempts.get(id)?.state === "pending" : [...this.attempts.values()].some(attempt => attempt.state === "pending")
  }

  async read(id: string, cli: CursorCli): Promise<CursorReport> {
    if (!officialEndpoint(cli.env)) return cursorUsage(cli)
    const configured = cli.env.CURSOR_API_KEY
    let key = configured
    if (!key) {
      try { key = this.vault.read(id) }
      catch { return cursorUsage(cli) }
    }
    const needsLogin: CursorReport = { status: "usage-auth", limits: [] }
    if (!key) {
      const report = await cursorUsage(cli).catch(() => needsLogin)
      if (report.status === "ready" && report.limits.length) return { ...report, status: "usage-auth" }
      return report.status === "not-reported" ? needsLogin : report
    }
    const signal = AbortSignal.timeout(12_000)
    try {
      const token = await cursorAccessToken(key, signal)
      let team: number | undefined
      if (!configured) {
        const current = await cursorCliIdentity(cli)
        const authorized = await cursorQuotaIdentity(token, signal, current.team)
        if (!sameCursorAccount(current, authorized)) return needsLogin
        team = current.team
      }
      const report = await readCursorQuota(token, signal, team)
      // Pooled subscriptions may expose personal spend only through the CLI report.
      if (report.status === "not-reported") return await cursorUsage(cli).catch(() => report)
      return report
    } catch (error) {
      if (!configured && error instanceof CursorAuthorizationExpired) return needsLogin
      throw error
    }
  }

  async login(account: AcpAccount, action: string, attemptId?: string): Promise<CursorUsageLogin> {
    const existing = this.attempts.get(account.id)
    if (action !== "start") {
      if (!existing || attemptId !== existing.id) return { state: "ended" }
      if (action === "cancel") {
        existing.controller.abort()
        this.attempts.delete(account.id)
        return { state: "ended" }
      }
      if (existing.state !== "pending") this.attempts.delete(account.id)
      return { state: existing.state, error: existing.error }
    }
    if (existing?.state === "connected") {
      this.attempts.delete(account.id)
      return { state: "connected" }
    }
    if (!officialEndpoint(process.env)) throw new Error("Cursor usage authorization requires the default Cursor endpoint.")
    const [major, minor] = process.versions.node.split(".").map(Number)
    if (major < 22 || major === 22 && minor < 13) throw new Error("Cursor usage sign-in requires Node.js 22.13 or newer on the account’s computer.")
    if (existing?.state === "pending") return { state: "pending", attemptId: existing.id, url: await existing.link }
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5 * 60_000)])
    let resolveLink!: (url: string) => void, rejectLink!: (error: Error) => void
    const link = new Promise<string>((resolve, reject) => { resolveLink = resolve; rejectLink = reject })
    const attempt: Attempt = { id: randomUUID(), controller, link, state: "pending" }
    this.attempts.set(account.id, attempt)
    const run = async () => {
      const cli = { binary: acpBinary(account), env: acpEnvironment(account), cwd: account.home }
      const expected = await cursorCliIdentity(cli)
      const { Cursor } = await import("@cursor/sdk")
      signal.throwIfAborted()
      const result = await Cursor.auth.login({
        backendUrl: cursorBackend, websiteUrl: "https://cursor.com", apiKeyName: "Helios subscription usage",
        store: null, openBrowser: false, signal,
        onLoginUrl: url => { loginCallback("cursor", { verificationUrl: url }); resolveLink(url) },
      })
      const token = await cursorAccessToken(result.apiKey, signal)
      const [actual, current] = await Promise.all([cursorQuotaIdentity(token, signal, expected.team), cursorCliIdentity(cli)])
      if (!sameCursorAccount(expected, actual) || !sameCursorAccount(current, actual)) {
        attempt.error = "Choose the same Cursor account and team as the CLI on this computer."
        throw new Error(attempt.error)
      }
      signal.throwIfAborted()
      try { this.vault.save(account.id, result.apiKey) }
      catch {
        attempt.error = "Unlock the system credential store on this account’s computer and try again."
        throw new Error(attempt.error)
      }
      attempt.state = "connected"
    }
    void run().catch(() => {
      attempt.state = "failed"
      attempt.error ??= signal.aborted ? "Cursor authorization expired or was cancelled." : "Cursor could not authorize usage. Check the CLI sign-in and your team’s permission to create user keys."
      rejectLink(new Error(attempt.error))
    })
    return { state: "pending", attemptId: attempt.id, url: await link }
  }
}
