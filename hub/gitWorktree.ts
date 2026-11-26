import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { mkdir, realpath } from "node:fs/promises"
import { join } from "node:path"
const execute = promisify(execFile)
export async function git(directory: string, args: string[], env: NodeJS.ProcessEnv = {}) {
  const gitEnv: NodeJS.ProcessEnv = { ...process.env, GIT_OPTIONAL_LOCKS: "0", ...env }
  delete gitEnv.HELIOS_HUB_TOKEN
  return (await execute("git", ["-c", "core.hooksPath=/dev/null", ...args], { cwd: directory, env: gitEnv, timeout: 30_000, maxBuffer: 32 * 1024 * 1024 })).stdout
}
export class WorktreePreparationRejected extends Error {}

export async function prepareWorkspace(directory: string, root: string, id: string, branch = false, beforeCreate?: () => void, revision?: string) {
  let base: string
  try {
    if (!revision && (await git(directory, ["status", "--porcelain"])).trim()) throw new Error("Commit or stash changes in the project before preparing a delegated worktree")
    base = revision ?? (await git(directory, ["rev-parse", "HEAD"])).trim()
  } catch (error) {
    throw new WorktreePreparationRejected(error instanceof Error ? error.message : String(error))
  }
  beforeCreate?.()
  await mkdir(root, { recursive: true })
  const workspace = join(root, id)
  await git(directory, ["worktree", "add", ...(branch ? ["-b", `helios/${id}`] : ["--detach"]), workspace, base])
  return { workspace: branch ? await realpath(workspace) : workspace, base }
}
