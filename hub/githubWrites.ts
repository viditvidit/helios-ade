import { gitHubRepository, gitHubSha, type GitHubKind, type GitHubWrite } from "../src/shared/github.ts"
import { projectRelativePath } from "../src/shared/projectReference.ts"
import { githubHead, githubRow, type RemoteItem, type RemoteRepo } from "./githubReads.ts"
import { githubCheckout, GitHubError, type GitHubConnection } from "./githubTransport.ts"

export function githubNumber(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) throw new GitHubError("bad-input", "Choose a valid GitHub item.")
  return value
}

export function githubKind(value: unknown): GitHubKind {
  if (value !== "issue" && value !== "pull") throw new GitHubError("bad-input", "Choose Issues or Pull requests.")
  return value
}

function text(value: unknown, max: number, required = true) {
  if (typeof value !== "string" || value.length > max || (required && !value.trim())) throw new GitHubError("bad-input", "Enter valid GitHub text within the field limit.")
  return value.trim()
}

function selections(values: unknown, valid: (name: string) => boolean) {
  if (!Array.isArray(values) || values.length > 50 || values.some(value => typeof value !== "string" || !valid(value))) throw new GitHubError("bad-input", "Enter valid GitHub labels or account names.")
  return [...new Set(values as string[])]
}

const login = (value: string) => /^[a-z\d](?:[a-z\d-]{0,38})$/i.test(value)
const ref = (value: unknown) => {
  const name = text(value, 250)
  if (name.startsWith("-") || /[\x00-\x20~^:?*\[\\]|\.\.|@\{|\/\/|(?:^|\/)\.|\.lock(?:\/|$)|\/$/.test(name)) throw new GitHubError("bad-input", "Choose a valid Git branch.")
  return name
}

export function githubWriteKey(change: GitHubWrite) {
  if (change.kind === "create") return `create:${text(change.headRepo, 140)}:${ref(change.headRef)}:${ref(change.baseRef)}`
  return `${change.kind === "issue" || ("item" in change && change.item === "issue") ? "issue" : "pull"}:${githubNumber(change.number)}`
}

export async function writeGitHub(connection: GitHubConnection, directory: string, repo: RemoteRepo, change: GitHubWrite) {
  const name = repo.full_name.toLowerCase()
  const endpoint = `/repos/${name}`
  const send = async <T>(path: string, method: string, body: unknown) => (await connection.request<T>(path, method, body)).data
  if (change.kind === "create") {
    const title = text(change.title, 256)
    const body = text(change.body, 32_000, false)
    const headRepo = text(change.headRepo, 140).toLowerCase()
    const headRef = ref(change.headRef), baseRef = ref(change.baseRef)
    if (!gitHubRepository.test(headRepo) || typeof change.draft !== "boolean" || !gitHubSha.test(change.head)) throw new GitHubError("bad-input", "Choose a valid pull request source and target.")
    const checkout = await githubCheckout(directory)
    if (checkout.head !== change.head || !checkout.branch || !checkout.remotes.some(remote => remote.pushRepo === headRepo)) throw new GitHubError("changed", "The checkout changed. Reload its branch before creating a pull request.")
    const published = await connection.get<{ object: { sha: string } }>(`/repos/${headRepo}/git/ref/heads/${headRef.split("/").map(encodeURIComponent).join("/")}`, true)
    if (published.object?.sha !== change.head) throw new GitHubError("changed", "Push the displayed commit to the chosen source branch first.")
    const [headOwner, headName] = headRepo.split("/")
    const head = headRepo === name ? headRef : `${headOwner}:${headRef}`
    const query = new URLSearchParams({ state: "open", head: `${headOwner}:${headRef}`, base: baseRef, per_page: "30" })
    const open = await connection.get<RemoteItem[]>(`${endpoint}/pulls?${query}`, true)
    const existing = open.find(pr => pr.head?.repo?.full_name.toLowerCase() === headRepo && pr.head.ref === headRef)
    const result = existing ?? await send<RemoteItem>(`${endpoint}/pulls`, "POST", { title, body, head, base: baseRef, draft: change.draft, ...(headRepo !== name && { head_repo: headName }) })
    return { item: githubRow(name, "pull", result) }
  }

  const number = githubNumber(change.number)
  const issue = `${endpoint}/issues/${number}`
  const pull = `${endpoint}/pulls/${number}`
  if (change.kind === "edit-body" || change.kind === "reply") {
    const itemKind = change.kind === "reply" ? "pull" : githubKind(change.item)
    const itemPath = itemKind === "pull" ? pull : issue
    const comment = change.kind === "reply" ? { kind: "inline", id: change.commentId } : change.comment
    let path = itemPath
    if (comment) {
      const id = githubNumber(comment.id)
      if (comment.kind === "comment") path = `${endpoint}/issues/comments/${id}`
      else if (comment.kind === "inline" && itemKind === "pull") path = `${endpoint}/pulls/comments/${id}`
      else if (comment.kind === "review" && itemKind === "pull") path = `${pull}/reviews/${id}`
      else throw new GitHubError("bad-input", "Choose a comment on this GitHub item.")
    }
    const current = await connection.get<{ body?: string | null; title?: string; issue_url?: string; pull_request_url?: string; in_reply_to_id?: number; pull_request?: unknown }>(path, true)
    if (comment?.kind === "comment" && current.issue_url?.toLowerCase() !== `https://api.github.com${issue}` ||
      comment?.kind === "inline" && current.pull_request_url?.toLowerCase() !== `https://api.github.com${pull}` ||
      !comment && itemKind === "issue" && current.pull_request) throw new GitHubError("changed", "Reload the item and choose its comment again.")
    const body = change.body
    if (typeof body !== "string" || body.length > 65_536 || (comment && !body.trim())) throw new GitHubError("bad-input", "Enter valid Markdown within the field limit.")
    if (change.kind === "reply") {
      const root = githubNumber(current.in_reply_to_id ?? change.commentId)
      await send(`${pull}/comments/${root}/replies`, "POST", { body })
    } else {
      if ((current.body ?? "") !== change.previousBody || (change.title !== undefined && current.title !== change.previousTitle)) {
        throw new GitHubError("changed", "This text changed on GitHub. Copy your draft, cancel the edit, and reopen the latest version.")
      }
      const title = !comment && change.title !== undefined ? text(change.title, 256) : undefined
      await send(path, comment?.kind === "review" ? "PUT" : "PATCH", { body, title })
    }
  } else if (change.kind === "comment") {
    await connection.get(githubKind(change.item) === "pull" ? pull : issue, true)
    await send(`${issue}/comments`, "POST", { body: text(change.body, 65_536) })
  } else if (change.kind === "issue") {
    const item = await connection.get<RemoteItem>(issue, true)
    if (item.pull_request) throw new GitHubError("bad-input", "Open this item in Pull requests.")
    if (change.state !== undefined && !["open", "closed"].includes(change.state)) throw new GitHubError("bad-input", "Choose Open or Closed.")
    await send(issue, "PATCH", { state: change.state,
      labels: change.labels === undefined ? undefined : selections(change.labels, value => value.length > 0 && value.length <= 50),
      assignees: change.assignees === undefined ? undefined : selections(change.assignees, login) })
  } else if (change.kind === "reviewers") {
    const reviewers = selections(change.reviewers, login)
    const owner = name.split("/")[0]
    const teams = selections(change.teams ?? [], team => {
      const [organization, slug, extra] = team.split("/")
      return organization.toLowerCase() === owner && slug !== undefined && /^[a-z\d][a-z\d_-]{0,99}$/i.test(slug) && extra === undefined
    }).map(team => team.split("/")[1])
    if (!reviewers.length && !teams.length) throw new GitHubError("bad-input", "Enter a GitHub username or a team in this repository’s organization.")
    await send(`${pull}/requested_reviewers`, "POST", { reviewers, ...(teams.length && { team_reviewers: teams }) })
  } else if (change.kind === "review") {
    const review = change.review
    if (!review || !["COMMENT", "APPROVE", "REQUEST_CHANGES"].includes(review.event) || !Array.isArray(review.comments) || review.comments.length > 40) throw new GitHubError("bad-input", "Enter a valid pull request review.")
    const body = text(review.body, 32_000, review.event === "REQUEST_CHANGES" || review.event === "COMMENT" && !review.comments.length)
    const comments = review.comments.map(comment => {
      if (!comment || typeof comment.path !== "string" || !projectRelativePath(comment.path) || !["LEFT", "RIGHT"].includes(comment.side)) throw new GitHubError("bad-input", "Choose a valid diff line.")
      return { path: comment.path, side: comment.side, line: githubNumber(comment.line), body: text(comment.body, 8_000) }
    })
    await githubHead(connection, pull, review.head, review.base)
    await send(`${pull}/reviews`, "POST", { commit_id: review.head, event: review.event, body: body || (review.event === "COMMENT" ? "Inline comments" : undefined), comments })
  } else if (change.kind === "viewed") {
    if (typeof change.path !== "string" || !projectRelativePath(change.path) || typeof change.viewed !== "boolean") throw new GitHubError("bad-input", "Choose a valid changed file.")
    const item = await githubHead(connection, pull, change.head, change.base)
    if (!item.node_id) throw new GitHubError("forbidden", "GitHub’s file viewed state is unavailable.")
    const mutation = change.viewed ? "markPullRequestFileAsViewed" : "unmarkPullRequestFileAsViewed"
    await connection.graph(`mutation FileViewed($id: ID!, $path: String!) { ${mutation}(input: {pullRequestId: $id, path: $path}) { clientMutationId } }`, { id: item.node_id, path: change.path }, true)
  } else if (change.kind === "merge") {
    const item = await githubHead(connection, pull, change.head)
    if (item.base?.ref !== change.baseRef) throw new GitHubError("changed", "The target branch changed. Review it before confirming the merge.")
    const methods = { merge: repo.allow_merge_commit, squash: repo.allow_squash_merge, rebase: repo.allow_rebase_merge }
    if (item.state !== "open" || item.draft || item.mergeable !== true || !Object.hasOwn(methods, change.method) || !methods[change.method]) throw new GitHubError("forbidden", "GitHub cannot merge this pull request with the chosen method. Check its status on GitHub.")
    const result = await send<{ merged: boolean; message?: string }>(`${pull}/merge`, "PUT", { sha: change.head, merge_method: change.method })
    if (!result.merged) throw new GitHubError("forbidden", result.message ?? "GitHub did not merge this pull request.")
  } else throw new GitHubError("bad-input", "Unknown GitHub action.")
  return { item: undefined }
}
