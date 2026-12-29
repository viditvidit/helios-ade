import { execFile } from "node:child_process"
import { accessSync, constants, statSync } from "node:fs"
import { homedir } from "node:os"
import { delimiter, isAbsolute, join } from "node:path"
import { promisify } from "node:util"
import { Acp, record, records, string } from "./acp.ts"
import { createTextPatch } from "../src/shared/turnFileChanges.ts"
import type { AcpMessage } from "./acp.ts"
import { antigravityEnvironment, antigravityQuestion, antigravityResume, antigravitySteering, antigravityToolTitle } from "./acpAntigravity.ts"
import { claudeEnvironment, claudePlan, claudeQuestion, claudeSteer, claudeUsageLimits } from "./acpClaude.ts"
import { cursorApproval, cursorItem } from "./acpCursor.ts"
import { acpToolFields } from "./acpToolAction.ts"
import type { AcpApproval } from "./acp.ts"
import { agentCommandName, isAcpKind } from "../src/shared/runtime.ts"
import { resolveAcpMode } from "../src/shared/acpMode.ts"
import type { ChatPermission } from "../src/shared/runner.ts"
import type { AccountView, AcpProviderKind, AgentCommand, NativeItem, ProviderCapabilities } from "../src/shared/runtime.ts"

export type AcpAccount = AccountView & { providerKind: AcpProviderKind }
export const isAcp = (account: AccountView | undefined): account is AcpAccount => isAcpKind(account?.providerKind)

const agents = {
  cursor: { names: ["agent", "cursor-agent"], override: "HELIOS_CURSOR_BIN", install: "Cursor CLI", args: ["acp"] },
  antigravity: { names: ["agy"], override: "HELIOS_ANTIGRAVITY_BIN", install: "Antigravity CLI", args: ["acp"] },
  // Settings → Updates installs the managed adapter, which reuses the computer's Claude Code login.
  claude: { names: ["claude-agent-acp"], override: "HELIOS_CLAUDE_BIN", install: "the Claude Code ACP adapter", args: [] },
} satisfies Record<Exclude<AcpProviderKind, "acp">, { names: string[]; override: string; install: string; args: string[] }>
export function resolveAcpBinary(binary: string) {
  try { return acpBinary({ id: "", home: "", name: binary, source: "managed", providerKind: "acp", binary }) }
  catch { return undefined }
}

export function acpArgs(account: AcpAccount, additionalDirectories: string[] = []) {
  const kind = account.providerKind
  if (kind === "acp") return account.acpArgs ?? []
  const args = agents[kind].args
  return kind === "antigravity" ? [...args, ...additionalDirectories.flatMap(dir => ["--add-dir", dir])] : args
}

export function acpBinary(account: AcpAccount) {
  const agent = account.providerKind === "acp" ? undefined : agents[account.providerKind]
  const override = account.binary || (agent && process.env[agent.override])
  const paths = [...(process.env.PATH ?? "").split(delimiter), join(homedir(), ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin"]
  for (const candidate of override && (isAbsolute(override) || agent) ? [override] : paths.filter(isAbsolute).flatMap(path => (override ? [override] : agent?.names ?? []).map(name => join(path, name)))) {
    if (!isAbsolute(candidate)) continue
    try {
      if (!statSync(candidate).isFile()) continue
      accessSync(candidate, constants.X_OK)
      return candidate
    } catch { /* Try the next install location. */ }
  }
  throw new Error(override ? "The configured agent executable is unavailable" : `Install ${agent?.install ?? "an ACP agent"} on this computer or set its binary path`)
}

export function acpEnvironment(account: AcpAccount, credentials: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env = { ...process.env }
  for (const name of [
    "HELIOS_HUB_TOKEN", "HELIOS_CONTEXT_TOKEN", "OPENAI_API_KEY", "CODEX_API_KEY", "CODEX_ACCESS_TOKEN",
    "CURSOR_API_KEY", "CURSOR_AUTH_TOKEN", "GEMINI_API_KEY", "GOOGLE_API_KEY", "GOOGLE_APPLICATION_CREDENTIALS",
    "GOOGLE_CLOUD_PROJECT", "GOOGLE_CLOUD_LOCATION", "GOOGLE_GENAI_USE_VERTEXAI", "GOOGLE_CLOUD_QUOTA_PROJECT",
    "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN",
  ]) delete env[name]
  const managed = account.source !== "detected"
  // A Claude account stays pinned to the config directory it was registered with, detected or managed.
  const native = account.providerKind === "claude" ? claudeEnvironment(env, account.home) : env
  return { ...native, NO_OPEN_BROWSER: "1", ...(account.providerKind === "antigravity" && managed ? antigravityEnvironment(account) : {}), ...credentials }
}

export async function verifyAcp(binary: string, env: NodeJS.ProcessEnv) {
  const { stdout, stderr } = await promisify(execFile)(binary, ["--version"], { env, timeout: 5000, maxBuffer: 64_000 })
    .catch(() => { throw new Error("Could not check this agent executable. Verify the installation or binary path.") })
  return stdout.trim() || stderr.trim()
}

type Choice = { id: string; name: string; description?: string }
function choices(value: unknown, describe = false): Choice[] {
  return records(value).flatMap(option => Array.isArray(option.options) ? choices(option.options, describe) : (() => {
    const id = string(option.id) ?? string(option.value) ?? string(option.modelId)
    const description = describe && string(option.description)?.slice(0, 400)
    return id ? [{ id, name: string(option.name) ?? id, ...(description && { description }) }] : []
  })())
}

export class AcpAgent {
  readonly rpc: Acp
  private initialized = false
  private catalogChanged?: () => void
  private loginUrl?: (value: string) => void
  resumed = false
  private account: AcpAccount
  private init: Record<string, unknown> = {}
  private session: Record<string, unknown> = {}
  private config: Record<string, unknown>[] = []
  private handling = false
  private replay?: (message: AcpMessage) => void
  private authInProgress = false
  private authLinkRequired = false
  private stopping?: ReturnType<typeof setTimeout>
  sessionId?: string
  commands?: AgentCommand[]
  private reply?: string
  private additionalDirectories: string[]

  constructor(account: AcpAccount, binary: string, cwd: string, env: NodeJS.ProcessEnv, receive: (message: AcpMessage) => void, additionalDirectories: string[] = []) {
    this.account = account
    this.additionalDirectories = additionalDirectories
    this.rpc = new Acp(binary, acpArgs(account, additionalDirectories), cwd, env, message => {
      const params = record(message.params)
      if (message.method === "session/update") {
        const update = record(params.update)
        if (update.sessionUpdate === "available_commands_update") {
          const seen = new Set<string>()
          this.commands = records(update.availableCommands).slice(0, 100).flatMap(command => {
            if (typeof command.name !== "string" || !agentCommandName.test(command.name) || command.name === "logout" || seen.has(command.name)) return []
            seen.add(command.name)
            const hint = string(record(command.input).hint)?.trim().slice(0, 120)
            return [{ name: command.name, description: (string(command.description) ?? "").slice(0, 400), ...(hint ? { hint } : {}) }]
          })
        }
        if (update.sessionUpdate === "config_option_update") this.config = records(update.configOptions)
        if (update.sessionUpdate === "config_option_update" || update.sessionUpdate === "available_commands_update") this.catalogChanged?.()
        const text = string(record(update.content).text)
        if (this.reply !== undefined && update.sessionUpdate === "agent_message_chunk" && text) this.reply += text
      }
      if (this.replay && message.id === undefined) this.replay(message)
      else if (this.handling) receive(message)
      else if (message.id !== undefined) this.rpc.reject(message.id)
    }, line => {
      if (this.loginUrl && !line.trimStart().startsWith("{")) {
        this.loginAddress(line)
        return true
      }
      if (!this.authInProgress || !line.startsWith("Open the following link to authenticate the ACP server: ")) return false
      this.authLinkRequired = true
      void this.rpc.close()
      return true
    }, account.providerKind === "acp" ? line => this.loginAddress(line) : undefined)
  }

  // Agents on another computer cannot open the desktop browser, so their sign-in link is read from stderr.
  private loginAddress(line: string) {
    const url = /https:\/\/[^\s<>"']+/u.exec(line.slice(0, 16_384))?.[0]
    if (url) this.loginUrl?.(url)
  }

  async browserLogin(methodId: string, onUrl: (value: string) => void) {
    await this.initialize()
    this.loginUrl = onUrl
    try { await this.rpc.request("authenticate", { methodId }, 10 * 60_000) }
    finally { this.loginUrl = undefined }
  }

  async initialize(authMethod?: string) {
    if (!this.initialized) {
      const clientCapabilities = this.account.providerKind === "claude" ? { elicitation: { form: {} } }
        : this.account.providerKind === "acp" ? { auth: { terminal: true }, _meta: { "terminal-auth": true } } : {}
      this.init = record(await this.rpc.request("initialize", {
        protocolVersion: 1, clientCapabilities, clientInfo: { name: "helios", title: "Helios", version: "0.1.0" },
      }))
      if (this.init.protocolVersion !== 1) throw new Error("Agent does not support ACP version 1")
      this.initialized = true
    }
    const advertisedAuth = this.authMethods.some(method => method.id === authMethod)
    if (authMethod && !advertisedAuth && this.account.providerKind === "antigravity") {
      throw new Error("This agent does not offer the selected sign-in method")
    }
    if (authMethod && advertisedAuth) {
      this.authInProgress = true
      this.authLinkRequired = false
      try { await this.rpc.request("authenticate", { methodId: authMethod }) }
      catch (error) {
        if (this.authLinkRequired) throw Object.assign(new Error("Sign in to this account"), { code: -32000 })
        throw error
      }
      finally { this.authInProgress = false }
    }
  }

  get authMethods() { return records(this.init.authMethods) }

  get canLoadHistory() { return record(this.init.agentCapabilities).loadSession === true }

  async historyPage(cwd?: string, cursor?: string) {
    const capabilities = record(record(this.init.agentCapabilities).sessionCapabilities)
    if (!capabilities.list || !this.canLoadHistory) throw new Error("This CLI does not advertise session listing and transcript loading")
    return record(await this.rpc.request("session/list", { cwd, cursor }))
  }

  async replayHistory(cwd: string, sessionId: string, receive: (message: AcpMessage) => void) {
    if (!this.canLoadHistory) throw new Error("This CLI does not advertise transcript loading")
    this.replay = receive
    try { await this.rpc.request("session/load", { cwd, sessionId, mcpServers: [] }, 20_000) }
    finally { this.replay = undefined }
  }

  async open(cwd: string, mcpServers: object[], nativeId?: string, authMethod?: string) {
    await this.initialize(authMethod)
    const sessionCapabilities = record(record(this.init.agentCapabilities).sessionCapabilities)
    if (this.account.providerKind === "claude" && this.additionalDirectories.length && !sessionCapabilities.additionalDirectories) {
      throw new Error("This Claude Code adapter cannot open additional project folders. Update the adapter on this computer in Settings → Updates.")
    }
    const params = { cwd, mcpServers, ...(this.account.providerKind === "claude" && sessionCapabilities.additionalDirectories
      ? { additionalDirectories: this.additionalDirectories } : {}) }
    if (nativeId && this.account.providerKind === "cursor" && record(this.init.agentCapabilities).loadSession !== true) {
      throw new Error("The installed Cursor CLI does not support session loading")
    }
    const method = this.account.providerKind === "acp"
      ? sessionCapabilities.resume ? "session/resume" : this.canLoadHistory ? "session/load" : undefined
      : this.account.providerKind === "cursor" ? "session/load" : antigravityResume
    const resumedId = method ? nativeId : undefined
    this.session = record(await this.rpc.request(resumedId ? method! : "session/new",
      resumedId ? { ...params, sessionId: resumedId } : params))
    this.resumed = Boolean(resumedId)
    const returned = string(this.session.sessionId)
    if ((!resumedId && !returned) || (resumedId && returned && returned !== resumedId)) throw new Error("ACP session identity mismatch")
    this.sessionId = resumedId ?? returned
    if (Array.isArray(this.session.configOptions)) this.config = records(this.session.configOptions)
    return this.sessionId!
  }

  async waitForCatalog(timeout = 1_500, commandsOnly = false) {
    const ready = () => this.commands !== undefined && (commandsOnly || this.models.some(model => model.id !== "default"))
    if (ready()) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let unsubscribe = () => {}
    try {
      await new Promise<void>(resolve => {
        this.catalogChanged = () => { if (ready()) resolve() }
        unsubscribe = this.rpc.onDisconnect(resolve)
        timer = setTimeout(resolve, timeout)
      })
    } finally {
      clearTimeout(timer)
      unsubscribe()
      this.catalogChanged = undefined
    }
  }

  private option(category: string) { return this.config.find(option => option.category === category || option.id === category) }
  private async setOption(option: Record<string, unknown>, value: string, force = false) {
    if (!force && option.currentValue === value) return value
    const result = record(await this.rpc.request("session/set_config_option", { sessionId: this.sessionId, configId: option.id, value }))
    if (Array.isArray(result.configOptions)) {
      this.config = records(result.configOptions)
      return string(this.config.find(entry => entry.id === option.id)?.currentValue) ?? value
    }
    option.currentValue = value
    return value
  }

  get currentMode() {
    return string(this.option("mode")?.currentValue) ?? string(record(this.session.modes).currentModeId)
  }

  get reasoningOptions() {
    const option = this.option("thought_level")
    const efforts = choices(option?.options)
    return {
      reasoningEfforts: efforts.map(value => value.id),
      reasoningEffortLabels: Object.fromEntries(efforts.map(value => [value.id, value.name])),
      defaultReasoningEffort: string(option?.currentValue),
    }
  }

  get capabilities(): ProviderCapabilities {
    const prompt = record(record(this.init.agentCapabilities).promptCapabilities)
    return {
      modes: choices(this.option("mode")?.options ?? record(this.session.modes).availableModes, true), currentMode: this.currentMode, commands: this.commands,
      steer: this.account.providerKind === "claude" || (this.account.providerKind === "antigravity" && antigravitySteering(record(this.init.agentInfo).version)),
      images: prompt.image === true, audio: prompt.audio === true, embeddedContext: prompt.embeddedContext === true,
    }
  }

  get models() {
    const modelState = record(this.session.models)
    const option = this.option("model")
    const current = string(option?.currentValue) ?? string(modelState.currentModelId)
    const models = choices(option?.options ?? modelState.availableModels)
    const entries = models.length ? models : [{ id: current ?? "default", name: current ?? "Default" }]
    return entries.sort((a, b) => Number(b.id === current) - Number(a.id === current)).map(entry => ({
      ...entry, ...(this.account.providerKind !== "acp" || entry.id === (current ?? "default") ? this.reasoningOptions : {}),
    }))
  }

  async configure(model: string, effort?: string, mode?: string, permission?: ChatPermission) {
    const modelOption = this.option("model")
    const state = record(this.session.models)
    if (model !== "default" && !this.models.some(entry => entry.id === model)) throw new Error("The selected model is unavailable in this ACP session")
    if (modelOption && model !== "default") await this.setOption(modelOption, model)
    else if (state.currentModelId && state.currentModelId !== model && model !== "default") {
      await this.rpc.request("session/set_model", { sessionId: this.sessionId, modelId: model })
      state.currentModelId = model
    }
    const effortOption = this.option("thought_level")
    if (effort && effortOption && choices(effortOption.options).some(value => value.id === effort)) await this.setOption(effortOption, effort)
    const selected = resolveAcpMode(this.account.providerKind, this.capabilities.modes, permission, mode)
    if (!selected && permission === "workspace-auto" && this.account.providerKind !== "acp") throw new Error("This agent does not advertise a compatible workspace mode. Choose a native mode for this chat.")
    if (!selected) return this.currentMode
    return this.setMode(selected)
  }

  async setMode(selected: string, force = false) {
    if (!this.capabilities.modes.some(entry => entry.id === selected)) throw new Error("The selected agent mode is not available in this session")
    const modeOption = this.option("mode")
    if (modeOption) return this.setOption(modeOption, selected, force)
    const modes = record(this.session.modes)
    if (force || modes.currentModeId !== selected) {
      await this.rpc.request("session/set_mode", { sessionId: this.sessionId, modeId: selected })
      if (this.session.modes && typeof this.session.modes === "object") modes.currentModeId = selected
    }
    return selected
  }

  prompt(prompt: object[]) {
    this.handling = true
    return this.rpc.request("session/prompt", { sessionId: this.sessionId, prompt }, 0)
  }

  steer(text: string, media: object[] = []) {
    if (!this.capabilities.steer) throw new Error("This agent does not support live follow-ups")
    const method = this.account.providerKind === "claude" ? claudeSteer : "session/prompt"
    return this.rpc.request(method, { sessionId: this.sessionId, prompt: [{ type: "text", text }, ...media] }, 15_000)
  }

  /** Runs the adapter's local `/usage` command, which reads plan limits without a model request. */
  async claudeUsage(timeout = 30_000) {
    this.reply = ""
    try {
      await this.rpc.request("session/prompt", { sessionId: this.sessionId, prompt: [{ type: "text", text: "/usage" }] }, timeout)
      return claudeUsageLimits(this.reply)
    } finally { this.reply = undefined }
  }

  stop() {
    if (this.rpc.connected) this.rpc.notify("session/cancel", { sessionId: this.sessionId })
    this.stopping = setTimeout(() => void this.rpc.close().catch(() => {}), 10_000)
  }

  close(graceful = false) {
    clearTimeout(this.stopping)
    return this.rpc.close(graceful)
  }
}

export function acpApproval(message: AcpMessage, kind: AcpProviderKind): AcpApproval | undefined {
  const params = record(message.params)
  const cursor = kind === "cursor"
  if (cursor) {
    const extension = cursorApproval(message.method, params)
    if (extension) return extension
  }
  if (kind === "claude" && message.method === "elicitation/create") return claudeQuestion(params)
  if (message.method !== "session/request_permission") return
  if (kind === "antigravity" && string(record(params.toolCall).toolCallId)?.startsWith("interaction_")) return antigravityQuestion(params)
  const plan = kind === "claude" ? claudePlan(params) : undefined
  const options = records(params.options).flatMap(option => {
    const id = string(option.optionId), label = string(option.name)
    return id && label && ["allow_once", "allow_always", "reject_once", "reject_always"].includes(String(option.kind)) ? [{ id, label }] : []
  })
  if (!options.length) return
  return {
    method: message.method, details: plan ?? JSON.stringify(params.toolCall, null, 2) ?? "", options,
    respond: input => ({ outcome: input.decision === "cancel" ? { outcome: "cancelled" } : { outcome: "selected", optionId: input.decision } }),
  }
}

const MAX_OUTPUT = 32_000

// Slicing JSON mid-string leaves an unreadable receipt, so oversized edits keep their patch instead of both file texts.
function acpOutput(value: unknown) {
  const full = JSON.stringify(value)
  if (full.length <= MAX_OUTPUT || !Array.isArray(value)) return full.slice(0, MAX_OUTPUT)
  const compact = value.map(part => {
    const edit = record(part)
    if (edit.type !== "diff" || typeof edit.path !== "string" || typeof edit.newText !== "string") return part
    const diff = createTextPatch(edit.path, typeof edit.oldText === "string" ? edit.oldText : "", edit.newText)
    return { type: "diff", path: edit.path, ...(diff ? { patch: diff.patch } : {}) }
  })
  const text = JSON.stringify(compact)
  return (text.length <= MAX_OUTPUT ? text : JSON.stringify(compact.map(part => ({ ...record(part), patch: undefined })))).slice(0, MAX_OUTPUT)
}

export function acpItem(message: AcpMessage, items: NativeItem[], kind: AcpProviderKind): NativeItem | undefined {
  const cursor = kind === "cursor"
  const params = record(message.params)
  if (message.method !== "session/update") return cursor ? cursorItem(message.method, params) : undefined
  const update = record(params.update)
  const previous = items.at(-1)
  const text = string(record(update.content).text)
  if (text !== undefined && update.sessionUpdate === "agent_message_chunk") {
    return { id: previous?.type === "agentMessage" ? previous.id : "", type: "agentMessage", text: (previous?.type === "agentMessage" ? previous.text ?? "" : "") + text }
  }
  if (text !== undefined && update.sessionUpdate === "agent_thought_chunk") {
    return { id: previous?.type === "reasoning" ? previous.id : "", type: "reasoning", summary: [(previous?.type === "reasoning" ? previous.summary?.[0] ?? "" : "") + text] }
  }
  if ((update.sessionUpdate === "tool_call" || update.sessionUpdate === "tool_call_update") && typeof update.toolCallId === "string") {
    const prior = items.find(item => item.id === update.toolCallId)
    return {
      id: update.toolCallId, type: "mcpToolCall",
      ...(kind === "antigravity" && update.kind === "execute" ? { backgroundWork: record(update.rawInput).IsDaemon !== true } : {}),
      ...acpToolFields(update, prior),
      tool: (kind === "antigravity" || kind === "claude" ? antigravityToolTitle(update) : string(update.title)) || string(update.name),
      status: string(update.status) ?? (update.sessionUpdate === "tool_call" && !prior ? "pending" : undefined),
      ...(update.content !== undefined || update.rawOutput !== undefined ? { aggregatedOutput: acpOutput(update.content ?? update.rawOutput) } : {}),
    }
  }
  if (update.sessionUpdate === "plan") return {
    id: "acp-progress", type: "mcpToolCall", tool: "Plan progress",
    aggregatedOutput: records(update.entries).map(entry => `${entry.status === "completed" ? "[x]" : "[ ]"} ${string(entry.content) ?? ""}`).join("\n"),
  }
  if (update.sessionUpdate === "usage_update") return { id: "acp-usage", type: "mcpToolCall", tool: "Usage", aggregatedOutput: JSON.stringify(update, null, 2).slice(0, 8_000) }
}
