import { lstatSync, realpathSync, statSync } from "node:fs"
import { dirname, join, normalize } from "node:path"
import { containsDirectory, projectRelativePath } from "../src/shared/projectReference.ts"
import { record, records, type AcpMessage } from "./acp.ts"
import type { StoredRun } from "./orchestrationStore.ts"

export function projectWritesAllowed(run: StoredRun) {
  if (run.request.mode === "plan" || run.request.operation) return false
  if (run.turn.providerKind === "codex" || !run.turn.providerKind) return true
  if (!run.turn.implementationPlanId && /^\s*\/(?:ask|plan)(?:\s|$)/i.test((run.resumeInput ?? run.request).prompt)) return false
  return ["agent", "build", "default", "supervised", "auto", "full", "turbo", "acceptedits"].includes((run.agentMode ?? "").toLowerCase())
}

// Compare the spelling the adapter will use and the physical destination on the owning computer.
function workspaceFile(path: unknown, roots: string[], create: boolean, moveSource = false) {
  if (typeof path !== "string" || !path.startsWith("/") || path.length > 4096 || /[\x00-\x1f]/.test(path) ||
      normalize(path) !== path || path.endsWith("/")) return false
  const ordinary = (file: string) => roots.some(root => root !== file && containsDirectory(root, file)) &&
    !file.split("/").some(part => /^(?:\.git|\.ssh|\.cursor|\.claude|\.codex|\.agents|\.gemini|\.antigravity|\.env(?:\..*)?|\.mcp\.json)$/i.test(part))
  if (!ordinary(path)) return false
  try {
    let existing = path
    // lstat distinguishes a new file from a dangling symlink.
    while (!lstatSync(existing, { throwIfNoEntry: false })) {
      if (!create) return false
      existing = dirname(existing)
    }
    if (moveSource && !lstatSync(existing).isFile()) return false
    const physical = realpathSync.native(existing)
    const entry = statSync(physical)
    if (existing === path) return entry.isFile() && entry.nlink === 1 && ordinary(physical)
    return entry.isDirectory() && roots.some(root => containsDirectory(root, physical)) && ordinary(join(physical, path.slice(existing.length)))
  } catch { return false }
}

type Fields = Record<string, unknown>
const only = (fields: Fields, keys: readonly string[]) => Object.keys(fields).every(key => keys.includes(key))
const commonFields = ["toolCallId", "kind", "status", "title", "content", "locations"]
const bridgeTools = ["helios_project_exec", "helios_project_read", "helios_context_read", "helios_ui_guide", "helios_apps_search", "helios_apps_execute", "helios_skill_read", "helios_mcp_search", "helios_mcp_call"]

function bridgeRequest(run: StoredRun, tool: Fields, cursor: boolean) {
  // Relayed shared MCP tools enforce trusted read-only vs hub approval cards inside the relay.
  if (cursor ? typeof tool.title === "string" && tool.title.startsWith("helios_mcp-")
    : typeof tool.name === "string" && tool.name.startsWith("mcp_helios_mcp_")) return true
  const name = bridgeTools.find(name => cursor ? tool.title === `helios_context-${name}: ${name}` :
    tool.name === `mcp_helios_context_${name}`)
  if (!name) return false
  // Commands and app writes have a separate hub approval, app search and skill reads use saved text, context reads require a transcript grant, and the UI guide is static text.
  if (name !== "helios_project_read") return true
  let args = record(tool.rawInput)
  if (cursor) {
    const content = record(records(tool.content)[0]?.content)
    const match = typeof content.text === "string" && /^```json\n([\s\S]*)\n```$/.exec(content.text)
    if (!match) return false
    try { args = record(JSON.parse(match[1])) } catch { return false }
  }
  const roots = run.workspaceRoots ?? []
  if (args.hostId !== (run.projectHostId ?? "local") || typeof args.directory !== "string" || !roots.includes(args.directory)) return false
  const path = args.path ?? ""
  if (!projectRelativePath(path)) return false
  if (args.operation === "file" || args.operation === "diff") return Boolean(path) && workspaceFile(join(args.directory, path), roots, false)
  return !path && ["list", "changes", "search"].includes(String(args.operation))
}

function routineCall(run: StoredRun, tool: Fields) {
  const cursor = run.turn.providerKind === "cursor"
  if (!only(tool, cursor ? commonFields : [...commonFields, "name", "args", "rawInput", "sessionUpdate"])) return false
  if (tool.status !== "pending" && tool.status !== undefined) return false
  if (typeof tool.toolCallId !== "string" || tool.toolCallId.startsWith("interaction_")) return false
  if (tool.kind === "other") return bridgeRequest(run, tool, cursor)
  const roots = run.workspaceRoots ?? []
  const edit = tool.kind === "edit"
  const paths: unknown[] = []
  if (cursor) {
    if (tool.kind === "read") {
      // Cursor currently supplies a reason as content when the native read needs extra review.
      if (tool.content !== undefined || typeof tool.title !== "string") return false
      paths.push(/^Read `([^`\n]+)`$/.exec(tool.title)?.[1])
    } else if (!edit || !Array.isArray(tool.content) || !tool.content.length) return false
  } else {
    const args = record(tool.args), input = record(tool.rawInput)
    const action = tool.name
    if (tool.kind === "move" && action === "move_file") {
      // Locations and diffs alone do not distinguish a move's source from its destination.
      const keys = ["SourcePath", "DestinationPath", "toolSummary"]
      if (tool.content !== undefined || tool.locations !== undefined || !only(args, keys) || !only(input, keys) ||
          args.SourcePath !== input.SourcePath || args.DestinationPath !== input.DestinationPath) return false
      return workspaceFile(input.SourcePath, roots, false, true) && workspaceFile(input.DestinationPath, roots, true)
    }
    const keys = tool.kind === "read" && action === "read_file" ? ["Path", "StartLine", "EndLine"] :
      edit && action === "write_file" ? ["Path", "Content", "Overwrite"] :
      edit && action === "edit_file" ? ["Path", "Replacement", "Target"] : undefined
    if (!keys || !only(input, [...keys, "toolSummary"]) || !only(args, [...keys, "toolSummary"])) return false
    paths.push(input.Path, args.Path)
  }
  if (tool.locations !== undefined) {
    if (!Array.isArray(tool.locations)) return false
    for (const location of records(tool.locations)) {
      if (!only(location, ["path", "line"])) return false
      paths.push(location.path)
    }
  }
  if (tool.content !== undefined) {
    if (!edit || !Array.isArray(tool.content)) return false
    for (const diff of records(tool.content)) {
      if (diff.type !== "diff" || typeof diff.newText !== "string" || !only(diff, ["type", "path", "oldText", "newText"])) return false
      paths.push(diff.path)
    }
  }
  return paths.length > 0 && [...new Set(paths)].every(path => workspaceFile(path, roots, edit))
}

export function workspaceApproval(run: StoredRun, message: AcpMessage) {
  if (message.method !== "session/request_permission" || run.request.permission !== "workspace-auto" ||
      run.stopRequested || !projectWritesAllowed(run)) return
  // Claude applies Auto/Accept edits itself. A remaining request may come from a hook or an explicit Ask rule.
  if (run.turn.providerKind !== "cursor" && run.turn.providerKind !== "antigravity") return
  const params = record(message.params)
  if (!run.nativeThreadId || params.sessionId !== run.nativeThreadId || !only(params, ["sessionId", "toolCall", "options"])) return
  const options = records(params.options)
  if (options.some(option => !only(option, ["kind", "optionId", "name"]))) return
  const once = options.find(option => option.kind === "allow_once")
  if (!once || typeof once.optionId !== "string" || !once.optionId || !once.name ||
      options.filter(option => option.optionId === once.optionId).length !== 1) return
  if (routineCall(run, record(params.toolCall))) return once.optionId
}
