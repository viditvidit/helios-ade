import { gitHubImageSource, gitHubReactions, gitHubRefValid, gitHubRepository, type GitHubActivity, type GitHubImage, type GitHubPulse, type GitHubCommitView, type GitHubFile, type GitHubItemView, type GitHubLabel, type GitHubPage, type GitHubReactionGroup, type GitHubRead, type GitHubRef, type GitHubThread, type GitHubView, type GitHubWrite } from "../src/shared/github.ts"
import { GitHubError, githubConnection, githubRemotes, type GitHubConnection } from "./githubTransport.ts"
import { deleteMergedBranch, pullStatus } from "./githubPull.ts"

type User = { login?: string }
type RemoteItem = {
  node_id?: string; html_url?: string; number: number; title: string; user?: User; state: string; body?: string | null; created_at?: string; labels?: ({ name: string; color?: string } | string)[]
  draft?: boolean; merged_at?: string | null; pull_request?: { merged_at?: string | null }
  head?: { ref: string }; base?: { ref: string }; changed_files?: number; additions?: number; deletions?: number; commits?: number
}
type RemoteComment = {
  id: number; node_id?: string; user?: User; body?: string | null; created_at?: string; submitted_at?: string; state?: string; html_url?: string
  path?: string; line?: number | null; original_line?: number; in_reply_to_id?: number; diff_hunk?: string
}
type RemoteFile = { filename: string; previous_filename?: string; status: string; additions: number; deletions: number; patch?: string }
type RemoteCommit = { sha: string; html_url?: string; author?: User; commit: { message: string; author?: { name?: string; date?: string }; committer?: { date?: string } }; files?: RemoteFile[] }
type RemoteEvent = {
  id?: number; event?: string; actor?: User; created_at?: string; label?: { name: string }; requested_reviewer?: User; requested_team?: { name?: string; slug?: string }
  rename?: { from: string; to: string }
}

const file = (row: RemoteFile): GitHubFile => ({ path: row.filename, previousPath: row.previous_filename, state: row.status,
  additions: row.additions, deletions: row.deletions, patch: row.patch && row.patch.length <= 120_000 ? row.patch : undefined })

/** The newest page of a list, so a long discussion shows its latest activity. */
async function recent<T>(connection: GitHubConnection, path: string) {
  const first = await connection.request<T[]>(`${path}?per_page=100`)
  if (!first.lastPage || first.lastPage <= 1) return first.data
  return connection.get<T[]>(`${path}?per_page=100&page=${first.lastPage}`)
}

const label = (row: NonNullable<RemoteItem["labels"]>[number]): GitHubLabel =>
  typeof row === "string" ? { name: row, color: "" } : { name: row.name, color: /^[0-9a-f]{6}$/i.test(row.color ?? "") ? row.color!.toLowerCase() : "" }

const commitEntry = (row: RemoteCommit): GitHubActivity => ({
  id: `commit-${row.sha}`, kind: "commit", author: row.author?.login ?? row.commit.author?.name ?? "", sha: row.sha, url: row.html_url,
  body: row.commit.message.split("\n")[0], at: row.commit.committer?.date ?? row.commit.author?.date ?? "",
})

/** The state changes GitHub shows between comments. Anything else on the timeline is left out. */
function eventPhrase(row: RemoteEvent): string | undefined {
  switch (row.event) {
    case "merged": return "merged this pull request"
    case "closed": return "closed this"
    case "reopened": return "reopened this"
    case "ready_for_review": return "marked this pull request as ready for review"
    case "convert_to_draft": return "marked this pull request as a draft"
    case "head_ref_force_pushed": return "force-pushed the branch"
    case "head_ref_deleted": return "deleted the branch"
    case "labeled": return row.label ? `added the ${row.label.name} label` : undefined
    case "unlabeled": return row.label ? `removed the ${row.label.name} label` : undefined
    case "review_requested": {
      const who = row.requested_reviewer?.login ?? row.requested_team?.name ?? row.requested_team?.slug
      return who ? `requested a review from ${who}` : undefined
    }
    case "renamed": return row.rename ? `changed the title from “${row.rename.from}” to “${row.rename.to}”` : undefined
  }
}

function eventEntries(rows: RemoteEvent[], merged: boolean): GitHubActivity[] {
  return rows.flatMap((row, index) => {
    // A merged pull request also lists a close event, which GitHub does not show.
    const body = merged && row.event === "closed" ? undefined : eventPhrase(row)
    return body && row.created_at ? [{ id: `event-${row.id ?? index}`, kind: "event" as const, author: row.actor?.login ?? "GitHub", body, at: row.created_at, state: row.event }] : []
  })
}

const entry = (row: RemoteComment, kind: GitHubActivity["kind"]): GitHubActivity => ({
  id: `${kind}-${row.id}`, kind, author: row.user?.login ?? "GitHub", body: row.body ?? "", at: row.submitted_at ?? row.created_at ?? "",
  state: row.state, url: row.html_url, path: row.path, line: row.line ?? row.original_line, nodeId: row.node_id, commentId: row.id,
  diffHunk: kind === "inline" && row.diff_hunk && row.diff_hunk.length <= 120_000 ? row.diff_hunk : undefined,
})

type ReactionNodes = { nodes: ({ id: string; viewerCanUpdate?: boolean; viewerCanDelete?: boolean; reactionGroups?: { content: string; viewerHasReacted: boolean; reactors: { totalCount: number } }[] } | null)[] }
type ReviewThreads = { repository: { pullRequest: { reviewThreads: { nodes: {
  id: string; isResolved: boolean; viewerCanResolve: boolean; viewerCanUnresolve: boolean; comments: { nodes: { databaseId: number | null }[] }
}[] } } | null } | null }

// Reactions, edit and delete permission, and thread resolution are only in GraphQL. A failed lookup leaves those controls out rather than blocking the read.
async function reactions(connection: GitHubConnection, ids: string[]) {
  const groups = new Map<string, GitHubReactionGroup[]>()
  const editable = new Set<string>()
  const deletable = new Set<string>()
  for (let start = 0; start < ids.length; start += 100) {
    const result = await connection.graph<ReactionNodes>(`query Reactions($ids: [ID!]!) { nodes(ids: $ids) { id
      ... on Updatable { viewerCanUpdate } ... on Deletable { viewerCanDelete } ... on Reactable { reactionGroups { content viewerHasReacted reactors { totalCount } } } } }`, { ids: ids.slice(start, start + 100) })
    for (const node of result.nodes) {
      if (node?.viewerCanUpdate) editable.add(node.id)
      if (node?.viewerCanDelete) deletable.add(node.id)
      if (node?.reactionGroups) groups.set(node.id, node.reactionGroups
        .filter(group => group.content in gitHubReactions && (group.reactors.totalCount > 0 || group.viewerHasReacted))
        .map(group => ({ content: group.content as GitHubReactionGroup["content"], count: group.reactors.totalCount, viewer: group.viewerHasReacted })))
    }
  }
  return { groups, editable, deletable }
}

type CommitStats = { repository: { pullRequest: { commits: { nodes: { commit: { oid: string; additions: number; deletions: number } }[] } } | null } | null }

// The REST commit list has no line counts, so one GraphQL query supplies them for the Commits accordion.
async function commitStats(connection: GitHubConnection, repo: string, number: number) {
  const [owner, name] = repo.split("/")
  const result = await connection.graph<CommitStats>(`query CommitStats($owner: String!, $name: String!, $number: Int!) {
    repository(owner: $owner, name: $name) { pullRequest(number: $number) { commits(last: 100) { nodes { commit { oid additions deletions } } } } } }`, { owner, name, number })
  return new Map((result.repository?.pullRequest?.commits.nodes ?? []).map(({ commit }) => [commit.oid, commit]))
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
  const [pull, comments, reviews, inline, resolution, commits, stats, timeline, status] = await Promise.all([
    isPull ? connection.get<RemoteItem>(pullPath) : undefined,
    recent<RemoteComment>(connection, `${issuePath}/comments`),
    isPull ? recent<RemoteComment>(connection, `${pullPath}/reviews`) : [],
    isPull ? recent<RemoteComment>(connection, `${pullPath}/comments`) : [],
    isPull ? reviewThreads(connection, repo, number).catch(() => undefined) : undefined,
    // Commits and state changes make the conversation read like GitHub's. If either list fails, the comments still open.
    isPull ? recent<RemoteCommit>(connection, `${pullPath}/commits`).catch(() => []) : [],
    isPull ? commitStats(connection, repo, number).catch(() => undefined) : undefined,
    recent<RemoteEvent>(connection, `${issuePath}/timeline`).catch(() => []),
    // Merge controls are left out when this read fails, as reactions are.
    isPull && issue.state === "open" ? pullStatus(connection, repo, number).catch(() => undefined) : undefined,
  ])
  const source = pull ?? issue
  const visibleReviews = reviews.filter(row => row.state !== "PENDING" && (row.body || row.state !== "COMMENTED"))
  const ids = [source, ...comments, ...visibleReviews, ...inline].flatMap(row => row.node_id ? [row.node_id] : [])
  const details = await reactions(connection, ids).catch(() => undefined)
  const groups = details?.groups
  const canEdit = (id?: string) => Boolean(id && details?.editable.has(id))
  const withReactions = (activity: GitHubActivity) => ({ ...activity, reactions: activity.nodeId && groups ? groups.get(activity.nodeId) ?? [] : undefined, canEdit: canEdit(activity.nodeId),
    canDelete: Boolean(activity.nodeId && details?.deletable.has(activity.nodeId)) })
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
    ...commits.map(row => ({ ...commitEntry(row), additions: stats?.get(row.sha)?.additions, deletions: stats?.get(row.sha)?.deletions })), ...eventEntries(timeline, Boolean(pull?.merged_at ?? issue.pull_request?.merged_at)),
  ].sort((a, b) => a.at.localeCompare(b.at))
  return {
    kind: isPull ? "pull" : "issue", repo, number, title: source.title, author: source.user?.login ?? "",
    state: source.merged_at || issue.pull_request?.merged_at ? "merged" : source.state, body: source.body ?? "",
    createdAt: source.created_at ?? "", labels: (issue.labels ?? []).map(label), activity,
    url: issue.html_url ?? `https://github.com/${repo}/${isPull ? "pull" : "issues"}/${number}`,
    nodeId: source.node_id, reactions: source.node_id && groups ? groups.get(source.node_id) ?? [] : undefined, canEdit: canEdit(source.node_id),
    ...(pull?.head && pull.base && { pull: { headRef: pull.head.ref, baseRef: pull.base.ref, draft: Boolean(pull.draft),
      changes: pull.changed_files ?? 0, additions: pull.additions ?? 0, deletions: pull.deletions ?? 0, commits: pull.commits ?? 0, status } }),
  }
}

type RemotePull = RemoteItem & { mergeable_state?: string; head?: { ref: string; sha: string } }

/** The state a PR watch acts on. Reads are conditional, so an unchanged pull request is cheap to check. */
async function readPulse(connection: GitHubConnection, repo: string, number: number): Promise<GitHubPulse> {
  const pullPath = `/repos/${repo}/pulls/${number}`
  const pull = await connection.get<RemotePull>(pullPath)
  const sha = pull.head?.sha ?? ""
  const [viewer, checks, inline, reviews, comments] = await Promise.all([
    connection.get<User>("/user"),
    connection.get<{ check_runs: { name: string; status: string; conclusion: string | null }[] }>(`/repos/${repo}/commits/${sha}/check-runs?per_page=100`),
    recent<RemoteComment>(connection, `${pullPath}/comments`),
    recent<RemoteComment>(connection, `${pullPath}/reviews`),
    recent<RemoteComment>(connection, `/repos/${repo}/issues/${number}/comments`),
  ])
  const me = viewer.login?.toLowerCase()
  const others = (kind: string, rows: RemoteComment[]) => rows.filter(row => row.user?.login?.toLowerCase() !== me && row.state !== "PENDING" &&
    (row.body?.trim() || row.state === "CHANGES_REQUESTED")).map(row => ({
    id: `${kind}-${row.id}`, author: row.user?.login ?? "GitHub", body: row.body ?? "", url: row.html_url,
    ...(row.path && { path: row.path }), ...((row.line ?? row.original_line) != null && { line: (row.line ?? row.original_line)! }),
  }))
  return {
    state: pull.merged_at ? "merged" : pull.state === "closed" ? "closed" : "open", sha,
    own: pull.user?.login?.toLowerCase() === me, conflict: pull.mergeable_state === "dirty",
    pending: checks.check_runs.filter(run => run.status !== "completed").length,
    failing: [...new Set(checks.check_runs.filter(run => run.conclusion === "failure" || run.conclusion === "timed_out" || run.conclusion === "startup_failure").map(run => run.name))].sort(),
    feedback: [...others("inline", inline), ...others("review", reviews), ...others("comment", comments)],
  }
}

const validBody = (body: unknown): body is string => typeof body === "string" && body.trim().length > 0 && body.length <= 65_536
const validNode = (id: unknown): id is string => typeof id === "string" && /^[\w=+/-]{1,120}$/.test(id)
const validNumber = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0

const mergeMethods = new Set(["merge", "squash", "rebase"])

/** Posts a comment or review reply, edits text, toggles a reaction, resolves a review thread, or merges with the checkout computer's GitHub login. */
async function writeGitHub(write: GitHubWrite) {
  const connection = await githubConnection(true)
  switch (write?.kind) {
    case "merge": {
      if (!gitHubRepository.test(write.repo) || !validNumber(write.number) || !mergeMethods.has(write.method) || !/^[a-f\d]{40}$/.test(write.sha)) break
      await connection.send("PUT", `/repos/${write.repo}/pulls/${write.number}/merge`, { merge_method: write.method, sha: write.sha })
      return { note: write.deleteBranch === true ? await deleteMergedBranch(connection, write.repo, write.number) : undefined }
    }
    case "title":
      if (!gitHubRepository.test(write.repo) || !validNumber(write.number) || typeof write.title !== "string" || !write.title.trim() || write.title.length > 1_024) break
      await connection.send("PATCH", `/repos/${write.repo}/issues/${write.number}`, { title: write.title.trim() })
      return {}
    case "delete":
      if (!gitHubRepository.test(write.repo) || !validNumber(write.commentId) || (write.target !== "comment" && write.target !== "inline")) break
      await connection.send("DELETE", `/repos/${write.repo}/${write.target === "comment" ? "issues" : "pulls"}/comments/${write.commentId}`)
      return {}
    case "review":
      if (!gitHubRepository.test(write.repo) || !validNumber(write.number) || !["APPROVE", "REQUEST_CHANGES", "COMMENT"].includes(write.event) ||
        typeof write.body !== "string" || write.body.length > 65_536 || (write.event !== "APPROVE" && !validBody(write.body))) break
      await connection.send("POST", `/repos/${write.repo}/pulls/${write.number}/reviews`, { event: write.event, ...(write.body.trim() && { body: write.body }) })
      return {}
    case "draft": {
      if (!validNode(write.pullId)) break
      const mutation = write.draft === true ? "convertPullRequestToDraft" : "markPullRequestReadyForReview"
      await connection.graph(`mutation Draft($id: ID!) { ${mutation}(input: { pullRequestId: $id }) { clientMutationId } }`, { id: write.pullId })
      return {}
    }
    case "state":
      if (!gitHubRepository.test(write.repo) || !validNumber(write.number)) break
      await connection.send("PATCH", `/repos/${write.repo}/issues/${write.number}`, { state: write.open === true ? "open" : "closed" })
      return {}
    case "updateBranch":
      if (!gitHubRepository.test(write.repo) || !validNumber(write.number) || !/^[a-f\d]{40}$/.test(write.sha)) break
      await connection.send("PUT", `/repos/${write.repo}/pulls/${write.number}/update-branch`, { expected_head_sha: write.sha })
      return {}
    case "rerun":
      if (!gitHubRepository.test(write.repo) || !validNumber(write.runId)) break
      await connection.send("POST", `/repos/${write.repo}/actions/runs/${write.runId}/rerun-failed-jobs`)
      return {}
    case "autoMerge": {
      if (!validNode(write.pullId) || (write.enabled && !mergeMethods.has(write.method!))) break
      if (write.enabled) await connection.graph(`mutation AutoMerge($id: ID!, $method: PullRequestMergeMethod!) {
        enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: $method }) { clientMutationId } }`, { id: write.pullId, method: write.method!.toUpperCase() })
      else await connection.graph(`mutation AutoMerge($id: ID!) { disablePullRequestAutoMerge(input: { pullRequestId: $id }) { clientMutationId } }`, { id: write.pullId })
      return {}
    }
    case "edit": {
      if (!gitHubRepository.test(write.repo) || !validNumber(write.number) || typeof write.body !== "string" || write.body.length > 65_536) break
      const item = `/repos/${write.repo}/issues/${write.number}`
      // A description can be cleared; a comment or review keeps some text, as on GitHub.
      if (write.target === "item") await connection.send("PATCH", item, { body: write.body })
      else if (!validBody(write.body) || !validNumber(write.commentId)) break
      else if (write.target === "comment") await connection.send("PATCH", `/repos/${write.repo}/issues/comments/${write.commentId}`, { body: write.body })
      else if (write.target === "inline") await connection.send("PATCH", `/repos/${write.repo}/pulls/comments/${write.commentId}`, { body: write.body })
      else if (write.target === "review") await connection.send("PUT", `/repos/${write.repo}/pulls/${write.number}/reviews/${write.commentId}`, { body: write.body })
      else break
      return {}
    }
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

async function readGitHub(directory: string, read: GitHubRead, refresh = false): Promise<GitHubView | GitHubPage<GitHubFile> | GitHubPulse | GitHubImage> {
  if (read?.kind === "image") {
    const source = typeof read.url === "string" && read.url.length <= 2_048 ? gitHubImageSource(read.url) : undefined
    if (!source) throw new GitHubError("Choose an image GitHub hosts.")
    return (await githubConnection(refresh)).image(source)
  }
  if (read?.kind === "files") {
    if (typeof read.repo !== "string" || !gitHubRepository.test(read.repo) || !Number.isSafeInteger(read.number) || read.number < 1 ||
      !Number.isSafeInteger(read.page) || read.page < 1 || read.page > 30) throw new GitHubError("Choose a valid pull request.")
    const connection = await githubConnection(refresh)
    const result = await connection.request<RemoteFile[]>(`/repos/${read.repo}/pulls/${read.number}/files?per_page=100&page=${read.page}`)
    return { rows: result.data.map(file), more: result.more }
  }
  if (read?.kind === "pulse") {
    if (typeof read.repo !== "string" || !gitHubRepository.test(read.repo) || !Number.isSafeInteger(read.number) || read.number < 1) throw new GitHubError("Choose a valid pull request.")
    return readPulse(await githubConnection(refresh), read.repo, read.number)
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
