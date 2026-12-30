import { chatPermissions, toolActionKinds, type Change, type ChatPermission, type Mode, type TranscriptPart } from "./runner.ts"
import { validateChatAttachments, type ChatAttachment } from "./chatAttachments.ts"
import { validateReplyMedia, type ReplyMedia } from "./replyMedia.ts"

export type SavedTurn = { nativeTitle?: string; skillNames?: string[]; replacesTurnId?: string; continuationOf?: string; implementationPlanId?: string; fileChanges?: import("./runner.ts").TurnFileChange[]; modelId?: string; reasoningEffort?: string; steers?: import("./runtime.js").RunSteer[]; providerKind?: import("./runtime.js").ProviderKind; commands?: import("./runtime.js").AgentCommand[]; senderName?: string; runState?: import("./runtime.js").RunState; participantId?: string; participantName?: string; contextStatus?: "preparing" | "ready" | "delivered"; handoffFrom?: string; id: string; prompt: string; parts: TranscriptPart[]; images?: string[]; attachments?: ChatAttachment[]; media?: ReplyMedia[]; startedAt?: number; finishedAt?: number; error?: string; stopped?: true }
export type SavedThread = { summary?: import("./chatSummary.js").ChatSummary; titleRenamed?: true; agentMode?: string; permission?: ChatPermission; participantId?: string; parentThreadId?: string; importInfo?: import("./imports.js").ImportInfo; id: string; title: string; mode: Mode; modelId?: string; reasoningEffort?: string; fast?: boolean; turns: SavedTurn[]; files: Change[]; updatedAt?: number }
export type ProjectFolder = { hostId: string; directory: string }
export type CustomProjectScript = { id: string; name: string; command: string; folder: ProjectFolder }
export const validProjectScriptCommand = (command: string) => Boolean(command.trim()) && command.length <= 4096 && !/[\x00-\x1f\x7f]/.test(command)
export type ProjectFolderListing = { directory: string; folders: string[]; truncated: boolean }
export const sameProjectFolder = (a: ProjectFolder, b: ProjectFolder) => a.hostId === b.hostId && a.directory === b.directory
export const compareProjectFolders = (a: ProjectFolder, b: ProjectFolder) =>
  Number(b.hostId === "local") - Number(a.hostId === "local") || a.hostId.localeCompare(b.hostId) || a.directory.localeCompare(b.directory)
export const projectFolderSetKey = (folders: ProjectFolder[]) =>
  JSON.stringify([...new Set(folders.map(folder => JSON.stringify([folder.hostId, folder.directory])))].sort())
export const delegationModes = ["off", "suggest", "read-only", "auto"] as const
/** How agents in a project may hand work to another agent or computer. Unset fields fall back to the parent run. */
export type DelegationPolicy = {
  /** Off leaves delegation to explicit requests. Suggest asks first. Read-only and Auto let an agent delegate unasked. */
  mode: typeof delegationModes[number]
  computerId?: string
  modelId?: string
  reasoningEffort?: string
  /** Build tasks start in a Git worktree. Defaults to on. */
  worktree?: boolean
  /** What each computer is for, such as "runs tests and GPU jobs". Shown to agents so they pick a computer by purpose. */
  routes?: { computerId: string; note: string }[]
}
export type ProjectPreferences = {
  registration?: "added" | "suggested" | "removed"
  name?: string
  folders?: ProjectFolder[]
  defaultMode?: Mode
  /** New chats in this project start in their own Git worktree. */
  defaultWorktree?: boolean
  delegation?: DelegationPolicy
  agentDefaults?: Record<string, string>
  prWritingModelId?: string | null
  runScripts?: CustomProjectScript[]
}
export function projectVisible(project: ProjectPreferences) {
  return project.registration === undefined || project.registration === "added"
}
export type SavedProject = ProjectPreferences & { id: string; workspaceId: string; hostId: string; directory: string; sessions: SavedThread[] }
export type HubSnapshot = { hubId: string; revision: number; projects: SavedProject[] }
export type WorkspaceThread = Omit<SavedThread, "turns"> & { turns?: SavedTurn[] }
export type WorkspaceProject = Omit<SavedProject, "sessions"> & { sessions: WorkspaceThread[] }
export type HubCommand = { id: string; expectedRevision: number; projects: WorkspaceProject[] }

// Validate imported and network data before it becomes durable state.
export function validateProjects(value: unknown): asserts value is SavedProject[]
export function validateProjects(value: unknown, options: { allowMissingTurns: true }): asserts value is WorkspaceProject[]
export function validateProjects(value: unknown, options?: { allowMissingTurns?: boolean }): void {
  const ids = new Set<string>()
  // Delegated chats use their chat ID for the first run. Turn IDs are unique across turns.
  const turnIds = new Set<string>()
  function object(v: unknown): Record<string, unknown> {
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("Expected an object")
    return v as Record<string, unknown>
  }
  function string(v: unknown) { if (typeof v !== "string") throw new Error("Expected text") }
  function id(v: unknown, seen = ids) {
    if (typeof v !== "string" || !/^[a-zA-Z0-9_-]{1,120}$/.test(v) || seen.has(v)) throw new Error(seen === turnIds ? "Invalid or duplicate turn identity" : "Invalid or duplicate workspace or chat identity")
    seen.add(v)
  }
  function array(v: unknown): unknown[] { if (!Array.isArray(v)) throw new Error("Expected a list"); return v }
  function timestamp(v: unknown) { if (v !== undefined && (typeof v !== "number" || !Number.isFinite(v) || v < 0)) throw new Error("Invalid timestamp") }
  function folderKey(hostId: unknown, directory: unknown) {
    if (typeof hostId !== "string" || !/^[\w-]{1,120}$/.test(hostId) ||
        typeof directory !== "string" || !directory.startsWith("/") || directory.includes("\0")) throw new Error("Invalid project folder")
    return hostId + "\0" + directory
  }
  const projectIds = new Set<unknown>()
  const workspaceIds = new Set<unknown>()
  for (const input of array(value)) {
    const p = object(input); id(p.id); id(p.workspaceId)
    if (projectIds.has(p.id) || workspaceIds.has(p.workspaceId)) throw new Error("Duplicate project identity")
    projectIds.add(p.id)
    workspaceIds.add(p.workspaceId)
    const root = folderKey(p.hostId, p.directory)
    if (p.registration !== undefined && p.registration !== "added" && p.registration !== "suggested" && p.registration !== "removed") throw new Error("Invalid project registration")
    if (p.name !== undefined && (typeof p.name !== "string" || !p.name.trim() || p.name.length > 120)) throw new Error("Invalid project name")
    if (p.folders !== undefined) {
      const folders = array(p.folders)
      if (folders.length > 64) throw new Error("A project can have up to 64 additional folders")
      const seen = new Set([root])
      for (const item of folders) {
        const { hostId, directory } = object(item)
        const key = folderKey(hostId, directory)
        if (seen.has(key)) throw new Error("Duplicate project folder")
        seen.add(key)
      }
    }
    if (p.runScripts !== undefined) {
      const scripts = array(p.runScripts)
      if (scripts.length > 100) throw new Error("A project can have up to 100 custom scripts")
      const seen = new Set<string>()
      for (const item of scripts) {
        const script = object(item)
        id(script.id, seen)
        const folder = object(script.folder)
        folderKey(folder.hostId, folder.directory)
        if (typeof script.name !== "string" || !script.name.trim() || script.name.length > 120 ||
            typeof script.command !== "string" || !validProjectScriptCommand(script.command)) throw new Error("Invalid custom script")
      }
    }
    if (p.defaultMode !== undefined && p.defaultMode !== "plan" && p.defaultMode !== "build") throw new Error("Invalid project default mode")
    if (p.defaultWorktree !== undefined && typeof p.defaultWorktree !== "boolean") throw new Error("Invalid project worktree default")
    if (p.delegation !== undefined) {
      const policy = object(p.delegation)
      if (!delegationModes.some(mode => mode === policy.mode)) throw new Error("Invalid delegation mode")
      for (const key of ["computerId", "modelId", "reasoningEffort"]) {
        if (policy[key] !== undefined && (typeof policy[key] !== "string" || !String(policy[key]).trim() || String(policy[key]).length > 8192)) throw new Error("Invalid delegation setting")
      }
      if (policy.routes !== undefined && (!Array.isArray(policy.routes) || policy.routes.length > 32 || policy.routes.some(route => {
        const row = object(route)
        return typeof row.computerId !== "string" || !row.computerId || row.computerId.length > 8192 || typeof row.note !== "string" || !row.note.trim() || row.note.length > 500
      }))) throw new Error("Invalid delegation computer notes")
      if (policy.worktree !== undefined && typeof policy.worktree !== "boolean") throw new Error("Invalid delegation worktree setting")
    }
    if (p.prWritingModelId != null && (typeof p.prWritingModelId !== "string" ||
      !/^[\w:-]+\/.+$/.test(p.prWritingModelId) || p.prWritingModelId.length > 8192)) throw new Error("Invalid project PR writing model")
    if (p.agentDefaults !== undefined) for (const [computer, model] of Object.entries(object(p.agentDefaults))) {
      if (!/^[\w-]{1,120}$/.test(computer) || typeof model !== "string" || !/^[\w:-]+\/.+$/.test(model) || model.length > 8192) throw new Error("Invalid project agent default")
    }
    const sessions = array(p.sessions).map(object)
    for (const t of sessions) {
      id(t.id); string(t.title); timestamp(t.updatedAt)
      if (t.parentThreadId !== undefined && !sessions.some(parent => parent !== t && parent.id === t.parentThreadId && parent.parentThreadId === undefined)) throw new Error("Side chats need a primary chat in the same project")
      if (t.mode !== "plan" && t.mode !== "build") throw new Error("Invalid mode")
      if (t.modelId !== undefined) string(t.modelId)
      if (t.agentMode !== undefined) string(t.agentMode)
      if (t.permission !== undefined && !chatPermissions.some(permission => permission === t.permission)) throw new Error("Invalid chat permission")
      if (t.reasoningEffort !== undefined) string(t.reasoningEffort)
      if (t.fast !== undefined && typeof t.fast !== "boolean") throw new Error("Invalid Fast setting")
      if (t.participantId !== undefined) string(t.participantId)
      for (const input of t.turns === undefined && options?.allowMissingTurns ? [] : array(t.turns)) {
        const turn = object(input); id(turn.id, turnIds); string(turn.prompt); timestamp(turn.startedAt); timestamp(turn.finishedAt)
        if (turn.fileChanges !== undefined) for (const entry of array(turn.fileChanges)) {
          const file = object(entry)
          string(file.path)
          if (file.patch !== undefined) {
            const patch = object(file.patch)
            string(patch.runId)
            if (typeof patch.hash !== "string" || !/^[0-9a-f]{64}$/.test(patch.hash)) throw new Error("Invalid turn diff artifact")
          }
          for (const key of ["additions", "deletions"]) {
            if (file[key] !== undefined && (!Number.isSafeInteger(file[key]) || Number(file[key]) < 0)) throw new Error("Invalid turn change count")
          }
        }
        if (turn.skillNames !== undefined) array(turn.skillNames).forEach(string)
        if (turn.attachments !== undefined) validateChatAttachments(turn.attachments)
        if (turn.media !== undefined) validateReplyMedia(turn.media)
        for (const key of ["participantId", "participantName", "handoffFrom", "modelId", "reasoningEffort", "continuationOf"]) if (turn[key] !== undefined) string(turn[key])
        if (turn.contextStatus !== undefined && !["preparing", "ready", "delivered"].includes(String(turn.contextStatus))) throw new Error("Invalid context status")
        if (turn.error !== undefined) string(turn.error)
        if (turn.stopped !== undefined && turn.stopped !== true) throw new Error("Invalid stopped state")
        for (const input of array(turn.parts)) {
          const part = object(input)
          if (part.type === "text") {
            string(part.text)
            if (part.phase !== undefined && part.phase !== "commentary" && part.phase !== "reasoning") throw new Error("Invalid message phase")
          }
          else if (part.type === "tool") {
            string(part.name); string(part.status); string(part.output)
            if (part.activity !== undefined) string(part.activity)
            if (part.locations !== undefined) array(part.locations).forEach(string)
            if (part.toolCallId !== undefined) string(part.toolCallId)
            if (part.outputOmitted !== undefined) {
              const omitted = object(part.outputOmitted)
              string(omitted.turnId)
              if (!Number.isSafeInteger(omitted.position) || !Number.isSafeInteger(omitted.length)) throw new Error("Invalid omitted tool output")
            }
            if (part.action !== undefined) {
              const action = object(part.action)
              if (!toolActionKinds.some(kind => kind === action.kind)) throw new Error("Invalid tool action")
              array(action.targets).forEach(string)
            }
            if (part.editedPaths !== undefined) array(part.editedPaths).forEach(string)
          }
          else throw new Error("Unknown transcript part")
        }
      }
      for (const input of array(t.files)) {
        const file = object(input); string(file.file); string(file.patch)
        if (!["added", "modified", "deleted"].includes(String(file.status))) throw new Error("Invalid change status")
        for (const key of ["additions", "deletions"]) if (!Number.isSafeInteger(file[key]) || Number(file[key]) < 0) throw new Error("Invalid change count")
      }
    }
  }
}
