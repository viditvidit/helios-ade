import { randomUUID } from "node:crypto"
import { spawn } from "node:child_process"
import type { ChildProcessWithoutNullStreams } from "node:child_process"
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { isAbsolute, join } from "node:path"
import { createInterface } from "node:readline"
import { Acp, acpSecrets, record, string } from "./acp.ts"
import { acpArgs, AcpAgent, acpBinary, acpEnvironment, verifyAcp } from "./acpAgent.ts"
import type { AcpAccount } from "./acpAgent.ts"
import { antigravityRelease, installAntigravity } from "./antigravityInstall.ts"
import { activeClaude, claudeRelease, installClaude } from "./claudeInstall.ts"
import { SshPasswords } from "./sshPasswords.ts"
import { acpAuthMethods, acpWebUrl, terminalLaunch } from "./acpAuth.ts"
import type { AgentTerminalInput, HostTerminals } from "./hostTerminals.ts"
import { storedAcpConfig } from "./acpAccount.ts"
import { newerClaudeCli } from "./detection.ts"
import type { Store } from "./store.ts"

const methods = ["oauth-personal", "oauth-business", "gemini-api-key", "agent-platform"]
type Login = { child: ChildProcessWithoutNullStreams; done: Promise<number | null>; url: URL; needsCode: boolean }
type InstallStatus = { state: "installing" | "installed" | "failed"; version?: string; error?: string }

export class AgentSetup {
  private vault: SshPasswords
  private logins = new Map<string, Login | null>()
  private enterprise = new Map<string, { url?: URL; rpc?: Acp; result?: Promise<boolean> }>()
  terminals?: HostTerminals
  private terminalLogins = new Map<string, string>()
  private genericLogins = new Map<string, AcpAgent>()
  private installation?: InstallStatus
  private installAbort?: AbortController
  private releases: string
  private claudeReleases: string
  private claudeInstallation?: InstallStatus
  private claudeAbort?: AbortController

  private store: Store
  private directory: string
  constructor(store: Store, directory: string) {
    this.store = store
    this.directory = directory
    this.vault = new SshPasswords(store.hubId, "agent")
    this.releases = join(directory, "runtimes", "antigravity")
    this.claudeReleases = join(directory, "runtimes", "claude")
    store.db.exec(`CREATE TABLE IF NOT EXISTS agent_accounts(
      account_id TEXT PRIMARY KEY REFERENCES accounts(id), kind TEXT NOT NULL, binary TEXT,
      method TEXT NOT NULL DEFAULT 'oauth-personal', project TEXT, location TEXT, key_saved INTEGER NOT NULL DEFAULT 0
    );
      CREATE TABLE IF NOT EXISTS generic_acp_accounts(account_id TEXT PRIMARY KEY REFERENCES accounts(id), config TEXT NOT NULL)
    `)
  }

  add(id: string, kind: AcpAccount["providerKind"], key: unknown) {
    if (kind === "cursor" && !key && this.store.db.prepare("SELECT 1 FROM agent_accounts WHERE kind='cursor' AND key_saved=0").get()) {
      throw new Error("This computer already has a Cursor CLI login. Remove it first or add an account with an API key.")
    }
    if (key !== undefined && ((kind !== "cursor" && kind !== "claude") || !validKey(key))) {
      throw new Error(kind === "claude" ? "Enter a valid Anthropic API key" : "Enter a valid Cursor API key")
    }
    if (typeof key === "string" && key) this.vault.save(id, key)
    this.store.db.prepare("INSERT INTO agent_accounts(account_id,kind,key_saved) VALUES (?,?,?)").run(id, kind, key ? 1 : 0)
  }

  deleteRows(id: string) {
    const agent = this.store.db.prepare("SELECT key_saved FROM agent_accounts WHERE account_id=?").get(id)
    const generic = this.store.db.prepare("SELECT config FROM generic_acp_accounts WHERE account_id=?").get(id)
    const config = generic ? storedAcpConfig(generic.config) : undefined
    this.store.db.prepare("DELETE FROM generic_acp_accounts WHERE account_id=?").run(id)
    this.store.db.prepare("DELETE FROM agent_accounts WHERE account_id=?").run(id)
    return Boolean(agent?.key_saved || config?.keyNames?.length)
  }

  removeSecret(id: string) {
    try { this.vault.remove(id) } catch { /* Keep DB removal unblocked if the OS vault is locked. */ }
  }

  private settings(account: AcpAccount) {
    return this.store.db.prepare("SELECT method,project,location,key_saved FROM agent_accounts WHERE account_id=?").get(account.id)!
  }

  authMethod(account: AcpAccount) {
    if (account.providerKind === "cursor") return "cursor_login"
    // Claude Code reads its existing login; Helios never starts its ACP authenticate flow.
    if (account.source === "detected" || (account.providerKind === "claude" || account.providerKind === "acp")) return undefined
    return String(this.settings(account).method)
  }

  async prepare(account: AcpAccount) {
    if (account.providerKind === "acp") {
      const config = this.genericConfig(account.id)
      const names = config.keyNames ?? []
      const raw = names.length ? this.vault.read(account.id) : undefined
      const keys = raw ? record(JSON.parse(raw)) : {}
      if (!names.every(name => validKey(keys[name]))) throw new Error("The saved agent keys are unavailable")
      const credentials = Object.fromEntries(names.map(name => [name, string(keys[name])]))
      const env = acpEnvironment(account, { ...config.env, ...credentials })
      acpSecrets.set(env, Object.values(credentials).filter((key): key is string => Boolean(key)))
      const cwd = join(account.home, "catalog")
      await mkdir(cwd, { recursive: true, mode: 0o700 })
      return { binary: acpBinary(account), env, cwd, version: "" }
    }
    const settings = this.settings(account)
    const authMethod = String(settings.method)
    const claudeKey = account.providerKind === "claude" && account.source !== "detected"
    const usesKey = account.providerKind === "cursor" || claudeKey || authMethod === "gemini-api-key" || authMethod === "agent-platform"
    const key = usesKey && settings.key_saved ? this.vault.read(account.id) : undefined
    if (usesKey && settings.key_saved && !key) throw new Error("The saved agent key is unavailable")
    const credentials: NodeJS.ProcessEnv = {}
    let binary = account.binary
    if (account.providerKind === "cursor" && key) credentials.CURSOR_API_KEY = key
    if (claudeKey) {
      if (!key) throw new Error("The saved agent key is unavailable")
      credentials.ANTHROPIC_API_KEY = key
    }
    if (account.providerKind === "antigravity" && account.source !== "detected") {
      if (!binary && !process.env.HELIOS_ANTIGRAVITY_BIN) {
        const active = await this.activeRelease()
        if (active) binary = join(active, process.platform === "win32" ? "agy.exe" : "antigravity")
      }
      const profile = join(account.home, "antigravity-acp")
      await mkdir(profile, { recursive: true, mode: 0o700 })
      const next = join(profile, `settings-${randomUUID()}.tmp`)
      try {
        await writeFile(next, JSON.stringify({
          auth: { type: authMethod }, gcp: { project: settings.project ?? undefined, location: settings.location ?? undefined },
        }), { mode: 0o600, flag: "wx" })
        await rename(next, join(profile, "settings.json"))
      } finally { await rm(next, { force: true }) }
      if (authMethod === "gemini-api-key") {
        if (!key) throw new Error("Add a Gemini API key in account setup")
        credentials.GEMINI_API_KEY = key
      }
      if (authMethod === "agent-platform" && key) credentials.GOOGLE_API_KEY = key
      if (authMethod === "agent-platform" && !key) credentials.GOOGLE_APPLICATION_CREDENTIALS = process.env.GOOGLE_APPLICATION_CREDENTIALS
    }
    if (account.providerKind === "claude") binary = await this.claudeBinary(account)
    const executable = acpBinary({ ...account, binary })
    const env = acpEnvironment(account, credentials)
    // Cloud toggles, base URL overrides, and inherited OAuth tokens must not divert or outrank the saved key.
    if (claudeKey) for (const name of ["ANTHROPIC_BASE_URL", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY"]) delete env[name]
    // claudeEnvironment strips CLAUDE_CODE_EXECUTABLE inherited from a hosting Claude Code session, so the override has its own name.
    if (account.providerKind === "claude") {
      const cli = process.env.HELIOS_CLAUDE_CLI || await newerClaudeCli(executable)
      if (cli) env.CLAUDE_CODE_EXECUTABLE = cli
    }
    const cwd = account.providerKind !== "cursor" && account.source === "detected" ? this.directory : join(account.home, "catalog")
    await mkdir(cwd, { recursive: true, mode: 0o700 })
    const version = await verifyAcp(executable, env)
    return { binary: executable, env, cwd, version }
  }

  /** An explicit path wins; otherwise the managed release, then an adapter on PATH. */
  async claudeBinary(account: Pick<AcpAccount, "binary">) {
    if (account.binary || process.env.HELIOS_CLAUDE_BIN) return account.binary
    return (await activeClaude(this.claudeReleases))?.binary
  }

  async manageClaude(action: "status" | "install") {
    if (action === "status") {
      const installedVersion = (await activeClaude(this.claudeReleases))?.version
      return { managed: true, installation: this.claudeInstallation ?? (installedVersion ? { state: "installed", version: installedVersion } : undefined),
        installedVersion, latestVersion: claudeRelease.version }
    }
    if (this.claudeInstallation?.state === "installing") return { installation: this.claudeInstallation }
    const controller = new AbortController()
    this.claudeAbort = controller
    this.claudeInstallation = { state: "installing" }
    void installClaude(this.claudeReleases, AbortSignal.any([controller.signal, AbortSignal.timeout(30 * 60_000)]))
      .then(version => { this.claudeInstallation = { state: "installed", version } },
        () => { this.claudeInstallation = { state: "failed", error: "Claude Code installation failed. Check network access and disk space, then retry." } })
    return { installation: this.claudeInstallation }
  }

  private async activeRelease() {
    const active = await readFile(join(this.releases, "active"), "utf8").catch(error => {
      if (error.code === "ENOENT") return ""
      throw error
    })
    if (/^[a-f0-9]{128}$/.test(active)) return join(this.releases, active)
  }

  async manageAntigravity(action: "status" | "install", hasAccount: boolean, checkUpdate: boolean) {
    if (action === "status") {
      const active = await this.activeRelease()
      const installedVersion = active ? await readFile(join(active, "version"), "utf8") : undefined
      const managed = Boolean(installedVersion || this.installation || hasAccount)
      let latestVersion: string | undefined
      let checkError: string | undefined
      if (checkUpdate && managed) {
        try { latestVersion = (await antigravityRelease(AbortSignal.timeout(15_000))).version }
        catch (error) { checkError = error instanceof Error ? error.message : "Could not check the Antigravity release." }
      }
      return { managed, checkError, installation: this.installation ?? (installedVersion ? { state: "installed", version: installedVersion } : undefined), installedVersion, latestVersion }
    }
    if (this.installation?.state === "installing") return { installation: this.installation }
    const controller = new AbortController()
    this.installAbort = controller
    this.installation = { state: "installing" }
    void installAntigravity(this.releases, AbortSignal.any([controller.signal, AbortSignal.timeout(30 * 60_000)]))
      .then(version => { this.installation = { state: "installed", version } },
        () => { this.installation = { state: "failed", error: "Antigravity installation failed. Check network access and disk space, then retry." } })
    return { installation: this.installation }
  }

  private genericConfig(id: string) {
    const config = storedAcpConfig(this.store.db.prepare("SELECT config FROM generic_acp_accounts WHERE account_id=?").get(id)?.config)
    if (!config) throw new Error("ACP account configuration is missing")
    return config
  }

  async saveGenericKeys(account: AcpAccount, input: Record<string, unknown>) {
    if (this.signingIn(account.id)) throw new Error("Finish sign-in before changing credentials")
    const config = this.genericConfig(account.id)
    const { binary, cwd, env } = await this.prepare(account)
    const agent = new AcpAgent(account, binary, cwd, env, () => {})
    try {
      await agent.initialize()
      const method = acpAuthMethods(agent.authMethods).find(method => method.id === input.method)
      const names = method?.envVarNames
      const keys = record(input.keys)
      if (!method || !names?.length || !names.every(name => validKey(keys[name]))) throw new Error("Enter each key requested by this agent")
      this.vault.save(account.id, JSON.stringify(Object.fromEntries(names.map(name => [name, keys[name]]))))
      this.store.db.prepare("UPDATE generic_acp_accounts SET config=? WHERE account_id=?")
        .run(JSON.stringify({ ...config, authMethod: method.id, keyNames: names }), account.id)
    } finally { await agent.close() }
    return {}
  }

  private async genericLogin(account: AcpAccount, methodId: unknown) {
    const { binary, env, cwd } = await this.prepare(account)
    const agent = new AcpAgent(account, binary, cwd, env, () => {})
    this.genericLogins.set(account.id, agent)
    let delegated = false
    try {
      await agent.initialize()
      const advertised = agent.authMethods.find(entry => entry.id === methodId)
      const method = advertised && acpAuthMethods([advertised])[0]
      const terminal = advertised && terminalLaunch(advertised)
      if (terminal) {
        if (!this.terminals) throw new Error("The sign-in terminal is unavailable on this computer")
        const sessionId = randomUUID()
        this.terminalLogins.set(account.id, sessionId)
        try {
          await this.terminals.attach({ sessionId, directory: cwd, owner: 1, size: { cols: 80, rows: 24 } },
            { argv: [binary, ...acpArgs(account), ...terminal.args], env: { ...env, ...terminal.env, TERM: "xterm-256color" } })
        } catch (error) {
          this.terminalLogins.delete(account.id)
          throw error
        }
        return { terminal: true }
      }
      if (method?.type !== "agent") throw new Error("Choose a sign-in method advertised by the agent")
      let sendUrl: (url: URL) => void = () => {}
      const address = new Promise<URL>(resolve => { sendUrl = resolve })
      const done = agent.browserLogin(String(methodId), value => {
        const url = acpWebUrl(value)
        if (url) sendUrl(url)
      }).finally(async () => {
        await agent.close()
        if (this.genericLogins.get(account.id) === agent) this.genericLogins.delete(account.id)
      })
      delegated = true
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        const url = await Promise.race([address, done.then(() => undefined), new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("The agent did not return a browser sign-in address.")), 15_000)
        })])
        return url ? { verificationUrl: url.href, loopback: Boolean(url.searchParams.get("redirect_uri")?.startsWith("http://127.0.0.1:")) } : { connected: true }
      } finally { clearTimeout(timer) }
    } finally {
      if (!delegated) {
        this.genericLogins.delete(account.id)
        await agent.close()
      }
    }
  }

  async configure(account: AcpAccount, input: unknown) {
    const settings = record(input)
    if (this.logins.has(account.id) || this.enterprise.has(account.id)) throw new Error("Finish the current agent sign-in before changing setup")
    const binary = string(settings.binary)?.trim()
    if (settings.binary !== undefined && (binary === undefined || (binary && (!isAbsolute(binary) || binary.length > 4096)))) throw new Error("Enter an absolute executable path")
    if (account.providerKind === "claude" && (settings.apiKey !== undefined || settings.method !== undefined || settings.project !== undefined || settings.location !== undefined)) {
      throw new Error(account.source === "detected"
        ? "Add a separate Claude Code (API key) account to use an API key"
        : "Remove and re-add this Claude account to change its API key")
    }
    const previous = this.settings(account)
    const method = string(settings.method) ?? String(previous.method)
    if (!methods.includes(method)) throw new Error("Unsupported Antigravity sign-in method")
    const project = string(settings.project)?.trim() ?? String(previous.project ?? "")
    const location = string(settings.location)?.trim() ?? String(previous.location ?? "")
    if (project.length > 160 || location.length > 160 || (account.providerKind === "antigravity" && method === "oauth-business" && (!project || !location))) throw new Error("Enter a GCP project and location")
    const key = settings.apiKey
    if (key !== undefined && !validKey(key)) throw new Error("Enter a valid API key")
    if (typeof key === "string") this.vault.save(account.id, key)
    const keySaved = account.providerKind === "claude" ? previous.key_saved : key ? 1 : method === previous.method ? previous.key_saved : 0
    this.store.db.prepare("UPDATE agent_accounts SET binary=?,method=?,project=?,location=?,key_saved=? WHERE account_id=?")
      .run(binary === undefined ? account.binary ?? null : binary || null, method, project, location, keySaved, account.id)
    return {}
  }

  async login(account: AcpAccount, code: unknown, method?: unknown) {
    if (account.providerKind === "acp") return this.genericLogin(account, method)
    if (code !== undefined) {
      const enterprise = this.enterprise.get(account.id)
      if (enterprise?.url && enterprise.result) {
        const callback = typeof code === "string" && code.length <= 8192 ? parseUrl(code.trim()) : undefined
        const target = parseUrl(enterprise.url.searchParams.get("redirect_uri") ?? "")
        if (!callback || !target || callback.origin !== target.origin || callback.pathname !== target.pathname ||
          callback.username || callback.password || !callback.searchParams.get("code") ||
          callback.searchParams.get("state") !== enterprise.url.searchParams.get("state")) throw new Error("Paste the final Gemini Enterprise callback address")
        const response = await fetch(callback, { redirect: "manual", signal: AbortSignal.timeout(10_000) })
        await response.body?.cancel()
        if (response.status >= 400 || !await enterprise.result) throw new Error("Gemini Enterprise could not complete sign-in")
        return { connected: true }
      }
      const pending = this.logins.get(account.id)
      if (!pending?.needsCode || typeof code !== "string") throw new Error("Start Antigravity sign-in first")
      const submitted = code.trim()
      const url = parseUrl(submitted)
      if (!/^[\w./~-]{1,2048}$/.test(submitted) && !(url?.origin === "https://antigravity.google" && url.pathname === "/oauth-callback" &&
        url.searchParams.get("state") === pending.url.searchParams.get("state") && url.searchParams.get("code") && !/\s/.test(submitted) && submitted.length < 8192)) throw new Error("Enter the code shown on the Antigravity page")
      pending.child.stdin.end(submitted + "\n")
      if (await pending.done !== 0) throw new Error("Antigravity could not complete sign-in")
      return { connected: true }
    }
    if (account.providerKind === "claude") throw new Error(account.source === "detected" ? "Sign in with Claude Code on this computer, then choose Detect again" : "Remove and re-add this Claude account to change its API key")
    const existing = this.logins.get(account.id)
    if (existing) return { verificationUrl: existing.url.href, needsCode: existing.needsCode }
    if (this.logins.has(account.id)) throw new Error("Sign-in is starting")
    const settings = this.settings(account)
    if (settings.key_saved && (account.providerKind === "cursor" || settings.method === "gemini-api-key" || settings.method === "agent-platform")) return { connected: true }
    const personal = account.providerKind === "antigravity"
    if (personal && settings.method === "oauth-business") return this.loginEnterprise(account)
    if (personal && settings.method === "agent-platform") return { connected: true }
    if (personal && settings.method === "gemini-api-key") throw new Error("Add a Gemini API key in account setup")
    this.logins.set(account.id, null)
    try {
      const { binary, cwd, env } = await this.prepare(account)
      delete env.DISPLAY
      delete env.WAYLAND_DISPLAY
      const child = spawn(binary, personal ? ["acp", "--login"] : ["login"], { cwd, env: { ...env, NO_OPEN_BROWSER: "1" }, stdio: "pipe" })
      child.stdin.on("error", () => {})
      const lifetime = setTimeout(() => child.kill("SIGKILL"), 10 * 60_000)
      const done = new Promise<number | null>(resolve => {
        child.once("error", () => resolve(null))
        child.once("close", resolve)
      }).finally(() => { clearTimeout(lifetime); this.logins.delete(account.id) })
      const url = await new Promise<URL>((resolve, reject) => {
        const timer = setTimeout(() => { child.kill(); reject(new Error("Agent sign-in did not return a browser address")) }, 15_000)
        for (const stream of [child.stdout, child.stderr]) createInterface({ input: stream }).on("line", line => {
          for (const match of line.matchAll(/https:\/\/[^\s"'<>]+/g)) {
            const url = parseUrl(match[0])
            if (!url || url.username || url.password) continue
            if (personal ? url.origin !== "https://accounts.google.com" || url.searchParams.get("redirect_uri") !== "https://antigravity.google/oauth-callback" :
              !["cursor.com", "www.cursor.com", "cursor.sh"].includes(url.hostname)) continue
            clearTimeout(timer); resolve(url)
          }
        })
        void done.then(() => { clearTimeout(timer); reject(new Error("Agent sign-in ended before returning a browser address")) })
      })
      this.logins.set(account.id, { child, done, url, needsCode: personal })
      void done.then(() => { if (this.logins.get(account.id)?.child === child) this.logins.delete(account.id) })
      return { verificationUrl: url.href, needsCode: personal }
    } catch (error) { this.logins.delete(account.id); throw error }
  }

  private async loginEnterprise(account: AcpAccount) {
    const existing = this.enterprise.get(account.id)
    if (existing?.url) return { verificationUrl: existing.url.href, needsCode: false, loopback: true }
    if (existing) throw new Error("Sign-in is starting")
    const pending: { url?: URL; rpc?: Acp; result?: Promise<boolean> } = {}
    this.enterprise.set(account.id, pending)
    try {
      const { binary, cwd, env } = await this.prepare(account)
      delete env.DISPLAY
      delete env.WAYLAND_DISPLAY
      env.BROWSER = "/usr/bin/false"
      const rpc = new Acp(binary, ["acp"], cwd, env, message => { if (message.id !== undefined) rpc.reject(message.id) }, line => {
        const prefix = "Open the following link to authenticate the ACP server: "
        if (!line.startsWith(prefix)) return false
        const url = parseUrl(line.slice(prefix.length).trim())
        if (url?.origin !== "https://accounts.google.com" || !url.searchParams.get("state") || !/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/$/.test(url.searchParams.get("redirect_uri") ?? "")) return false
        pending.url = url
        return true
      })
      pending.rpc = rpc
      const initialized = record(await rpc.request("initialize", { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: "helios", version: "0.1.0" } }))
      if (initialized.protocolVersion !== 1) throw new Error("Antigravity ACP version is unsupported")
      const auth = rpc.request("authenticate", { methodId: "oauth-business" }, 10 * 60_000)
      const complete = auth.then(() => true, () => false).finally(async () => {
        this.enterprise.delete(account.id)
        await rpc.close().catch(() => {})
      })
      pending.result = complete
      for (let check = 0; check < 60 && this.enterprise.has(account.id) && !pending.url; check++) {
        await new Promise(resolve => setTimeout(resolve, 250))
      }
      if (pending.url) return { verificationUrl: pending.url.href, needsCode: false, loopback: true }
      if (this.enterprise.has(account.id)) { await rpc.close(); throw new Error("Gemini Enterprise did not return a sign-in address") }
      if (await complete) return { connected: true }
      throw new Error("Gemini Enterprise sign-in failed")
    } catch (error) {
      this.enterprise.delete(account.id)
      await pending.rpc?.close()
      throw error
    }
  }

  async loginTerminal(id: string, input: AgentTerminalInput) {
    const sessionId = this.terminalLogins.get(id)
    if (!sessionId || !this.terminals) throw new Error("This sign-in terminal is unavailable")
    if (input.action === "read") {
      const after = input.after ?? 0
      if (!Number.isSafeInteger(after) || after < 0) throw new Error("Invalid terminal cursor")
      return this.terminals.read(sessionId, 1, after, 20_000)
    }
    if (input.action !== "write" && input.action !== "resize") throw new Error("Invalid terminal sign-in action")
    const action = input.action === "write" ? { kind: "write", bytes: input.bytes } : { kind: "resize", size: input.size }
    await this.terminals.control({ sessionId, owner: 1, id: randomUUID(), action })
    return {}
  }

  terminalLoginStatus(id: string) {
    const sessionId = this.terminalLogins.get(id)
    if (!sessionId || !this.terminals) return
    const exitCode = this.terminals.exitCode(sessionId)
    return { exited: exitCode !== undefined, success: exitCode === 0 }
  }

  async cancelLogin(id: string) {
    const sessionId = this.terminalLogins.get(id)
    if (sessionId && this.terminals) {
      await this.terminals.control({ sessionId, owner: 1, id: randomUUID(), action: { kind: "close" } })
      this.terminalLogins.delete(id)
    }
    await this.genericLogins.get(id)?.close()
    this.logins.get(id)?.child.kill()
    await this.enterprise.get(id)?.rpc?.close()
  }

  signingIn(id: string) { return this.logins.has(id) || this.enterprise.has(id) || this.genericLogins.has(id) || this.terminalLogins.has(id) }

  active() { return this.installation?.state === "installing" || this.claudeInstallation?.state === "installing" || this.logins.size > 0 || this.enterprise.size > 0 || this.genericLogins.size > 0 || this.terminalLogins.size > 0 }

  close() {
    for (const agent of this.genericLogins.values()) void agent.close().catch(() => {})
    this.installAbort?.abort()
    this.claudeAbort?.abort()
    for (const login of this.logins.values()) login?.child.kill()
    for (const login of this.enterprise.values()) void login.rpc?.close()
  }
}

function parseUrl(text: string) {
  try { return new URL(text) } catch { return undefined }
}

function validKey(key: unknown): key is string {
  return typeof key === "string" && /^\S{1,8192}$/.test(key)
}
