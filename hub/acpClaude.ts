import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { realpathSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import { record, records, string } from "./acp.ts"
import type { AcpApproval } from "./acp.ts"
import type { UsageLimit } from "../src/shared/usage.ts"

export const claudeSteer = "_session/steering"

// Variables that describe the Claude Code session hosting Helios rather than the agent Helios starts.
const hostSession = ["CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SESSION_ID", "CLAUDE_CODE_SSE_PORT", "CLAUDE_CODE_EXECUTABLE", "ELECTRON_RUN_AS_NODE"]

export function claudeEnvironment(env: NodeJS.ProcessEnv, home: string) {
  for (const name of hostSession) delete env[name]
  // Pin the account to its recorded config directory. The default directory leaves CLAUDE_CONFIG_DIR unset, which keeps
  // its Keychain login; changing HOME would hide that login, so only the config directory moves.
  let standard = join(homedir(), ".claude")
  try { standard = realpathSync(standard) } catch { /* No default directory exists. */ }
  const { CLAUDE_CONFIG_DIR: _inherited, ...rest } = env
  return home === standard ? rest : { ...rest, CLAUDE_CONFIG_DIR: home }
}

/** The plan Claude proposes when it leaves plan mode, if this permission request is for ExitPlanMode. */
export function claudePlan(params: Record<string, unknown>) {
  const options = records(params.options)
  if (!options.some(option => string(option.optionId)?.startsWith("exit-plan-"))) return
  return string(record(record(params.toolCall).rawInput).plan)
}

type Field = { id: string; question: string; multiple: boolean; custom: boolean; options?: { id: string; label: string; description?: string }[] }

/** AskUserQuestion and MCP elicitations arrive as ACP form elicitations. */
export function claudeQuestion(params: Record<string, unknown>): AcpApproval | undefined {
  if (params.mode !== "form") return
  const properties = Object.entries(record(record(params.requestedSchema).properties))
  const single = properties.filter(([id]) => !id.endsWith("_custom")).length === 1
  const fields: Field[] = properties.flatMap(([id, value]) => {
    const schema = record(value)
    // The optional "Other" companion of a choice; the choice itself carries the question.
    if (id.endsWith("_custom") && properties.some(([other]) => `${other}_custom` === id)) return []
    const multiple = schema.type === "array"
    const choices = records(multiple ? record(schema.items).anyOf : schema.oneOf ?? schema.anyOf).flatMap(option => {
      const id = string(option.const)
      return id ? [{ id, label: string(option.title) ?? id, description: string(option.description) }] : []
    })
    if (schema.type !== "string" && !multiple) return []
    const question = (single ? string(params.message) : undefined) ?? string(schema.description) ?? string(schema.title) ?? string(params.message) ?? id
    const custom = choices.length > 0 && properties.some(([other]) => other === `${id}_custom`)
    return [{ id, question, multiple, custom, options: choices.length ? choices : undefined }]
  })
  if (!fields.length) return
  return {
    method: "elicitation/create", details: string(params.message) ?? "",
    questions: fields.map(({ id, question, multiple, custom, options }) => ({ id, question, multiple, allowsOther: custom || undefined, options: options ?? null })),
    respond: input => {
      if (input.decision === "cancel") return { action: "cancel" }
      if (input.decision === "decline") return { action: "decline" }
      const content = Object.fromEntries(fields.flatMap(field => {
        const answers = input.answers?.[field.id]?.answers.filter(Boolean) ?? []
        // A value that matches no offered choice is the user's own answer for the companion field.
        const picks = field.options ? answers.filter(answer => field.options!.some(option => option.id === answer)) : answers
        const own = field.custom ? answers.find(answer => !picks.includes(answer)) : undefined
        return [
          ...(picks.length ? [[field.id, field.multiple ? picks : picks[0]]] : []),
          ...(own ? [[`${field.id}_custom`, own]] : []),
        ]
      }))
      return { action: "accept", content }
    },
  }
}

export type ClaudeAuth = { authenticated: boolean; identity?: string; accountKey?: string; subscription?: boolean }

/** Reads the login from the installed Claude Code CLI, which answers locally in a fraction of a second. */
export async function claudeCliLogin(binary: string, env: NodeJS.ProcessEnv): Promise<ClaudeAuth> {
  const { stdout } = await promisify(execFile)(binary, ["auth", "status", "--json"], { env, timeout: 8000, killSignal: "SIGKILL", maxBuffer: 256_000 })
  const status = record(JSON.parse(stdout))
  if (status.loggedIn !== true) return { authenticated: false }
  const email = string(status.email), organization = string(status.orgId)
  return {
    authenticated: true,
    identity: [email, string(status.orgName)].filter(Boolean).join(" · ") || "Signed in",
    accountKey: email && organization ? createHash("sha256").update(JSON.stringify(["claude", email.toLowerCase(), organization])).digest("hex") : undefined,
    subscription: status.authMethod === "claude.ai",
  }
}

/**
 * Parses the limits section of the adapter's local `/usage` reply, for example
 * `**5-hour limit** — **37%** · Resets Nov 27, 3:00 PM PST`. The format belongs to the pinned adapter release.
 */
export function claudeUsageLimits(markdown: string, now = Date.now()): UsageLimit[] {
  const limits = markdown.split("### This session")[0].split("### Limits")[1]
  if (limits === undefined) return []
  return [...limits.matchAll(/^\*\*(.+?)\*\* — \*\*(\d+(?:\.\d+)?)%\*\*(?: · Resets (.+))?$/gm)].map(([, label, used, reset], index) => {
    const unescaped = label.replace(/\\(.)/g, "$1").replace("Weekly · all models", "Weekly limit").replace(/^Weekly · (.+)$/, "Weekly $1 limit")
    return { id: `claude:${index}`, label: unescaped, remaining: Math.max(0, 100 - Math.min(100, Number(used))), resetsAt: reset ? resetTime(reset.trim(), now) : undefined }
  })
}

function resetTime(text: string, now: number) {
  const [date, time] = text.split(", ")
  const year = new Date(now).getFullYear()
  for (const candidate of [year, year + 1]) {
    const value = Date.parse(`${date} ${candidate} ${time ?? ""}`)
    if (Number.isFinite(value) && value >= now - 86_400_000) return value
  }
}
