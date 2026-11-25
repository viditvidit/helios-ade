import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { promisify } from "node:util"
import { gitHubRepository, type GitHubAccount, type GitHubContext } from "../src/shared/github.ts"
import { git } from "./gitWorktree.ts"

const run = promisify(execFile)
const cache = new Map<string, { expires: number; response: GitHubResponse<unknown> }>()
type GitHubResponse<T> = { data: T; more: boolean; lastPage?: number }

export class GitHubError extends Error {
  readonly code: string
  readonly operationId?: string
  constructor(code: string, message: string, operationId?: string) {
    super(message)
    this.code = code
    this.operationId = operationId
  }
}

export function gitHubRepositoryFromRemote(url: string) {
  const match = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([^?#\s]+)\/?$/i.exec(url.trim())
  const repo = match?.[1].replace(/\/$/, "").replace(/\.git$/i, "").toLowerCase()
  return repo && gitHubRepository.test(repo) ? repo : undefined
}

export async function githubRemotes(directory: string) {
  const remotes = await git(directory, ["remote"], { LC_ALL: "C" }).catch(error => {
    if (typeof error.stderr === "string" && error.stderr.includes("not a git repository")) return ""
    throw error
  })
  const names = remotes.trim().split("\n").filter(name => name && !name.startsWith("-")).slice(0, 32)
  return (await Promise.all(names.map(async name => {
    const repo = gitHubRepositoryFromRemote(await git(directory, ["remote", "get-url", "--", name]))
    if (!repo) return []
    const pushRepo = gitHubRepositoryFromRemote(await git(directory, ["remote", "get-url", "--push", "--", name]))
    return [{ name, repo, pushRepo }]
  }))).flat()
}

export async function githubCheckout(directory: string): Promise<Omit<GitHubContext, "account">> {
  const ref = (args: string[]) => git(directory, args).then(value => value.trim() || undefined).catch(() => undefined)
  const [remotes, branch, head, upstream] = await Promise.all([
    githubRemotes(directory), ref(["symbolic-ref", "--quiet", "--short", "HEAD"]), ref(["rev-parse", "--verify", "HEAD"]),
    ref(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"]),
  ])
  const [tracking, configuredPush, defaultPush] = branch ? await Promise.all([
    ref(["config", "--get", `branch.${branch}.remote`]), ref(["config", "--get", `branch.${branch}.pushRemote`]), ref(["config", "--get", "remote.pushDefault"]),
  ]) : []
  return { remotes, branch, head, upstream, pushRemote: configuredPush ?? defaultPush ?? tracking ?? (remotes.some(remote => remote.name === "origin") ? "origin" : remotes.length === 1 ? remotes[0].name : undefined) }
}

export async function githubConnection(expectedAccount?: number, fresh = false, refreshReads = false) {
  let token: string
  try {
    token = (await run("gh", ["auth", "token", "--hostname", "github.com"], {
      env: { ...process.env, GH_PROMPT_DISABLED: "1" }, timeout: 5_000, maxBuffer: 8_192,
    })).stdout.trim()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new GitHubError("missing", "Install GitHub CLI on this computer to connect to GitHub.")
    throw new GitHubError("signed-out", "Sign in to GitHub on this computer to continue.")
  }
  if (!token || /\s/.test(token)) throw new GitHubError("signed-out", "Sign in to GitHub on this computer to continue.")
  const key = createHash("sha256").update(token).digest("hex")

  async function request<T>(path: string, method = "GET", body?: unknown, live = false): Promise<GitHubResponse<T>> {
    const reading = method === "GET" || path === "/graphql" && live === false && typeof body === "object" && body !== null && "query" in body && typeof body.query === "string" && body.query.startsWith("query ")
    const cacheKey = `${key}:${path}${body ? JSON.stringify(body) : ""}`
    const saved = reading && !live && !refreshReads ? cache.get(cacheKey) : undefined
    if (saved && saved.expires > Date.now()) return saved.response as GitHubResponse<T>
    const response = await fetch(`https://api.github.com${path}`, {
      method, redirect: "error", signal: AbortSignal.timeout(12_000),
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2026-03-10", "User-Agent": "Helios", ...(body !== undefined && { "Content-Type": "application/json" }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    }).catch(() => { throw new GitHubError(reading ? "offline" : "uncertain", reading ? "Could not reach GitHub from this computer." : "GitHub did not confirm the action. Refresh and check the result before retrying.") })
    if (!response.ok) {
      const result = await response.json().catch(() => null) as { message?: string } | null
      const message = typeof result?.message === "string" ? result.message.slice(0, 400) : ""
      if (response.status === 401) throw new GitHubError("signed-out", "GitHub rejected this login. Sign in again on this computer.")
      if (response.status === 429 || response.headers.get("x-ratelimit-remaining") === "0" || response.headers.has("retry-after") || /rate limit/i.test(message)) {
        const retry = Number(response.headers.get("retry-after")) || Math.ceil(Number(response.headers.get("x-ratelimit-reset")) - Date.now() / 1_000)
        throw new GitHubError("rate-limit", retry > 0 ? `GitHub rate limit reached. Try again in ${Math.max(1, Math.ceil(retry / 60))} min.` : "GitHub rate limit reached. Try again shortly.")
      }
      if (response.status === 403) throw new GitHubError("forbidden", "This GitHub account does not have access to that action or repository.")
      if (response.status === 404) throw new GitHubError("not-found", "GitHub could not find this item for the selected account.")
      if (response.status === 422 && path.endsWith("/requested_reviewers")) {
        throw new GitHubError("bad-input", "GitHub rejected the review request. Check that each username or team has access to this repository.")
      }
      if (!reading && response.status >= 500) throw new GitHubError("uncertain", "GitHub did not confirm the action. Refresh and check the result before retrying.")
      throw new GitHubError(response.status === 409 ? "changed" : "github", message || `GitHub rejected the request (${response.status}).`)
    }
    const data: T = response.status === 204 ? null as T : await response.json().catch(() => {
      throw new GitHubError(reading ? "github" : "uncertain", "GitHub returned an unreadable response.")
    }) as T
    const links = response.headers.get("link") ?? ""
    const last = /<([^>]+)>;\s*rel="last"/.exec(links)?.[1]
    const lastPage = last?.match(/[?&]page=(\d+)/)?.[1]
    const result = { data, more: /rel="next"/.test(links), lastPage: lastPage === undefined ? undefined : Number(lastPage) }
    if (reading) {
      if (cache.size >= 128) cache.delete(cache.keys().next().value!)
      cache.set(cacheKey, { response: result, expires: Date.now() + 15_000 })
    } else {
      for (const entry of cache.keys()) if (entry.startsWith(`${key}:`)) cache.delete(entry)
    }
    return result
  }

  const { data: account } = await request<GitHubAccount>("/user", "GET", undefined, fresh)
  if (!Number.isSafeInteger(account?.id) || !/^[a-z\d-]{1,39}$/i.test(account?.login ?? "")) throw new GitHubError("signed-out", "Could not verify the GitHub login on this computer.")
  if (expectedAccount !== undefined && account.id !== expectedAccount) throw new GitHubError("account-changed", "The active GitHub account changed. Reload the connection before continuing.")
  const get = <T>(path: string, live = false) => request<T>(path, "GET", undefined, live).then(result => result.data)
  const graph = async <T>(query: string, variables: Record<string, unknown>, mutate = false) => {
    const { data } = await request<{ data?: T; errors?: { type?: string; message?: string }[] }>("/graphql", "POST", { query, variables }, mutate)
    if (data.errors?.some(error => error.type === "RATE_LIMITED" || /rate limit/i.test(error.message ?? ""))) throw new GitHubError("rate-limit", "GitHub rate limit reached. Try again shortly.")
    if (data.errors?.length || !data.data) throw new GitHubError(mutate ? "uncertain" : "forbidden", "GitHub could not confirm the requested data for this account.")
    return data.data
  }
  return { account: { id: account.id, login: account.login }, get, request, graph }
}

export type GitHubConnection = Awaited<ReturnType<typeof githubConnection>>
