import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
const execute = promisify(execFile)
export async function git(directory: string, args: string[], env: NodeJS.ProcessEnv = {}) {
  return (await execute("git", ["-c", "core.hooksPath=/dev/null", ...args], { cwd: directory, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", ...env }, timeout: 30_000, maxBuffer: 32 * 1024 * 1024 })).stdout
}
export async function clean(directory: string) {
  if ((await git(directory, ["status", "--porcelain"])).trim()) throw new Error("Commit or stash changes in the project before assigning or integrating work")
}
export async function prepareWorkspace(directory: string, root: string, id: string, branch = false) {
  await clean(directory)
  const base = (await git(directory, ["rev-parse", "HEAD"])).trim()
  await mkdir(root, { recursive: true })
  const workspace = join(root, id)
  await git(directory, ["worktree", "add", ...(branch ? ["-b", `helios/${id}`] : ["--detach"]), workspace, base])
  return { workspace: branch ? await realpath(workspace) : workspace, base }
}
export async function captureWorkspace(workspace: string, base: string) {
  const temporary = await mkdtemp(join(tmpdir(), "helios-result-"))
  try {
    // ponytail: a temporary Git index includes binary/untracked changes without changing the worker's staging area.
    const env = { GIT_INDEX_FILE: join(temporary, "index") }
    await git(workspace, ["read-tree", "HEAD"], env)
    await git(workspace, ["add", "-A", "--", "."], env)
    const tree = (await git(workspace, ["write-tree"], env)).trim()
    const patch = await git(workspace, ["diff", "--binary", "--full-index", "--no-ext-diff", "--no-textconv", base, tree])
    const summary = await git(workspace, ["diff", "--stat", base, tree])
    return { tree, patch, summary }
  } finally { await rm(temporary, { recursive: true, force: true }) }
}
export async function integrateWorkspace(directory: string, patch: string) {
  if (!patch) return
  const temporary = await mkdtemp(join(tmpdir(), "helios-integrate-"))
  try {
    const file = join(temporary, "changes.patch")
    await writeFile(file, patch, { mode: 0o600 })
    await git(directory, ["apply", "--check", "--index", file])
    await git(directory, ["apply", "--index", file])
  } finally { await rm(temporary, { recursive: true, force: true }) }
}
