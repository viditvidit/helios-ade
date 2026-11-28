import { gitHubReactions, gitHubRefValid, gitHubRepository, type GitHubActivity, type GitHubCommitView, type GitHubFile, type GitHubItemView, type GitHubPage, type GitHubReactionGroup, type GitHubRead, type GitHubRef, type GitHubThread, type GitHubView, type GitHubWrite } from "../src/shared/github.ts"
import { GitHubError, githubConnection, githubRemotes, type GitHubConnection } from "./githubTransport.ts"

type User = { login?: string }
type RemoteItem = {
  node_id?: string; html_url?: string; number: number; title: string; user?: User; state: string; body?: string | null; created_at?: string; labels?: { name: string }[]
  draft?: boolean; merged_at?: string | null; pull_request?: { merged_at?: string | null }
  head?: { ref: string }; base?: { ref: string }; changed_files?: number; additions?: number; deletions?: number; commits?: number
}
type RemoteComment = {
  id: number; node_id?: string; user?: User; body?: string | null; created_at?: string; submitted_at?: string; state?: string; html_url?: string
  path?: string; line?: number | null; original_line?: number; in_reply_to_id?: number
}
type RemoteFile = { filename: string; previous_filename?: string; status: string; additions: number; deletions: number; patch?: string }
type RemoteCommit = { sha: string; author?: User; commit: { message: string; author?: { name?: string; date?: string } }; files?: RemoteFile[] }

const file = (row: RemoteFile): GitHubFile => ({ path: row.filename, previousPath: row.previous_filename, state: row.status,
  additions: row.additions, deletions: row.deletions, patch: row.patch && row.patch.length <= 120_000 ? row.patch : undefined })

/** The newest page of a list, so a long discussion shows its latest activity. */
async function recent<T>(connection: GitHubConnection, path: string) {
  const first = await connection.request<T[]>(`${path}?per_page=100`)
  if (!first.lastPage || first.lastPage <= 1) return first.data
  return connection.get<T[]>(`${path}?per_page=100&page=${first.lastPage}`)
}

const entry = (row: RemoteComment, kind: GitHubActivity["kind"]): GitHubActivity => ({
  id: `${kind}-${row.id}`, kind, author: row.user?.login ?? "GitHub", body: row.body ?? "", at: row.submitted_at ?? row.created_at ?? "",
  state: row.state, url: row.html_url, path: row.path, line: row.line ?? row.original_line, nodeId: row.node_id, commentId: row.id,
})

type ReactionNodes = { nodes: ({ id: string; reactionGroups?: { content: string; viewerHasReacted: boolean; reactors: { totalCount: number } }[] } | null)[] }
type ReviewThreads = { repository: { pullRequest: { reviewThreads: { nodes: {
  id: string; isResolved: boolean; viewerCanResolve: boolean; viewerCanUnresolve: boolean; comments: { nodes: { databaseId: number | null }[] }
}[] } } | null } | null }

// Reactions and thread resolution are only in GraphQL. A failed lookup leaves those controls out rather than blocking the read.
async function reactions(connection: GitHubConnection, ids: string[]) {
  const groups = new Map<string, GitHubReactionGroup[]>()
  for (let start = 0; start < ids.length; start += 100) {
    const result = await connection.graph<ReactionNodes>(`query Reactions($ids: [ID!]!) { nodes(ids: $ids) { ... on Reactable {
      id reactionGroups { content viewerHasReacted reactors { totalCount } } } } }`, { ids: ids.slice(start, start + 100) })
    for (const node of result.nodes) if (node?.reactionGroups) groups.set(node.id, node.reactionGroups
      .filter(group => group.content in gitHubReactions && (group.reactors.totalCount > 0 || group.viewerHasReacted))
      .map(group => ({ content: group.content as GitHubReactionGroup["content"], count: group.reactors.totalCount, viewer: group.viewerHasReacted })))
  }
  return groups
}

async function reviewThreads(connection: GitHubConnection, repo: string, number: number) {
  const [owner, name] = repo.split("/")
  const result = await connection.graph<ReviewThreads>(`query Threads($owner: String!, $name: String!, $number: Int!) {
    repository(owner: $owner, name: $name) { pullRequest(number: $number) { reviewThreads(last: 100) { nodes {
      id isResolved viewerCanResolve viewerCanUnresolve comments(first: 1) { nodes { databaseId } } } } } } }`, { owner, name, number })
  const threads = new Map<number, GitHubThread>()
  for (const thread of result.repository?.pullRequest?.reviewThreads.nodes ?? []) {
    const root = thread.comments.nodes[0]?.databaseId
    if (root) threads.set(root, { id: thread.id, resolved: thread.isResolved, canResolve: thread.viewerCanResolve, canUnresolve: thread.viewerCanUnresolve })
  }
  return threads
}

async function readItem(connection: GitHubConnection, repo: string, number: number): Promise<GitHubItemView> {
  const issuePath = `/repos/${repo}/issues/${number}`
  const issue = await connection.get<RemoteItem>(issuePath)
  const isPull = Boolean(issue.pull_request)
  const pullPath = `/repos/${repo}/pulls/${number}`
  const [pull, comments, reviews, inline, resolution] = await Promise.all([
    isPull ? connection.get<RemoteItem>(pullPath) : undefined,
    recent<RemoteComment>(connection, `${issuePath}/comments`),
    isPull ? recent<RemoteComment>(connection, `${pullPath}/reviews`) : [],
    isPull ? recent<RemoteComment>(connection, `${pullPath}/comments`) : [],
    isPull ? reviewThreads(connection, repo, number).catch(() => undefined) : undefined,
  ])
  const source = pull ?? issue
  const visibleReviews = reviews.filter(row => row.state !== "PENDING" && (row.body || row.state !== "COMMENTED"))
  const ids = [source, ...comments, ...visibleReviews, ...inline].flatMap(row => row.node_id ? [row.node_id] : [])
  const groups = await reactions(connection, ids).catch(() => undefined)
  const withReactions = (activity: GitHubActivity) => ({ ...activity, reactions: activity.nodeId && groups ? groups.get(activity.nodeId) ?? [] : undefined })
  // Replies to a review comment share one thread beneath the comment that opened it.
  const threads = new Map<number, GitHubActivity>()
  const replies: RemoteComment[] = []
  for (const row of inline) {
    if (row.in_reply_to_id) replies.push(row)
    else threads.set(row.id, { ...withReactions(entry(row, "inline")), replies: [], thread: resolution?.get(row.id) })
  }
  const orphans = replies.flatMap(row => {
    const root = threads.get(row.in_reply_to_id!)
    if (root) { root.replies!.push(withReactions(entry(row, "inline"))); return [] }
    return [withReactions(entry(row, "inline"))]
  })
  const activity = [
    ...comments.map(row => withReactions(entry(row, "comment"))),
    ...visibleReviews.map(row => withReactions(entry(row, "review"))),
    ...threads.values(), ...orphans,
  ].sort((a, b) => a.at.localeCompare(b.at))
  return {
    kind: isPull ? "pull" : "issue", repo, number, title: source.title, author: source.user?.login ?? "",
    state: source.merged_at || issue.pull_request?.merged_at ? "merged" : source.state, body: source.body ?? "",
    createdAt: source.created_at ?? "", labels: (issue.labels ?? []).map(label => label.name), activity,
    url: issue.html_url ?? `https://github.com/${repo}/${isPull ? "pull" : "issues"}/${number}`,
    nodeId: source.node_id, reactions: source.node_id && groups ? groups.get(source.node_id) ?? [] : undefined,
    ...(pull?.head && pull.base && { pull: { headRef: pull.head.ref, baseRef: pull.base.ref, draft: Boolean(pull.draft),
      changes: pull.changed_files ?? 0, additions: pull.additions ?? 0, deletions: pull.deletions ?? 0, commits: pull.commits ?? 0 } }),
  }
}

const validBody = (body: unknown): body is string => typeof body === "string" && body.trim().length > 0 && body.length <= 65_536
const validNode = (id: unknown): id is string => typeof id === "string" && /^[\w-]{1,120}$/.test(id)
const validNumber = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0

/** Posts a comment or review reply, toggles a reaction, or resolves a review thread with the checkout computer's GitHub login. */
async function writeGitHub(write: GitHubWrite) {
  const connection = await githubConnection(true)
  switch (write?.kind) {
    case "comment":
      if (!gitHubRepository.test(write.repo) || !validNumber(write.number) || !validBody(write.body)) break
      await connection.send("POST", `/repos/${write.repo}/issues/${write.number}/comments`, { body: write.body })
      return {}
    case "reply":
      if (!gitHubRepository.test(write.repo) || !validNumber(write.number) || !validNumber(write.commentId) || !validBody(write.body)) break
      await connection.send("POST", `/repos/${write.repo}/pulls/${write.number}/comments/${write.commentId}/replies`, { body: write.body })
      return {}
    case "react": {
      if (!validNode(write.subjectId) || !(write.content in gitHubReactions)) break
      const mutation = write.remove ? "removeReaction" : "addReaction"
      await connection.graph(`mutation React($subject: ID!, $content: ReactionContent!) {
        ${mutation}(input: { subjectId: $subject, content: $content }) { clientMutationId } }`, { subject: write.subjectId, content: write.content })
      return {}
    }
    case "resolve": {
      if (!validNode(write.threadId)) break
      const mutation = write.resolved ? "resolveReviewThread" : "unresolveReviewThread"
      await connection.graph(`mutation Resolve($thread: ID!) { ${mutation}(input: { threadId: $thread }) { clientMutationId } }`, { thread: write.threadId })
      return {}
    }
  }
  throw new GitHubError("Choose a valid GitHub change.")
}

async function readCommit(connection: GitHubConnection, repo: string, sha: string): Promise<GitHubCommitView> {
  const row = await connection.get<RemoteCommit>(`/repos/${repo}/commits/${sha}`)
  const [title, ...body] = row.commit.message.split("\n")
  return { kind: "commit", repo, sha: row.sha, title, body: body.join("\n").trim().slice(0, 32_000),
    author: row.author?.login ?? row.commit.author?.name ?? "", at: row.commit.author?.date, files: (row.files ?? []).map(file) }
}

/**
 * Reads one PR, issue, or commit with the GitHub CLI login on the computer that owns the checkout.
 * Shorthand without a repository resolves through the checkout's GitHub remotes.
 */
export async function requestGitHub(directory: string, { read, write, refresh }: { read?: GitHubRead; write?: GitHubWrite; refresh?: unknown }) {
  return write ? writeGitHub(write) : readGitHub(directory, read!, refresh === true)
}

async function readGitHub(directory: string, read: GitHubRead, refresh = false): Promise<GitHubView | GitHubPage<GitHubFile>> {
  if (read?.kind === "files") {
    if (typeof read.repo !== "string" || !gitHubRepository.test(read.repo) || !Number.isSafeInteger(read.number) || read.number < 1 ||
      !Number.isSafeInteger(read.page) || read.page < 1 || read.page > 30) throw new GitHubError("Choose a valid pull request.")
    const connection = await githubConnection(refresh)
    const result = await connection.request<RemoteFile[]>(`/repos/${read.repo}/pulls/${read.number}/files?per_page=100&page=${read.page}`)
    return { rows: result.data.map(file), more: result.more }
  }
  if (read?.kind !== "item" || !gitHubRefValid(read.ref)) throw new GitHubError("Choose a valid GitHub reference.")
  const ref: GitHubRef = read.ref
  let repo = ref.repo
  if (!repo) {
    const remotes = await githubRemotes(directory)
    if (!remotes.length) throw new GitHubError("This checkout has no GitHub remote. Open the full GitHub link instead.")
    if (remotes.length > 1) return { kind: "choose", repos: remotes }
    repo = remotes[0]
  }
  const connection = await githubConnection(refresh)
  return "sha" in ref ? readCommit(connection, repo, ref.sha) : readItem(connection, repo, ref.number)
}
