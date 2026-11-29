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
  // The CLI exits 1 when nobody is signed in but still prints the status JSON, so read it from the failure too.
  const stdout = await promisify(execFile)(binary, ["auth", "status", "--json"], { env, timeout: 8000, killSignal: "SIGKILL", maxBuffer: 256_000 })
    .then(result => result.stdout, (error: { stdout?: string }) => {
      if (typeof error.stdout === "string" && error.stdout.trim().startsWith("{")) return error.stdout
      throw error
    })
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
 * `**5-hour limit** — **10%** · Resets Nov 27 at 9:10 PM GMT+5:30`. The format belongs to the pinned adapter release.
 */
export function claudeUsageLimits(markdown: string, now = Date.now()): UsageLimit[] {
  const limits = markdown.split("### This session")[0].split("### Limits")[1]
  if (limits === undefined) return []
  return [...limits.matchAll(/^\*\*(.+?)\*\* — \*\*(\d+(?:\.\d+)?)%\*\*(?: · Resets (.+))?$/gm)].map(([, label, used, reset], index) => {
    const unescaped = label.replace(/\\(.)/g, "$1").replace("Weekly · all models", "Weekly limit").replace(/^Weekly · (.+)$/, "Weekly $1 limit")
    return { id: `claude:${index}`, label: unescaped, remaining: Math.max(0, 100 - Math.min(100, Number(used))), resetsAt: reset ? resetTime(reset.trim(), now) : undefined }
  })
}

const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]

/**
 * Reads the adapter's reset text, for example `Nov 27 at 9:10 PM GMT+5:30`, `Nov 27, 3:00 PM PST` or just `9:10 PM IST`.
 * The adapter prints the clock in the zone of the machine that ran it, so an unrecognized zone name reads as local time.
 */
function resetTime(text: string, now: number) {
  const match = /^(?:([A-Za-z]{3})[A-Za-z]*\.? (\d{1,2})(?:,| at)?\s+)?(\d{1,2})(?::(\d{2}))?\s*([AP]M)\s*(.*)$/i.exec(text.trim())
  if (!match) return
  const [, monthName, dayText, hourText, minuteText, meridiem, zone] = match
  const hour = Number(hourText) % 12 + (meridiem.toUpperCase() === "PM" ? 12 : 0), minute = Number(minuteText ?? 0)
  const offset = /^(?:GMT|UTC)(?:([+-])(\d{1,2})(?::?(\d{2}))?)?$/i.exec(zone.trim())
  const minutes = offset ? (offset[1] === "-" ? -1 : 1) * (Number(offset[2] ?? 0) * 60 + Number(offset[3] ?? 0)) : undefined
  const at = (year: number, month: number, day: number) => {
    if (minutes !== undefined) return Date.UTC(year, month, day, hour, minute) - minutes * 60_000
    const named = zone.trim() && Date.parse(`${months[month]} ${day} ${year} ${hour}:${minute} ${zone.trim()}`)
    return Number.isFinite(named) && named ? named : new Date(year, month, day, hour, minute).getTime()
  }
  if (monthName) {
    const month = months.indexOf(monthName.toLowerCase())
    if (month < 0) return
    const year = new Date(now).getFullYear()
    return [year, year + 1].map(candidate => at(candidate, month, Number(dayText))).find(value => value >= now - 86_400_000)
  }
  // Without a date the reset is the next time the clock shows this hour.
  const today = new Date(minutes === undefined ? now : now + minutes * 60_000)
  const [year, month, day] = minutes === undefined ? [today.getFullYear(), today.getMonth(), today.getDate()] : [today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()]
  return [0, 1].map(offsetDays => at(year, month, day + offsetDays)).find(value => value >= now - 60_000)
}
