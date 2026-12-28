import { constants } from "node:fs"
import { copyFile, mkdir, realpath, stat } from "node:fs/promises"
import { join } from "node:path"
import type { SetupView } from "../src/shared/runtime.ts"
import type { HostTerminals } from "./hostTerminals.ts"
import type { ProjectEnvironment } from "./projectEnvironment.ts"
import { git } from "./gitWorktree.ts"

export function config(value: { setup?: string; copy?: string[] }) {
  const { setup = "", copy = [] } = value
  if (typeof setup !== "string" || !Array.isArray(copy) || copy.some(path =>
    typeof path !== "string" || path.split("/").some(part => !part || [".", "..", ".git"].includes(part.toLowerCase()))))
    throw new Error("Expected a setup command and relative file paths")
  return { setup, copy }
}

export async function defaults(directory: string) {
  if (!(await git(directory, ["ls-tree", "HEAD", "--", "helios.json"]))) return config({})
  return config(JSON.parse(await git(directory, ["show", "HEAD:helios.json"])))
}

async function copyIgnored(source: string, target: string, path: string) {
  const file = join(source, path)
  if (await realpath(file) !== file || !(await stat(file)).isFile()) throw new Error("Expected a regular file: " + path)
  for (const root of [source, target]) await git(root, ["check-ignore", "--", path])
  let folder = target
  for (const part of path.split("/").slice(0, -1)) {
    folder = join(folder, part)
    await mkdir(folder, { recursive: true })
    if (await realpath(folder) !== folder) throw new Error("Unsafe copy destination")
  }
  // A retry keeps a previous copy, including any edits made since the first attempt.
  const destination = join(target, path)
  try { await copyFile(file, destination, constants.COPYFILE_EXCL) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST" || await realpath(destination) !== destination || !(await stat(destination)).isFile()) throw error
  }
}

export async function launch(terminals: HostTerminals, job: SetupView, environment?: ProjectEnvironment) {
  const { setup, copy } = config(job)
  const directory = await realpath(job.directory)
  if (directory !== job.directory) throw new Error("Worktree moved")
  for (const path of copy) await copyIgnored(await realpath(job.checkout), directory, path)
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("HELIOS_")))
  return terminals.attach({ sessionId: job.attempt, owner: 1, directory, size: { cols: 100, rows: 24 } },
    { argv: ["/bin/sh", "-lc", setup || ":"], env: { ...env, ...await environment?.values(directory) } })
}
