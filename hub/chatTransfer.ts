// Carries a checkout's unpushed commits and uncommitted edits to another clone of the same repository as one Git bundle.
// Each function works on a single computer: the hub and the device service call the same code.
import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { createReadStream } from "node:fs"
import { lstat, mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { moveLimit } from "../src/shared/chatMove.ts"
import { WorktreePreparationRejected } from "./gitWorktree.ts"

export type Bundle = { base: string; snapshot: string; size: number; sha256: string }
export type BundleReceipt = Pick<Bundle, "size" | "sha256"> & { stamp: string }
export type Unpacked = { workspace: string; base: string; snapshot: string }
type Changes = { present: string[]; deleted: string[] }

const minutes = 60_000
const knownLimit = 5000
const fileLimit = 5000
const commitId = /^[a-f0-9]{40,64}$/
const dependencies = /^(node_modules|bower_components|\.pnpm-store|\.venv|venv|__pycache__)$/

/** Git with hooks, monitors and index extensions off, so it leaves nothing behind in the repository it reads. */
function git(directory: string, args: string[], { input, env, timeout = 2 * minutes }: { input?: string; env?: NodeJS.ProcessEnv; timeout?: number } = {}) {
  const settings = ["core.hooksPath=/dev/null", "core.fsmonitor=false", "core.splitIndex=false", "core.untrackedCache=false", "core.safecrlf=false", "gc.auto=0"]
  return new Promise<string>((done, failed) => {
    const child = execFile("git", [...settings.flatMap(value => ["-c", value]), ...args], {
      cwd: directory, timeout, maxBuffer: 256 * 1024 * 1024,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", LC_ALL: "C", ...env },
    }, (error, stdout, stderr) => error ? failed(new Error(stderr.trim().slice(-600) || error.message, { cause: error })) : done(stdout))
    child.stdin!.on("error", () => { /* Git can finish before it reads every path. */ })
    child.stdin!.end(input)
  })
}
const list = (output: string) => output.split("\0").filter(Boolean)
const lines = (output: string) => output.split("\n").filter(Boolean)
const paths = (values: string[]) => values.map(path => path + "\0").join("")
const message = (error: unknown) => error instanceof Error ? error.message : String(error)

/** `.env` files and common credential files never travel. Shared templates such as `.env.example` do. */
export function staysBehind(path: string) {
  const parts = path.split("/"), name = parts.at(-1)!.toLowerCase()
  if (/^\.env($|\.)/.test(name) && !/\.(example|sample|template|dist)$/.test(name)) return "Environment file"
  if (/^(\.netrc|\.npmrc|\.pypirc|\.git-credentials|credentials(\.json)?|id_(rsa|dsa|ecdsa|ed25519))$/.test(name) || /\.(pem|key|p12|pfx|jks|keystore)$/.test(name) ||
    parts.some(part => part === ".ssh" || part === ".aws")) return "Credential file"
}

async function checkoutRoot(directory: string) {
  const top = await git(directory, ["rev-parse", "--show-toplevel"]).catch(() => { throw new Error("This folder is not a Git repository. Moving a chat needs Git.") })
  return realpath(top.replace(/\n$/, ""))
}

async function currentCommit(root: string) {
  return (await git(root, ["rev-parse", "--verify", "HEAD^{commit}"]).catch(() => { throw new Error("This repository has no commits yet. Make a first commit before moving a chat.") })).trim()
}

/** Recent commits this clone holds. The other computer uses them to work out what is missing here. */
export async function knownCommits(directory: string) {
  const root = await checkoutRoot(directory)
  await currentCommit(root)
  const [tips, recent] = await Promise.all([
    git(root, ["for-each-ref", "--format=%(objectname)", "--sort=-creatordate", `--count=${knownLimit}`]),
    git(root, ["rev-list", "--all", "HEAD", `--max-count=${knownLimit}`]),
  ])
  return [...new Set([...lines(tips), ...lines(recent)])]
}

async function file(root: string, path: string) {
  const info = await lstat(join(root, path), { bigint: true })
  return { path, size: Number(info.size), stamp: [info.size, info.mtimeNs, info.ctimeNs, info.mode, info.ino].join(":") }
}

/** Commits reachable from `base` that the destination lacks, and the shared commits they build on. */
async function missingCommits(root: string, base: string, known: string[]) {
  if (!Array.isArray(known) || known.length > knownLimit * 2 || known.some(hash => !commitId.test(hash))) throw new Error("Invalid destination history")
  if (known.includes(base)) return { commits: [], shared: [base] }
  // Never ask a partial clone's remote for commits that only the destination has.
  const checked = await git(root, ["cat-file", "--batch-check=%(objecttype) %(objectname)"], { input: known.join("\n") + "\n", env: { GIT_NO_LAZY_FETCH: "1" } })
  const held = lines(checked).flatMap(line => line.startsWith("commit ") ? [line.slice(7)] : [])
  const output = lines(await git(root, ["rev-list", "--boundary", "--stdin"], { input: [base, ...held.map(hash => "^" + hash)].join("\n") + "\n" }))
  return { commits: output.filter(hash => !hash.startsWith("-")), shared: output.flatMap(hash => hash.startsWith("-") ? [hash.slice(1)] : []) }
}

async function changesAgainst(root: string, base: string) {
  const [diff, others] = await Promise.all([
    git(root, ["diff", "--no-renames", "--no-ext-diff", "--no-textconv", "--ignore-submodules=none", "--name-status", "-z", base, "--"]),
    git(root, ["ls-files", "--others", "--exclude-standard", "-z"]),
  ])
  const fields = diff.split("\0")
  const changes: { path: string; status: string }[] = []
  for (let i = 0; i + 1 < fields.length; i += 2) changes.push({ status: fields[i], path: fields[i + 1] })
  return { changes, untracked: list(others) }
}

export async function sharesHistory(directory: string, known: string[]) {
  const root = await checkoutRoot(directory)
  return (await missingCommits(root, await currentCommit(root), known)).shared.length > 0
}

function branchName(root: string) {
  return git(root, ["symbolic-ref", "--quiet", "--short", "HEAD"]).then(name => name.trim(), () => "")
}

async function workingFiles(root: string, base: string) {
  const { changes, untracked } = await changesAgainst(root, base)
  if (changes.length + untracked.length > fileLimit) throw new Error(`This checkout has more than ${fileLimit.toLocaleString("en-US")} changed or untracked files. Commit or ignore some first.`)
  const ignored = new Set(changes.some(change => change.status === "A")
    ? list(await git(root, ["ls-files", "--cached", "--ignored", "--exclude-standard", "-z"])) : [])
  const deleted = changes.filter(change => change.status === "D").map(change => change.path)
  const present = changes.filter(({ path, status }) => status !== "D" && !staysBehind(path) && !(status === "A" && ignored.has(path))).map(change => change.path)
  present.push(...untracked.filter(path => !path.endsWith("/") && !path.split("/").some(part => dependencies.test(part)) && !staysBehind(path)))
  if ([...deleted, ...present].some(path => path.includes("\uFFFD"))) throw new Error("A changed file’s name is not valid UTF-8. Rename or commit it first.")
  const files = []
  for (let i = 0; i < present.length; i += 64) files.push(...await Promise.all(present.slice(i, i + 64).map(path => file(root, path))))
  return { files, deleted }
}

export async function inspectSource(directory: string, known: string[]) {
  const root = await checkoutRoot(directory)
  const [base, branch] = await Promise.all([currentCommit(root), branchName(root)])
  const { commits, shared } = await missingCommits(root, base, known)
  if (!shared.length) throw new Error("The destination does not share Git history with this checkout. Add a matching folder in Project settings → Computers.")
  const [working, index, head, markers] = await Promise.all([
    workingFiles(root, base), git(root, ["ls-files", "-s", "-z"]), git(root, ["ls-tree", "-r", "-z", "--full-tree", base]),
    git(root, ["rev-parse", ...["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply"].flatMap(name => ["--git-path", name])]),
  ])
  const entries = list(index)
  if (entries.some(entry => /^\d+ [a-f0-9]+ [1-3]\t/.test(entry))) throw new Error("Resolve the merge conflicts in this checkout first.")
  else if ((await Promise.all(lines(markers).map(path => lstat(resolve(root, path)).then(() => true, () => false)))).some(Boolean)) {
    throw new Error("Finish the merge, rebase, cherry-pick or revert in this checkout first.")
  }
  if ([...entries, ...list(head)].some(entry => entry.startsWith("160000 "))) throw new Error("This repository has submodules, which a move cannot carry.")

  let bytes = working.files.reduce((total, file) => total + file.size, 0)
  const tracked = entries.map(entry => entry.slice(entry.indexOf("\t") + 1))
  const attributes = (await git(root, ["check-attr", "-z", "--stdin", "filter"], { input: paths([...new Set([...tracked, ...working.files.map(file => file.path)])]) })).split("\0")
  if (attributes.some((value, i) => i % 3 === 2 && value === "lfs")) throw new Error("This repository uses Git LFS, which a move cannot carry.")

  if (commits.length) {
    const range = [base, ...shared.map(hash => "^" + hash)].join("\n") + "\n"
    const objects = lines(await git(root, ["rev-list", "--objects", "--stdin"], { input: range, timeout: 5 * minutes }))
    const sizes = lines(await git(root, ["cat-file", "--batch-check=%(objectsize)"], { input: objects.map(line => line.split(" ", 1)[0]).join("\n") + "\n", timeout: 5 * minutes }))
    if (sizes.length !== objects.length || sizes.some(size => !/^\d+$/.test(size))) throw new Error("Git could not determine the size of all unpushed objects.")
    bytes += sizes.reduce((total, size) => total + Number(size), 0)
    // A commit cannot travel without its files, so a protected one stops the move instead of being dropped quietly.
    const secret = objects.map(line => line.slice(line.indexOf(" ") + 1)).find(path => path && staysBehind(path))
    if (secret) throw new Error(`An unpushed commit contains ${secret}, which must stay on this computer. Remove it from the commit, or push the branch and fetch it on the destination.`)
    const shallow = await readFile(resolve(root, (await git(root, ["rev-parse", "--git-path", "shallow"])).trim()), "utf8").catch(() => "")
    if (lines(shallow).some(hash => commits.includes(hash))) throw new Error("This is a shallow clone. Run git fetch --unshallow first.")
  }
  if (bytes > moveLimit) throw new Error(overLimit)
  return { root, branch, base, working, shared }
}
const overLimit = `The commits and changed files are over the ${moveLimit / 1024 / 1024} MB limit for a move.`

/** Writes `base` plus these working files as a tree through a temporary index. The checkout's own index is not touched. */
async function treeWith(root: string, base: string, { present, deleted }: Changes) {
  if (!present.length && !deleted.length) return (await git(root, ["rev-parse", base + "^{tree}"])).trim()
  const temporary = await mkdtemp(join(tmpdir(), "helios-move-"))
  try {
    const env = { GIT_INDEX_FILE: join(temporary, "index") }
    await git(root, ["read-tree", base], { env })
    if (deleted.length) await git(root, ["update-index", "--force-remove", "-z", "--stdin"], { env, input: paths(deleted) })
    if (present.length) await git(root, ["update-index", "--add", "--replace", "-z", "--stdin"], { env, input: paths(present), timeout: 5 * minutes })
    return (await git(root, ["write-tree"], { env })).trim()
  } finally { await rm(temporary, { recursive: true, force: true }) }
}

export async function bundleStamp(path: string) {
  const info = await lstat(path, { bigint: true })
  return [info.dev, info.ino, info.size, info.ctimeNs, info.mtimeNs].join(":")
}

async function fingerprint(path: string) {
  const digest = createHash("sha256")
  let size = 0
  for await (const chunk of createReadStream(path)) { digest.update(chunk); size += chunk.length }
  return { size, sha256: digest.digest("hex") }
}

/** The inspection and capture run under one checkout lock on the owning computer. */
export async function captureSource(id: string, source: Awaited<ReturnType<typeof inspectSource>>, bundle: string): Promise<Bundle> {
  const { root, base, branch, working, shared } = source
  const tree = await treeWith(root, base, { present: working.files.map(file => file.path), deleted: working.deleted })
  // Recheck the paths and file stamps without scanning the full index and history again.
  const [head, name, after] = await Promise.all([currentCommit(root), branchName(root), workingFiles(root, base)])
  if (base !== head || branch !== name || JSON.stringify(working) !== JSON.stringify(after)) {
    throw new Error("The source checkout changed during the move. Choose the computer again.")
  }
  const identity = { GIT_AUTHOR_NAME: "Helios", GIT_AUTHOR_EMAIL: "helios@localhost", GIT_COMMITTER_NAME: "Helios", GIT_COMMITTER_EMAIL: "helios@localhost" }
  const snapshot = (await git(root, ["commit-tree", "--no-gpg-sign", tree, "-p", base, "-m", "Helios move snapshot"], { env: identity })).trim()
  // A bundle needs a named ref. This one exists only while Git writes the file.
  const ref = `refs/helios/moves/${id}`
  await git(root, ["update-ref", ref, snapshot])
  try { await git(root, ["bundle", "create", bundle, ref, "--not", ...shared], { timeout: 10 * minutes }) }
  finally { await git(root, ["update-ref", "-d", ref]) }
  const written = await fingerprint(bundle)
  if (written.size > moveLimit) throw new Error(overLimit)
  return { base, snapshot, ...written }
}

/** Confirms a worktree holds exactly the captured commit and edits, and nothing else that Git can see. */
async function verifyUnpacked(workspace: string, branch: string, { base, snapshot }: Pick<Bundle, "base" | "snapshot">) {
  const [head, name, wanted, expected, actual] = await Promise.all([
    git(workspace, ["rev-parse", "HEAD"]), git(workspace, ["symbolic-ref", "--short", "HEAD"]), git(workspace, ["rev-parse", snapshot + "^{tree}"]),
    git(workspace, ["diff-tree", "-r", "--no-renames", "--name-only", "-z", base, snapshot]), changesAgainst(workspace, base),
  ])
  if (head.trim() !== base || name.trim() !== branch) return false
  const touched = [...new Set([...list(expected), ...actual.changes.map(change => change.path), ...actual.untracked])]
  const exists = await Promise.all(touched.map(path => lstat(join(workspace, path)).then(() => true, () => false)))
  return await treeWith(workspace, base, { present: touched.filter((_, i) => exists[i]), deleted: touched.filter((_, i) => !exists[i]) }) === wanted.trim()
}

/**
 * Creates a new worktree at the captured commit and restores the edits as uncommitted changes.
 * `beforeCreate` records intent. A rejection means no worktree remains, so the caller can settle its receipt.
 */
export async function unpackBundle(directory: string, root: string, workerId: string, path: string, bundle: Bundle, beforeCreate: () => void, receipt?: BundleReceipt): Promise<Unpacked> {
  const branch = `helios/${workerId}`, workspace = join(root, workerId)
  const { base, snapshot } = bundle
  try {
    if (![base, snapshot].every(hash => commitId.test(hash)) || !/^chat-[\w-]{1,80}$/.test(workerId)) throw new Error("Invalid move")
    const received = receipt && receipt.stamp === await bundleStamp(path) ? receipt : await fingerprint(path)
    if (received.size !== bundle.size || received.sha256 !== bundle.sha256) throw new Error("The transfer arrived incomplete. The chat stayed on its original computer.")
    await git(directory, ["bundle", "unbundle", path], { timeout: 10 * minutes })
    if ((await git(directory, ["rev-parse", snapshot + "^"])).trim() !== base) throw new Error("The transfer does not match the captured commit.")
    if (await lstat(workspace).then(() => true, () => false)) throw new Error(`${workspace} already exists.`)
    await mkdir(root, { recursive: true })
  } catch (error) { throw new WorktreePreparationRejected(message(error)) }
  beforeCreate()
  try {
    await git(directory, ["worktree", "add", "-b", branch, workspace, base], { timeout: 10 * minutes })
  } catch (error) {
    // Git removes its own partial worktree when it fails.
    if (await lstat(workspace).then(() => false, () => true)) throw new WorktreePreparationRejected(message(error))
    throw error
  }
  const created = await realpath(workspace)
  try {
    await git(created, ["read-tree", "-m", "-u", "HEAD", snapshot], { timeout: 10 * minutes })
    await git(created, ["reset", "-q", "HEAD"])
    if (!await verifyUnpacked(created, branch, bundle)) throw new Error("The restored files do not match the source. Two names may differ only by letter case, or this clone may use a sparse checkout.")
  } catch (error) {
    // No agent has seen this worktree and the source still has every file, so the failed copy is removed.
    await git(directory, ["worktree", "remove", "--force", created])
    await git(directory, ["branch", "-D", branch])
    throw new WorktreePreparationRejected(message(error))
  }
  return { workspace: created, base, snapshot }
}

/** Inspects a creation that was interrupted. It never deletes or repeats anything. */
export async function inspectUnpacked(root: string, workerId: string, bundle: Pick<Bundle, "base" | "snapshot">): Promise<Unpacked | { missing: true } | { incomplete: string }> {
  const workspace = join(root, workerId)
  if (await lstat(workspace).then(() => false, () => true)) return { missing: true }
  const complete = await verifyUnpacked(workspace, `helios/${workerId}`, bundle).catch(() => false)
  return complete ? { workspace: await realpath(workspace), base: bundle.base, snapshot: bundle.snapshot } : { incomplete: workspace }
}
