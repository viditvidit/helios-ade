import { execFile } from "node:child_process"
import { basename } from "node:path"
import { promisify } from "node:util"
import { projectVisible } from "../src/shared/hub.ts"
import type { PhoneChangeFile, PhoneChatChanges } from "../src/shared/phone.ts"
import { turnFileChanges, type FileChanges } from "../src/shared/turnFileChanges.ts"
import { turnForFileSummary } from "./orchestrationStore.ts"
import { runWorkspace, type MentionDeps } from "./phoneMentions.ts"
import type { Runtime } from "./runtime.ts"
import type { Store } from "./store.ts"

const execute = promisify(execFile)
const MAX_PATCH_CHARS = 64_000
/** Each new file takes its own read, so a large generated folder lists its remaining files without a diff. */
const MAX_NEW_FILES = 40

/** `git diff HEAD` leaves out untracked files. The phone's own file read keeps private paths and binary files out. */
async function newFile(deps: MentionDeps, directory: string, path: string): Promise<Partial<PhoneChangeFile>> {
  const read = await runWorkspace<{ text: string | null; truncated: boolean }>(deps, { hostId: "local", directory }, { command: "project_file", path, phone: true }).catch(() => undefined)
  if (!read?.text) return {}
  const lines = read.text.replace(/\n$/, "").split("\n")
  const patch = `@@ -0,0 +1,${lines.length} @@\n+${lines.join("\n+")}`
  const truncated = read.truncated || patch.length > MAX_PATCH_CHARS
  // A partial read cannot say how many lines the file has.
  return { patch: patch.slice(0, MAX_PATCH_CHARS), ...(read.truncated ? {} : { additions: lines.length, deletions: 0 }), ...(truncated ? { truncated } : {}) }
}

function recordedFile(store: Store, file: FileChanges): PhoneChangeFile {
  const { path, additions, deletions } = file
  let patch = file.patches?.join("\n")
  if (file.patch) {
    try { patch = store.artifact(file.patch.hash).toString("utf8") } catch { /* Only the counts remain. */ }
  }
  return { path, additions, deletions, patch: patch?.slice(0, MAX_PATCH_CHARS), ...(patch && patch.length > MAX_PATCH_CHARS ? { truncated: true } : {}) }
}

/** Reply cards always refer to the saved turn, even after a commit or a chat move. */
export function phoneReplyChanges({ store, runtime }: MentionDeps, chatId: string, turnId: string, path: string | null): PhoneChatChanges {
  const run = runtime.recordedRun(turnId)
  if (run && (run.threadId !== chatId || run.turn.id !== turnId)) throw new Error("Reply not found.")
  const turn = run ? turnForFileSummary(run.turn) : store.orchestration.savedFileSummary(chatId, turnId)
  if (!turn) throw new Error("Reply not found.")
  const directory = run?.executionDirectory ?? run?.request.directory
  const files = turnFileChanges(turn, directory).filter(file => path === null || file.path === path)
  if (!files.length) throw new Error("The requested changes are unavailable for this reply.")
  return {
    source: "turn", computerId: run?.hostId, folder: directory && basename(directory), branch: run?.branch,
    files: files.map(file => recordedFile(store, file)),
  }
}

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execute("git", args, { cwd, timeout: 5_000, maxBuffer: 2 * 1024 * 1024 })
  return stdout
}

function statusKind(code: string): PhoneChangeFile["status"] {
  if (code.includes("?")) return "untracked"
  if (code.includes("A")) return "added"
  if (code.includes("D")) return "deleted"
  if (code.includes("R")) return "renamed"
  return "modified"
}

function splitDiffByFile(raw: string): Map<string, { patch: string; additions: number; deletions: number; truncated: boolean }> {
  const result = new Map<string, { patch: string; additions: number; deletions: number; truncated: boolean }>()
  if (!raw.trim()) return result
  const sections = raw.split(/^diff --git /m).slice(1)
  for (const section of sections) {
    const full = `diff --git ${section}`
    const header = section.slice(0, section.indexOf("\n"))
    const match = /^a\/(.+?) b\/(.+)$/.exec(header)
    const path = match?.[2] ?? match?.[1]
    if (!path) continue
    let additions = 0
    let deletions = 0
    for (const line of full.split("\n")) {
      if (line.startsWith("+") && !line.startsWith("+++")) additions++
      else if (line.startsWith("-") && !line.startsWith("---")) deletions++
    }
    const truncated = full.length > MAX_PATCH_CHARS
    result.set(path, {
      patch: truncated ? full.slice(0, MAX_PATCH_CHARS) : full,
      additions,
      deletions,
      truncated,
    })
  }
  return result
}

export function phoneCheckout(store: Store, runtime: Runtime, chatId: string) {
  const projects = store.snapshot(false).projects.filter(projectVisible)
  let foundProject: (typeof projects)[number] | undefined
  let foundChat: (typeof projects)[number]["sessions"][number] | undefined
  for (const project of projects) {
    const match = project.sessions.find(chat => chat.id === chatId)
    if (match) {
      foundProject = project
      foundChat = match
      break
    }
  }
  if (!foundProject || !foundChat) throw new Error("Chat not found")

  const tree = runtime.chatWorktree(chatId) ?? runtime.delegatedWorkspace(chatId)
  const last = foundChat.summary?.lastTurn
  const run = last ? runtime.recordedRun(last.id) : undefined
  const computerId = tree?.computerId ?? (run ? run.hostId ?? "local" : foundChat.importInfo?.sourceHost ?? foundProject.hostId)
  const directory = tree?.directory ?? run?.executionDirectory ?? run?.request.directory ?? foundChat.importInfo?.sourceDirectory ?? foundProject.directory
  return { computerId, directory, tree, run, projectId: foundProject.id }
}

export async function phoneChatChanges(deps: MentionDeps, chatId: string): Promise<PhoneChatChanges> {
  const { store, runtime } = deps
  const { computerId, directory, tree, run } = phoneCheckout(store, runtime, chatId)
  const folder = basename(directory)
  let branch = (tree && "branch" in tree ? tree.branch : undefined) ?? run?.branch
  const inWorktree = Boolean(tree)

  if (computerId === "local" && directory) {
    try {
      const [statusOut, diffOut, branchOut] = await Promise.all([
        git(directory, ["status", "--porcelain=v1", "-uall"]),
        git(directory, ["diff", "HEAD", "--unified=3"]).catch(() => git(directory, ["diff", "--unified=3"])),
        branch ? Promise.resolve(branch) : git(directory, ["rev-parse", "--abbrev-ref", "HEAD"]).then(s => s.trim()).catch(() => undefined),
      ])
      if (branchOut) branch = branchOut
      const patches = splitDiffByFile(diffOut)
      const files: PhoneChangeFile[] = []
      const seen = new Set<string>()
      for (const line of statusOut.split("\n")) {
        if (line.length < 4) continue
        const code = line.slice(0, 2)
        const rawPath = line.slice(3).trim()
        const path = rawPath.includes(" -> ") ? rawPath.split(" -> ").at(-1)!.trim() : rawPath
        if (!path || seen.has(path)) continue
        seen.add(path)
        const info = patches.get(path)
        files.push({
          path,
          status: statusKind(code),
          ...(info ? { additions: info.additions, deletions: info.deletions, patch: info.patch, ...(info.truncated ? { truncated: true } : {}) } : {}),
        })
      }
      for (const [path, info] of patches) {
        if (seen.has(path)) continue
        files.push({
          path,
          status: "modified",
          additions: info.additions,
          deletions: info.deletions,
          patch: info.patch,
          ...(info.truncated ? { truncated: true } : {}),
        })
      }
      const added = files.filter(file => file.status === "untracked").slice(0, MAX_NEW_FILES)
      for (let start = 0; start < added.length; start += 8) {
        await Promise.all(added.slice(start, start + 8).map(async file => { Object.assign(file, await newFile(deps, directory, file.path)) }))
      }
      if (files.length > 0) {
        return { computerId, folder, ...(branch ? { branch } : {}), ...(inWorktree ? { inWorktree: true } : {}), files, source: "git" }
      }
    } catch {
      // Fall through to turn file changes when git is unavailable.
    }
  }

  const turnFiles = run?.turn.fileChanges
    ?? store.threadTurns(chatId, null, 10, false, false).turns.slice().reverse().find(turn => turn.fileChanges?.length)?.fileChanges
    ?? []

  return {
    computerId,
    folder,
    ...(branch ? { branch } : {}),
    ...(inWorktree ? { inWorktree: true } : {}),
    files: turnFiles.map(file => recordedFile(store, file)),
    source: "turn",
  }
}
