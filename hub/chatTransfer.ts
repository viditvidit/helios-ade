// Carries a checkout's unpushed commits and uncommitted edits to another clone of the same repository as one Git bundle.
// Each function works on a single computer: the hub and the device service call the same code.
import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { createReadStream } from "node:fs"
import { lstat, mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { moveLimit, moveSize, type MoveFile, type SourceReview } from "../src/shared/chatMove.ts"
import { WorktreePreparationRejected } from "./gitWorktree.ts"

export type Bundle = { base: string; snapshot: string; size: number; sha256: string }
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

async function file(root: string, path: string): Promise<MoveFile> {
  const info = await lstat(join(root, path), { bigint: true })
  return { path, size: Number(info.size), stamp: [info.size, info.mtimeNs, info.ctimeNs, info.mode, info.ino].join(":") }
}

/** Commits reachable from `base` that the destination lacks, and the shared commits they build on. */
async function missingCommits(root: string, base: string, known: string[]) {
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

/** Reads what a move would carry. Nothing in the repository changes. */
export async function reviewSource(directory: string, known: string[]): Promise<SourceReview> {
  return (await inspectSource(directory, known)).review
}

async function inspectSource(directory: string, known: string[], filesOnly = false) {
  if (!Array.isArray(known) || known.length > knownLimit * 2 || known.some(hash => !commitId.test(hash))) throw new Error("Invalid destination history")
  const root = await checkoutRoot(directory)
  const [base, branch] = await Promise.all([
    currentCommit(root),
    git(root, ["symbolic-ref", "--quiet", "--short", "HEAD"]).then(name => name.trim() || undefined, () => undefined),
  ])
  const [history, { changes, untracked }, index, head, markers, trackedIgnored] = await Promise.all([
    filesOnly ? undefined : missingCommits(root, base, known), changesAgainst(root, base),
    git(root, ["ls-files", "-s", "-z"]), git(root, ["ls-tree", "-r", "-z", "--full-tree", base]),
    git(root, ["rev-parse", ...["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply"].flatMap(name => ["--git-path", name])]),
    git(root, ["ls-files", "--cached", "--ignored", "--exclude-standard", "-z"]),
  ])
  const { commits = [], shared = [] } = history ?? {}
  const refusals: string[] = []
  const entries = list(index)
  if (entries.some(entry => /^\d+ [a-f0-9]+ [1-3]\t/.test(entry))) refusals.push("Resolve the merge conflicts in this checkout first.")
  else if ((await Promise.all(lines(markers).map(path => lstat(resolve(root, path)).then(() => true, () => false)))).some(Boolean)) {
    refusals.push("Finish the merge, rebase, cherry-pick or revert in this checkout first.")
  }
  if ([...entries, ...list(head)].some(entry => entry.startsWith("160000 "))) refusals.push("This repository has submodules, which a move cannot carry.")

  const result: SourceReview = { directory: root, branch, base, shared: shared.length > 0, commits: [], commitCount: commits.length, commitBytes: 0, changed: [], untracked: [], stays: [] }
  const ignored = new Set(trackedIgnored.split("\0"))
  const eligible: string[] = []
  if (changes.length + untracked.length > fileLimit) refusals.push(`This checkout has more than ${fileLimit.toLocaleString("en-US")} changed or untracked files. Commit or ignore some first.`)
  else {
    for (const { path, status } of changes) {
      // A deletion carries no content, so it always travels.
      if (status === "D") { result.changed.push({ path, status: "deleted", size: 0, stamp: "" }); continue }
      const reason = staysBehind(path) ?? (status === "A" && ignored.has(path) ? "Ignored file" : undefined)
      if (reason) result.stays.push({ path, reason })
      else result.changed.push({ ...await file(root, path), status: status === "A" ? "added" : "modified" })
    }
    for (const path of untracked) {
      const reason = path.endsWith("/") ? "Separate Git repository" : path.split("/").some(part => dependencies.test(part)) ? "Dependency" : staysBehind(path)
      if (reason) result.stays.push({ path, reason })
      else { eligible.push(path); result.untracked.push(await file(root, path)) }
    }
  }
  const tracked = entries.map(entry => entry.slice(entry.indexOf("\t") + 1))
  const attributes = (await git(root, ["check-attr", "-z", "--stdin", "filter"], { input: paths([...tracked, ...eligible]) })).split("\0")
  if (attributes.some((value, i) => i % 3 === 2 && value === "lfs")) refusals.push("This repository uses Git LFS, which a move cannot carry.")
  if ([...result.changed, ...result.untracked].some(({ path }) => path.includes("\uFFFD"))) refusals.push("A changed file’s name is not valid UTF-8. Rename or commit it first.")

  if (commits.length && result.shared) {
    const range = [base, ...shared.map(hash => "^" + hash)].join("\n") + "\n"
    const objects = lines(await git(root, ["rev-list", "--objects", "--stdin"], { input: range, timeout: 5 * minutes }))
    const sizes = await git(root, ["cat-file", "--batch-check=%(objectsize:disk)"], { input: objects.map(line => line.split(" ", 1)[0]).join("\n") + "\n", timeout: 5 * minutes })
    result.commitBytes = lines(sizes).reduce((total, size) => total + Number(size), 0)
    result.commits = list(await git(root, ["log", "-z", "--no-show-signature", "--max-count=50", "--format=%H%x09%s", "--stdin"], { input: range }))
      .map(line => ({ hash: line.slice(0, line.indexOf("\t")), subject: line.slice(line.indexOf("\t") + 1) }))
    // A commit cannot travel without its files, so a protected one stops the move instead of being dropped quietly.
    const secret = objects.map(line => line.slice(line.indexOf(" ") + 1)).find(path => path && staysBehind(path))
    if (secret) refusals.push(`An unpushed commit contains ${secret}, which must stay on this computer. Remove it from the commit, or push the branch and fetch it on the destination.`)
    const shallow = await readFile(resolve(root, (await git(root, ["rev-parse", "--git-path", "shallow"])).trim()), "utf8").catch(() => "")
    if (lines(shallow).some(hash => commits.includes(hash))) refusals.push("This is a shallow clone. Run git fetch --unshallow first.")
  }
  if (!refusals.length && moveSize(result, []) > moveLimit) refusals.push(overLimit)
  if (refusals.length) result.refusal = refusals[0]
  return { review: result, shared }
}
const overLimit = `The commits and changed files are over the ${moveLimit / 1024 / 1024} MB limit for a move.`

function requireUnchanged(before: SourceReview, now: SourceReview, selected: Set<string>) {
  const listed = (review: SourceReview) => JSON.stringify([review.base, review.branch, review.changed, review.untracked.map(({ path, stamp }) => selected.has(path) ? [path, stamp] : path), review.stays])
  if (listed(before) !== listed(now)) throw new Error("The source checkout changed during the move. Choose the computer again.")
}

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

async function fingerprint(path: string) {
  const digest = createHash("sha256")
  let size = 0
  for await (const chunk of createReadStream(path)) { digest.update(chunk); size += chunk.length }
  return { size, sha256: digest.digest("hex") }
}

/** Snapshots the reviewed checkout as one commit and writes it, with the commits the destination lacks, to a bundle. */
export async function captureSource(id: string, before: SourceReview, known: string[], untracked: string[], bundle: string): Promise<Bundle> {
  const selected = new Set(untracked)
  if (untracked.some(path => !before.untracked.some(file => file.path === path))) throw new Error("Choose untracked files from the review.")
  const { directory: root, base } = before
  const { review, shared } = await inspectSource(root, known)
  requireUnchanged(before, review, selected)
  if (review.refusal) throw new Error(review.refusal)
  if (!review.shared) throw new Error("The destination folder does not share Git history with this checkout.")
  if (moveSize(review, untracked) > moveLimit) throw new Error(overLimit)
  const tree = await treeWith(root, base, {
    present: [...review.changed.filter(file => file.status !== "deleted").map(file => file.path), ...untracked],
    deleted: review.changed.filter(file => file.status === "deleted").map(file => file.path),
  })
  // An edit that landed while files were being read would otherwise travel half-finished.
  const after = (await inspectSource(root, known, true)).review
  requireUnchanged(before, after, selected)
  if (after.refusal) throw new Error(after.refusal)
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
export async function unpackBundle(directory: string, root: string, workerId: string, path: string, bundle: Bundle, beforeCreate: () => void): Promise<Unpacked> {
  const branch = `helios/${workerId}`, workspace = join(root, workerId)
  const { base, snapshot } = bundle
  try {
    if (![base, snapshot].every(hash => commitId.test(hash)) || !/^chat-[\w-]{1,80}$/.test(workerId)) throw new Error("Invalid move")
    const received = await fingerprint(path)
    if (received.size !== bundle.size || received.sha256 !== bundle.sha256) throw new Error("The transfer arrived incomplete. The chat stayed on its original computer.")
    await git(directory, ["bundle", "unbundle", path], { timeout: 10 * minutes })
    if ((await git(directory, ["rev-parse", snapshot + "^"])).trim() !== base) throw new Error("The transfer does not match the reviewed commit.")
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
