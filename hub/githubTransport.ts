import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { promisify } from "node:util"
import { rasterMimeType } from "../src/shared/chatImages.ts"
import { gitHubRepository } from "../src/shared/github.ts"
import { findCommand } from "./detection.ts"
import { git } from "./gitWorktree.ts"

const run = promisify(execFile)
const cache = new Map<string, { expires: number; response: GitHubResponse<unknown> }>()
// A read GitHub reports unchanged (304) costs no rate limit, so a watch can check often.
const etags = new Map<string, { etag: string; response: GitHubResponse<unknown> }>()
type GitHubResponse<T> = { data: T; more: boolean; lastPage?: number }

export class GitHubError extends Error {}

export function gitHubRepositoryFromRemote(url: string) {
  const match = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([^?#\s]+)\/?$/i.exec(url.trim())
  const repo = match?.[1].replace(/\/$/, "").replace(/\.git$/i, "").toLowerCase()
  return repo && gitHubRepository.test(repo) ? repo : undefined
}

/** GitHub repositories named by the checkout's fetch remotes. */
export async function githubRemotes(directory: string) {
  const names = (await git(directory, ["remote"], { LC_ALL: "C" }).catch(() => "")).trim().split("\n")
    .filter(name => name && !name.startsWith("-")).slice(0, 32)
  const repos = await Promise.all(names.map(name => git(directory, ["remote", "get-url", "--", name])
    .then(gitHubRepositoryFromRemote, () => undefined)))
  return [...new Set(repos.filter(repo => repo !== undefined))]
}

/** Reads GitHub with the GitHub CLI login on this computer. The token never leaves it. */
export async function githubConnection(refresh = false) {
  let token: string
  try {
    const gh = await findCommand("gh")
    if (!gh) throw Object.assign(new Error("gh not found"), { code: "ENOENT" })
    token = (await run(gh, ["auth", "token", "--hostname", "github.com"], {
      env: { ...process.env, GH_PROMPT_DISABLED: "1" }, timeout: 5_000, maxBuffer: 8_192,
    })).stdout.trim()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new GitHubError("Install GitHub CLI on this computer to open GitHub items.")
    throw new GitHubError("Sign in to GitHub CLI on this computer to open GitHub items.")
  }
  if (!token || /\s/.test(token)) throw new GitHubError("Sign in to GitHub CLI on this computer to open GitHub items.")
  const key = createHash("sha256").update(token).digest("hex")

  // Reads are GET requests and GraphQL queries. Anything else is a write and is never repeated.
  async function request<T>(path: string, method = "GET", body?: unknown): Promise<GitHubResponse<T>> {
    const reading = method === "GET" || (path === "/graphql" && /^\s*query\b/.test(String((body as { query?: unknown })?.query)))
    const cacheKey = `${key}:${path}${body === undefined ? "" : JSON.stringify(body)}`
    const saved = reading && !refresh ? cache.get(cacheKey) : undefined
    if (saved && saved.expires > Date.now()) return saved.response as GitHubResponse<T>
    // A read is safe to repeat, so one dropped connection or stalled request (common while many PR calls run at once) gets a second try.
    const known = reading && method === "GET" ? etags.get(cacheKey) : undefined
    // A renamed or transferred repository answers with a redirect to its new API address. Follow it only within api.github.com, so the token stays there.
    const send = async () => {
      const first = await sendTo(`https://api.github.com${path}`)
      const location = first.status >= 300 && first.status < 400 ? first.headers.get("location") : null
      const next = location ? new URL(location, "https://api.github.com") : undefined
      return next?.origin === "https://api.github.com" && (reading || first.status === 307 || first.status === 308) ? sendTo(next.href) : first
    }
    const sendTo = (url: string) => fetch(url, {
      method, redirect: "manual", signal: AbortSignal.timeout(12_000),
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "Helios",
        ...(known && { "If-None-Match": known.etag }),
        ...(body !== undefined && { "Content-Type": "application/json" }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    })
    const response = await (reading ? send().catch(send) : send()).catch(() => {
      throw new GitHubError(reading ? "Could not reach GitHub from this computer." : "GitHub didn’t confirm this change. Refresh to check before trying again.")
    })
    if (!reading) for (const entry of cache.keys()) if (entry.startsWith(`${key}:`)) cache.delete(entry)
    if (response.status === 304 && known) {
      cache.set(cacheKey, { response: known.response, expires: Date.now() + 15_000 })
      return known.response as GitHubResponse<T>
    }
    if (!response.ok) {
      const result = await response.json().catch(() => null) as { message?: unknown } | null
      if (response.status === 401) throw new GitHubError("GitHub rejected this login. Sign in to GitHub CLI again on this computer.")
      if (response.status === 429 || response.headers.get("x-ratelimit-remaining") === "0") throw new GitHubError("GitHub rate limit reached. Try again shortly.")
      if (response.status === 403 || response.status === 404) throw new GitHubError(reading ? "This GitHub account can’t find that item." : "This GitHub account can’t make that change.")
      if (!reading && response.status >= 500) throw new GitHubError("GitHub didn’t confirm this change. Refresh to check before trying again.")
      throw new GitHubError(typeof result?.message === "string" ? result.message.slice(0, 400) : `GitHub rejected the request (${response.status}).`)
    }
    // Some writes, such as re-running failed jobs, succeed with an empty body.
    const text = response.status === 204 ? "" : await response.text().catch(() => { throw new GitHubError("GitHub returned an unreadable response.") })
    let data = null as T
    if (text.trim()) try { data = JSON.parse(text) as T } catch { throw new GitHubError("GitHub returned an unreadable response.") }
    const links = response.headers.get("link") ?? ""
    const lastPage = /<[^>]*[?&]page=(\d+)[^>]*>;\s*rel="last"/.exec(links)?.[1]
    const result = { data, more: /rel="next"/.test(links), lastPage: lastPage === undefined ? undefined : Number(lastPage) }
    if (reading) {
      if (cache.size >= 128) cache.delete(cache.keys().next().value!)
      cache.set(cacheKey, { response: result, expires: Date.now() + 15_000 })
      const etag = method === "GET" ? response.headers.get("etag") : null
      if (etag) {
        if (etags.size >= 256) etags.delete(etags.keys().next().value!)
        etags.set(cacheKey, { etag, response: result })
      }
    }
    return result
  }
  async function graph<T>(query: string, variables: Record<string, unknown>) {
    const { data } = await request<{ data?: T; errors?: { message?: string }[] }>("/graphql", "POST", { query, variables })
    if (data.errors?.length || !data.data) throw new GitHubError(data.errors?.[0]?.message?.slice(0, 400) ?? "GitHub couldn’t complete this request.")
    return data.data
  }
  /**
   * Reads a PNG, JPEG, GIF, or WebP image up to 10 MB as a data URL. The token goes only to github.com and
   * raw.githubusercontent.com; an upload's redirect to signed storage is followed once, without it.
   */
  async function image(source: string) {
    const fail = (): never => { throw new GitHubError("GitHub didn’t return this image.") }
    const read = (url: URL, signed: boolean) => fetch(url, { redirect: "manual", signal: AbortSignal.timeout(20_000),
      headers: { "User-Agent": "Helios", ...(signed && { Authorization: `Bearer ${token}` }) } })
    const url = new URL(source)
    let response = await read(url, url.hostname === "github.com" || url.hostname === "raw.githubusercontent.com").catch(fail)
    const location = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null
    if (location) {
      const next = new URL(location, url)
      if (next.protocol !== "https:") fail()
      response = await read(next, false).catch(fail)
    }
    if (!response.ok || Number(response.headers.get("content-length") ?? 0) > 10_000_000) fail()
    const bytes = new Uint8Array(await response.arrayBuffer().catch(fail))
    const type = bytes.length <= 10_000_000 ? rasterMimeType(bytes) : undefined
    if (!type) fail()
    return { data: `data:${type};base64,${Buffer.from(bytes).toString("base64")}` }
  }
  return { request, graph, image, get: <T>(path: string) => request<T>(path).then(result => result.data),
    send: <T>(method: string, path: string, body?: unknown) => request<T>(path, method, body).then(result => result.data) }
}

export type GitHubConnection = Awaited<ReturnType<typeof githubConnection>>
