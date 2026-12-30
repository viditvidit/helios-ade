import { execFile } from "node:child_process"
import { basename } from "node:path"
import { promisify } from "node:util"
import { projectVisible } from "../src/shared/hub.ts"
import type { PhoneChangeFile, PhoneChatChanges } from "../src/shared/phone.ts"
import type { Runtime } from "./runtime.ts"
import type { Store } from "./store.ts"

const execute = promisify(execFile)
const MAX_PATCH_CHARS = 64_000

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

export async function phoneChatChanges(store: Store, runtime: Runtime, chatId: string): Promise<PhoneChatChanges> {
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
    files: turnFiles.map(file => ({
      path: file.path,
      ...(file.additions !== undefined ? { additions: file.additions } : {}),
      ...(file.deletions !== undefined ? { deletions: file.deletions } : {}),
    })),
    source: "turn",
  }
}
