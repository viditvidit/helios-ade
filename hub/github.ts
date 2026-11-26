import { createHash } from "node:crypto"
import { gitHubRepository, type GitHubAction, type GitHubRequest, type GitHubResult } from "../src/shared/github.ts"
import { githubChecks, githubCommit, githubCommits, githubDetail, githubFiles, githubSearch, type RemoteRepo } from "./githubReads.ts"
import { githubWatchSnapshot } from "./githubWatchSnapshot.ts"
import { githubCheckout, githubConnection, GitHubError } from "./githubTransport.ts"
import { githubKind, githubNumber, githubWriteKey, writeGitHub } from "./githubWrites.ts"
import type { Store } from "./store.ts"

export class GitHub {
  private writing = new Set<string>()

  private readonly store: Store
  constructor(store: Store) {
    this.store = store
    store.db.exec(`CREATE TABLE IF NOT EXISTS github_operations (
      id TEXT PRIMARY KEY, scope TEXT NOT NULL, target TEXT NOT NULL, digest TEXT NOT NULL, response TEXT
    )`)
  }

  async request(directory: string, input: Pick<GitHubRequest, "scope" | "action" | "refresh">): Promise<GitHubResult<unknown>> {
    try { return { data: await this.handle(directory, input) } }
    catch (error) { return this.error(error) }
  }

  private error(error: unknown): GitHubResult<never> {
    return { error: error instanceof GitHubError ? { code: error.code, message: error.message, operationId: error.operationId } : { code: "unavailable", message: "Could not read GitHub for this checkout. Check the repository and its connection." } }
  }

  private async handle(directory: string, { action, scope, refresh }: Pick<GitHubRequest, "scope" | "action" | "refresh">) {
    if (!action || typeof action.kind !== "string") throw new GitHubError("bad-input", "Choose a GitHub action.")
    const checkout = await githubCheckout(directory)
    if (!checkout.remotes.length) throw new GitHubError("no-remote", "Choose a Git checkout with a GitHub remote.")
    if (action.kind === "context") return { ...checkout, account: (await githubConnection(undefined, refresh === true)).account }
    if (!scope || !gitHubRepository.test(scope.repo) || !Number.isSafeInteger(scope.accountId) || scope.accountId < 1 ||
      !checkout.remotes.some(remote => remote.name === scope.remote && remote.repo === scope.repo)) throw new GitHubError("changed", "The GitHub repository selection changed. Reload the connection.")
    const connection = await githubConnection(scope.accountId, refresh === true || action.kind === "write" || action.kind === "reconcile", refresh === true)
    const endpoint = `/repos/${scope.repo}`
    const repo = await connection.get<RemoteRepo>(endpoint, action.kind === "write")
    const owner = `${connection.account.id}:${repo.id}`
    if (action.kind === "repository") return { defaultBranch: repo.default_branch }
    if (action.kind === "write") return this.write(directory, owner, action, () => writeGitHub(connection, directory, repo, action.change))
    if (action.kind === "reconcile") {
      if (this.writing.has(action.id)) throw new GitHubError("busy", "Wait for the GitHub action to finish, then refresh.")
      this.store.db.prepare("UPDATE github_operations SET response=? WHERE id=? AND scope=? AND response IS NULL")
        .run(JSON.stringify({ error: { code: "reconciled", message: "This attempt was reconciled." } }), action.id, owner)
      return {}
    }
    if (action.kind === "search") {
      if (!action.filter || typeof action.filter.query !== "string" || action.filter.query.length > 300 || !["open", "closed", "all"].includes(action.filter.state) ||
        !["all", "mine", "assigned", "reviewing"].includes(action.filter.involvement) || !["updated", "created"].includes(action.filter.sort)) throw new GitHubError("bad-input", "Choose valid GitHub filters.")
      return githubSearch(connection, scope.repo, githubKind(action.item), action.filter, Math.min(33, githubNumber(action.page)))
    }
    if (action.kind === "commit") return githubCommit(connection, scope.repo,
      action.number === undefined ? undefined : githubNumber(action.number), action.sha, Math.min(100, githubNumber(action.page)))
    const number = githubNumber(action.number)
    if (action.kind === "item-kind") {
      const item = await connection.get<{ pull_request?: unknown }>(`${endpoint}/issues/${number}`)
      return item.pull_request ? "pull" : "issue"
    }
    if (action.kind === "detail") return githubDetail(connection, repo, githubKind(action.item), number)
    if (action.kind === "files") return githubFiles(connection, scope.repo, number, Math.min(100, githubNumber(action.page)), action.head, action.base)
    if (action.kind === "commits") return githubCommits(connection, `${endpoint}/pulls/${number}`, Math.min(100, githubNumber(action.page)), action.head, action.base)
    if (action.kind === "checks") return githubChecks(connection, endpoint, number, action.head)
    if (action.kind === "watch-snapshot") return githubWatchSnapshot(connection, scope.repo, number)
    throw new GitHubError("bad-input", "Unknown GitHub action.")
  }

  private async write(directory: string, scope: string, action: Extract<GitHubAction, { kind: "write" }>, send: () => Promise<unknown>) {
    if (typeof action.id !== "string" || !/^[\w-]{1,120}$/.test(action.id) || !action.change) throw new GitHubError("bad-input", "Missing a GitHub operation identity.")
    const target = githubWriteKey(action.change)
    const digest = createHash("sha256").update(JSON.stringify([directory, scope, action.change])).digest("hex")
    const db = this.store.db
    const existing = db.prepare("SELECT digest,response FROM github_operations WHERE id=?").get(action.id)
    if (existing?.digest && existing.digest !== digest) throw new GitHubError("bad-input", "The GitHub operation identity was reused.")
    if (existing?.response) {
      const result = JSON.parse(String(existing.response)) as GitHubResult<unknown>
      if (result.error) throw new GitHubError(result.error.code, result.error.message)
      return result.data
    }
    const pending = db.prepare("SELECT id FROM github_operations WHERE scope=? AND target=? AND response IS NULL").get(scope, target)
    if (pending) throw new GitHubError("uncertain", "Refresh and inspect this item before clearing the previous GitHub action.", String(pending.id))
    db.prepare("INSERT INTO github_operations VALUES (?,?,?,?,NULL)").run(action.id, scope, target, digest)
    this.writing.add(action.id)
    try {
      const data = await send()
      db.prepare("UPDATE github_operations SET response=? WHERE id=?").run(JSON.stringify({ data }), action.id)
      return data
    } catch (error) {
      if (!(error instanceof GitHubError) || error.code === "uncertain") throw new GitHubError("uncertain", "GitHub did not confirm this action. Refresh and inspect the item before retrying.", action.id)
      db.prepare("UPDATE github_operations SET response=? WHERE id=?").run(JSON.stringify(this.error(error)), action.id)
      throw error
    } finally { this.writing.delete(action.id) }
  }
}
