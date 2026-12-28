// Moves a checkout between two temporary clones with the code the hub and devices run: node scripts/checkChatMove.ts
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { captureSource, inspectUnpacked, knownCommits, reviewSource, unpackBundle } from "../hub/chatTransfer.ts"
import { WorktreePreparationRejected } from "../hub/gitWorktree.ts"

const root = realpathSync(mkdtempSync(join(tmpdir(), "helios-move-check-")))
const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_AUTHOR_NAME: "Check", GIT_AUTHOR_EMAIL: "check@localhost", GIT_COMMITTER_NAME: "Check", GIT_COMMITTER_EMAIL: "check@localhost" }
const git = (directory: string, ...args: string[]) => execFileSync("git", args, { cwd: directory, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
const write = (directory: string, path: string, text: string) => { mkdirSync(join(directory, path, ".."), { recursive: true }); writeFileSync(join(directory, path), text) }
const read = (directory: string, path: string) => readFileSync(join(directory, path), "utf8")
const state = (directory: string) => ({ head: git(directory, "rev-parse", "HEAD"), refs: git(directory, "for-each-ref"), index: readFileSync(join(directory, ".git/index")).toString("hex"), status: git(directory, "--no-optional-locks", "status", "--porcelain=v2", "--branch", "--ignored") })
const passed = (name: string) => console.log(`ok  ${name}`)

try {
  const origin = join(root, "origin"), source = join(root, "source"), destination = join(root, "destination"), worktrees = join(root, "worktrees")
  git(root, "init", "-q", "-b", "main", origin)
  write(origin, ".gitignore", ".env\nnode_modules\n*.log\n")
  for (const name of ["edited.txt", "deleted.txt", "staged.txt", "kept.txt", "run.sh"]) write(origin, name, `${name} v1\n`)
  git(origin, "add", "-A"); git(origin, "commit", "-qm", "First")
  git(root, "clone", "-q", origin, source); git(root, "clone", "-q", origin, destination)
  // The destination has moved on, so neither side holds the other's newest commit.
  write(destination, "elsewhere.txt", "destination only\n"); git(destination, "add", "-A"); git(destination, "commit", "-qm", "Destination work")
  write(destination, "kept.txt", "uncommitted destination edit\n")
  const destinationBefore = state(destination)

  write(source, "committed.txt", "unpushed\n"); git(source, "add", "-A"); git(source, "commit", "-qm", "Unpushed work")
  write(source, "edited.txt", "edited v2\n")
  rmSync(join(source, "deleted.txt"))
  write(source, "staged.txt", "staged v2\n"); write(source, "new staged.txt", "new\n"); git(source, "add", "staged.txt", "new staged.txt")
  chmodSync(join(source, "run.sh"), 0o755)
  write(source, "src/selected é.txt", "take me\n"); symlinkSync("selected é.txt", join(source, "src/link"))
  write(source, "unselected.txt", "leave me\n")
  write(source, ".env", "SECRET=1\n"); write(source, ".env.production", "SECRET=2\n"); write(source, "debug.log", "ignored\n")
  const before = state(source)

  const known = await knownCommits(destination)
  const review = await reviewSource(source, known)
  assert.equal(review.refusal, undefined)
  assert.deepEqual(review.commits.map(commit => commit.subject), ["Unpushed work"])
  assert.ok(review.commitBytes > 0)
  assert.deepEqual(review.changed.map(file => [file.path, file.status]), [["deleted.txt", "deleted"], ["edited.txt", "modified"], ["new staged.txt", "added"], ["run.sh", "modified"], ["staged.txt", "modified"]])
  assert.deepEqual(review.untracked.map(file => file.path), ["src/link", "src/selected é.txt", "unselected.txt"])
  assert.deepEqual(review.stays, [{ path: ".env.production", reason: "Environment file" }])
  passed("review lists the commit, edits, deletion and untracked files, and holds back .env.production")

  const bundlePath = join(root, "move.bundle"), selected = ["src/link", "src/selected é.txt"]
  const bundle = await captureSource("move-check-0001", review, known, selected, bundlePath)
  assert.deepEqual(state(source), before)
  passed("capture leaves the source branch, refs, index and files untouched")

  let intents = 0
  const result = await unpackBundle(destination, worktrees, "chat-one", bundlePath, bundle, () => { intents++ })
  const work = result.workspace
  assert.equal(intents, 1)
  assert.equal(git(work, "rev-parse", "HEAD"), before.head)
  assert.equal(git(work, "branch", "--show-current").trim(), "helios/chat-one")
  assert.equal(read(work, "committed.txt"), "unpushed\n")
  assert.equal(read(work, "edited.txt"), "edited v2\n")
  assert.equal(read(work, "staged.txt"), "staged v2\n")
  assert.equal(read(work, "new staged.txt"), "new\n")
  assert.equal(read(work, "src/link"), "take me\n")
  assert.ok(statSync(join(work, "run.sh")).mode & 0o100)
  for (const path of ["deleted.txt", "unselected.txt", ".env", ".env.production", "debug.log", "elsewhere.txt"]) assert.ok(!existsSync(join(work, path)), `${path} must not arrive`)
  assert.equal(git(work, "-c", "core.quotePath=false", "status", "--porcelain", "-uall"), ' D deleted.txt\n M edited.txt\n M run.sh\n M staged.txt\n?? "new staged.txt"\n?? src/link\n?? "src/selected é.txt"\n')
  passed("unpack restores the commit and the selected edits as uncommitted changes, and nothing else")

  const after = state(destination)
  assert.equal(after.head, destinationBefore.head); assert.equal(after.index, destinationBefore.index); assert.equal(after.status, destinationBefore.status)
  passed("the destination's own checkout, with its commit and edit, is untouched")

  assert.deepEqual(await inspectUnpacked(worktrees, "chat-one", bundle), result)
  assert.deepEqual(await inspectUnpacked(worktrees, "chat-none", bundle), { missing: true })
  appendFileSync(join(work, "edited.txt"), "later\n")
  assert.deepEqual(await inspectUnpacked(worktrees, "chat-one", bundle), { incomplete: join(worktrees, "chat-one") })
  passed("an interrupted move is recognised as complete, missing or incomplete")

  await assert.rejects(unpackBundle(destination, worktrees, "chat-one", bundlePath, bundle, () => assert.fail("no intent")), WorktreePreparationRejected)
  assert.match(read(work, "edited.txt"), /later/)
  passed("an existing folder is never written over")

  // Back to the first computer: the original checkout keeps its edits and a second worktree appears beside it.
  git(work, "commit", "-qam", "Work on the other computer")
  const back = await reviewSource(work, await knownCommits(source))
  const backBundle = await captureSource("move-check-0002", back, await knownCommits(source), back.untracked.map(file => file.path), bundlePath)
  const returned = await unpackBundle(source, join(root, "source-worktrees"), "chat-two", bundlePath, backBundle, () => {})
  assert.match(read(returned.workspace, "edited.txt"), /later/)
  assert.equal(git(returned.workspace, "log", "-1", "--format=%s"), "Work on the other computer\n")
  assert.equal(state(source).index, before.index); assert.equal(read(source, "edited.txt"), "edited v2\n")
  passed("moving back creates a second worktree and leaves the original checkout alone")

  const fresh = async () => reviewSource(source, known)
  let stale = await fresh()
  appendFileSync(join(source, "edited.txt"), "!")
  await assert.rejects(captureSource("move-check-0003", stale, known, [], bundlePath), /changed after the review/)
  stale = await fresh()
  appendFileSync(join(source, "unselected.txt"), "!")
  await captureSource("move-check-0003", stale, known, [], bundlePath)
  write(source, "arrived.txt", "new\n")
  await assert.rejects(captureSource("move-check-0003", stale, known, [], bundlePath), /changed after the review/)
  passed("a source edited after the review stops the move; an unselected file may still change")

  appendFileSync(bundlePath, "x")
  await assert.rejects(unpackBundle(destination, worktrees, "chat-three", bundlePath, bundle, () => assert.fail("no intent")), /incomplete/)
  assert.ok(!existsSync(join(worktrees, "chat-three")))
  passed("a damaged transfer creates nothing")

  const refused = async (name: string, pattern: RegExp, prepare: (directory: string) => void) => {
    const directory = join(root, name); git(root, "clone", "-q", origin, directory); prepare(directory)
    assert.match((await reviewSource(directory, known)).refusal ?? "", pattern); passed(`refuses ${name}`)
  }
  await refused("submodules", /submodules/, directory => { git(directory, "-c", "protocol.file.allow=always", "submodule", "add", "-q", origin, "module") })
  await refused("Git LFS", /Git LFS/, directory => { write(directory, ".gitattributes", "*.bin filter=lfs\n"); write(directory, "a.bin", "x") })
  await refused("an unpushed .env", /contains \.env\.local/, directory => { write(directory, ".env.local", "S=1\n"); git(directory, "add", "-f", ".env.local"); git(directory, "commit", "-qm", "Oops") })
  await refused("an unfinished merge", /merge/, directory => {
    git(directory, "checkout", "-qb", "side"); write(directory, "x", "1"); git(directory, "add", "x"); git(directory, "commit", "-qm", "x"); git(directory, "checkout", "-q", "main"); git(directory, "merge", "-q", "--no-commit", "--no-ff", "side")
  })
  await refused("an oversized file", /100 MB/, directory => { writeFileSync(join(directory, "edited.txt"), Buffer.alloc(101 * 1024 * 1024)) })
  const unrelated = join(root, "unrelated"); git(root, "init", "-q", unrelated); write(unrelated, "a", "a"); git(unrelated, "add", "a"); git(unrelated, "commit", "-qm", "Unrelated")
  assert.equal((await reviewSource(unrelated, known)).shared, false)
  passed("recognises a destination without shared history")
} finally { rmSync(root, { recursive: true, force: true }) }
