import { execFile } from "node:child_process"
import { realpath, rm, stat } from "node:fs/promises"
import { join } from "node:path"
import { promisify } from "node:util"
import { repositoryAddress, repositoryName, validRepositoryAddress } from "../src/shared/projectClone.ts"

const exec = promisify(execFile)

/** Clones a repository into a new folder under `parent` on this computer. Credentials come from the user's own Git setup. */
export async function cloneRepository(address: unknown, parent: unknown) {
  if (typeof address !== "string" || !validRepositoryAddress(address)) throw new Error("Enter an HTTPS or SSH repository address without credentials, or owner/repo for GitHub.")
  if (typeof parent !== "string" || !parent.startsWith("/") || parent.includes("\0")) throw new Error("Choose a folder to clone into.")
  const name = repositoryName(address)
  if (!name) throw new Error("The repository address does not name a repository.")
  const directory = join(await realpath(parent), name)
  if (!(await stat(parent)).isDirectory()) throw new Error("Choose an existing folder to clone into.")
  if (await stat(directory).then(() => true, () => false)) throw new Error(`${directory} already exists. Choose another folder.`)
  try {
    await exec("git", ["clone", "--", repositoryAddress(address), directory], {
      timeout: 600_000, maxBuffer: 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "" } })
  } catch (error) {
    await rm(directory, { recursive: true, force: true })
    const detail = String((error as { stderr?: string }).stderr ?? "").trim().split("\n").filter(line => !line.startsWith("Cloning into")).pop()
    throw new Error(`Could not clone the repository.${detail ? ` ${detail}` : ""}`)
  }
  return { directory: await realpath(directory) }
}
