import { gitHubRepository, gitHubSha, type GitHubActivity, type GitHubCheck, type GitHubCommit, type GitHubCommitDetail, type GitHubDetail, type GitHubFile, type GitHubFilter, type GitHubKind, type GitHubMergeMethod, type GitHubPage, type GitHubRow } from "../src/shared/github.ts"
import { GitHubError, type GitHubConnection } from "./githubTransport.ts"

type User = { login?: string; id?: number }
type Label = { name: string }
type Ref = { ref: string; sha: string; repo?: { full_name: string } | null }
export type RemoteItem = {
  number: number; title: string; user?: User; state: string; body?: string | null; updated_at?: string; created_at?: string; labels?: Label[]
  draft?: boolean; merged?: boolean; merged_at?: string | null; pull_request?: { merged_at?: string | null }
  assignees?: User[]; id: number; node_id?: string; head?: Ref; base?: Ref; mergeable?: boolean | null
  mergeable_state?: string; changed_files?: number; additions?: number; deletions?: number; commits?: number; requested_reviewers?: User[]; requested_teams?: { slug: string }[]
}
export type RemoteRepo = { id: number; full_name: string; default_branch: string; permissions?: { push?: boolean }; allow_merge_commit?: boolean; allow_squash_merge?: boolean; allow_rebase_merge?: boolean }
type RemoteActivity = { id?: number; node_id?: string; in_reply_to_id?: number; pull_request_review_id?: number; original_line?: number; user?: User; actor?: User; body?: string | null; created_at?: string; submitted_at?: string; state?: string; event?: string; html_url?: string; path?: string; line?: number; source?: { issue?: RemoteItem & { repository_url?: string } } }
type RemoteFile = { filename: string; previous_filename?: string; status: string; additions: number; deletions: number; patch?: string }
type RemoteCommit = { sha: string; author?: User; commit: { message: string; author?: { name?: string; date?: string } } }

function githubFile(file: RemoteFile, viewed?: string): GitHubFile {
  return { path: file.filename, previousPath: file.previous_filename, state: file.status, additions: file.additions, deletions: file.deletions,
    patch: file.patch && file.patch.length <= 120_000 ? file.patch : undefined, viewed }
}

function githubCommitRow(row: RemoteCommit): GitHubCommit {
  return { sha: row.sha, title: row.commit.message.split("\n")[0], author: row.author?.login ?? row.commit.author?.name ?? "", at: row.commit.author?.date }
}

const perPage = 30
const pageQuery = (page: number) => `per_page=${perPage}&page=${page}`
const logins = (users?: User[]) => (users ?? []).flatMap(user => user.login ? [user.login] : [])

async function recent<T>(connection: GitHubConnection, path: string) {
  const first = await connection.request<T[]>(`${path}?${pageQuery(1)}`)
  const page = first.lastPage
  if (!page || !Number.isSafeInteger(page) || page <= 1) return first.data
  const entries = await connection.get<T[]>(`${path}?${pageQuery(page)}`)
  if (page === 2) return [...first.data, ...entries].slice(-perPage)
  const previous = entries.length < perPage ? await connection.get<T[]>(`${path}?${pageQuery(page - 1)}`) : []
  return [...previous, ...entries].slice(-perPage)
}

async function pullOptions(connection: GitHubConnection, repo: string, number: number) {
  const [owner, name] = repo.split("/")
  const result = await connection.graph<{ repository?: { pullRequest?: { isMergeQueueEnabled: boolean } } }>(`query PullOptions($owner: String!, $repo: String!, $number: Int!) {
    repository(owner: $owner, name: $repo) { pullRequest(number: $number) { isMergeQueueEnabled } }
  }`, { owner, repo: name, number })
  return result.repository?.pullRequest?.isMergeQueueEnabled
}

export function githubRow(repo: string, kind: GitHubKind, row: RemoteItem): GitHubRow {
  return { repo, kind, number: row.number, title: row.title, state: row.merged || row.merged_at || row.pull_request?.merged_at ? "merged" : row.state,
    author: row.user?.login ?? "", updatedAt: row.updated_at ?? "", createdAt: row.created_at, draft: row.draft, labels: (row.labels ?? []).map(label => label.name) }
}

type PullInboxStatus = {
  isDraft: boolean; state: string; mergeStateStatus: string; reviewDecision: string | null
  statusCheckRollup: { state: string } | null
  reviewRequests: { nodes: ({ requestedReviewer: { login?: string } | null } | null)[] }
}

async function pullInboxStatuses(connection: GitHubConnection, repo: string, rows: GitHubRow[]) {
  const [owner, name] = repo.split("/")
  const numbers = rows.map(row => row.number).filter(number => Number.isSafeInteger(number) && number > 0 && number <= 2_147_483_647)
  if (!numbers.length) return {}
  const fields = numbers.map(number => `pr${number}: pullRequest(number: ${number}) {
    isDraft state mergeStateStatus reviewDecision statusCheckRollup { state }
    reviewRequests(first: 30) { nodes { requestedReviewer { ... on User { login } } } }
  }`).join("\n")
  const result = await connection.graph<{ repository?: Record<string, PullInboxStatus | null> }>(`query PullInbox($owner: String!, $repo: String!) {
    repository(owner: $owner, name: $repo) { ${fields} }
  }`, { owner, repo: name })
  return result.repository ?? {}
}

function pullReviewStatus(pull: PullInboxStatus): GitHubRow["reviewStatus"] {
  const checks = pull.statusCheckRollup?.state
  if (checks === "ERROR" || checks === "FAILURE" || pull.reviewDecision === "CHANGES_REQUESTED" ||
      pull.mergeStateStatus === "DIRTY" || pull.mergeStateStatus === "BEHIND") return "attention"
  if (pull.mergeStateStatus === "CLEAN" && pull.reviewDecision !== "REVIEW_REQUIRED" && (!checks || checks === "SUCCESS")) return "ready"
  return pull.mergeStateStatus === "UNKNOWN" ? undefined : "progress"
}

export async function githubSearch(connection: GitHubConnection, repo: string, kind: GitHubKind, filter: GitHubFilter, page: number): Promise<GitHubPage<GitHubRow>> {
  const search = filter.query.trim().replace(/["\\]/g, " ")
  const query = [`repo:${repo}`, kind === "issue" ? "is:issue" : "is:pr", filter.state === "all" ? "" : `is:${filter.state}`,
    filter.involvement === "mine" ? `author:${connection.account.login}` : filter.involvement === "assigned" ? `assignee:${connection.account.login}` : filter.involvement === "reviewing" ? `review-requested:${connection.account.login}` : "",
    search ? `"${search}" in:title,body` : ""].filter(Boolean).join(" ")
  const result = await connection.request<{ items: RemoteItem[] }>(`/search/issues?q=${encodeURIComponent(query)}&sort=${filter.sort}&${pageQuery(page)}`)
  const rows = result.data.items.map(row => githubRow(repo, kind, row))
  const more = result.more && page < 33
  if (kind !== "pull" || !rows.length) return { rows, more }
  const statuses = await pullInboxStatuses(connection, repo, rows).catch((): Record<string, PullInboxStatus | null> => ({}))
  const login = connection.account.login.toLowerCase()
  return { rows: rows.map(row => {
    const pull = statuses[`pr${row.number}`]
    return { ...row, reviewRequested: filter.involvement === "reviewing" ||
      pull?.reviewRequests.nodes.some(request => request?.requestedReviewer?.login?.toLowerCase() === login), ...(pull && {
      state: pull.state.toLowerCase(), draft: pull.isDraft, reviewStatus: pullReviewStatus(pull),
    }) }
  }), more }
}

const activityEntry = (entry: RemoteActivity, prefix: "event" | "comment" | "review" | "inline", index: number, editable?: Set<string>): GitHubActivity => ({
  id: `${prefix}-${entry.id ?? index}`, body: entry.body ?? "", author: entry.user?.login ?? entry.actor?.login ?? "GitHub",
  state: entry.state ?? (entry.event?.replaceAll("_", " ").replaceAll("-", " ")), at: entry.submitted_at ?? entry.created_at ?? "",
  ...(prefix !== "event" && entry.id && { comment: { kind: prefix, id: entry.id }, canEdit: Boolean(entry.node_id && editable?.has(entry.node_id)) }),
  replyTo: entry.in_reply_to_id, reviewId: entry.pull_request_review_id, originalLine: entry.original_line, url: entry.html_url, path: entry.path, line: entry.line,
})

// The recent activity page can include a reply whose opening comment is on an older page.
async function includeThreadRoots(connection: GitHubConnection, comments: RemoteActivity[]) {
  const present = new Set(comments.map(comment => comment.id))
  const missing = new Map<number, string>()
  for (const comment of comments) {
    if (comment.node_id && comment.in_reply_to_id && !present.has(comment.in_reply_to_id)) missing.set(comment.in_reply_to_id, comment.node_id)
  }
  if (!missing.size) return comments
  const rootsByReply = new Map([...missing].map(([root, reply]) => [reply, root]))
  const result = await connection.graph<{ nodes: ({ id: string; replyTo?: RemoteActivity | null } | null)[] }>(
    `query ReviewParents($ids: [ID!]!) { nodes(ids: $ids) { id ... on PullRequestReviewComment {
      replyTo { node_id: id body user: author { login } created_at: createdAt html_url: url path line original_line: originalLine }
    } } }`, { ids: [...missing.values()] }
  ).catch(() => undefined)
  return [...comments, ...(result?.nodes ?? []).flatMap(node => {
    const id = node && rootsByReply.get(node.id)
    return node?.replyTo && id ? [{ ...node.replyTo, id }] : []
  })]
}

const viewedFields = `query PullFileViews($owner: String!, $repo: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $repo) { pullRequest(number: $number) { id files(first: 100, after: $after) {
    nodes { path viewerViewedState } pageInfo { hasNextPage endCursor }
  } } }
}`
type FileViews = { repository: { pullRequest: { id: string; files: { nodes: { path: string; viewerViewedState: string }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } } }
export async function githubFileViews(connection: GitHubConnection, repo: string, number: number, limit = 1) {
  const [owner, name] = repo.split("/")
  const seen = new Map<string, string>()
  let after: string | null = null
  let id = ""
  for (let i = 0; i < limit; i++) {
    const result: FileViews = await connection.graph<FileViews>(viewedFields, { owner, repo: name, number, after })
    const pull = result.repository.pullRequest
    id = pull.id
    for (const file of pull.files.nodes ?? []) if (file) seen.set(file.path, file.viewerViewedState)
    if (!pull.files.pageInfo.hasNextPage || !pull.files.pageInfo.endCursor) break
    after = pull.files.pageInfo.endCursor
  }
  return { id, seen }
}

export async function githubDetail(connection: GitHubConnection, repo: RemoteRepo, kind: GitHubKind, number: number): Promise<GitHubDetail> {
  const name = repo.full_name.toLowerCase()
  const endpoint = `/repos/${name}`
  const issuePath = `${endpoint}/issues/${number}`
  const pullPath = `${endpoint}/pulls/${number}`
  const raw = await connection.get<RemoteItem>(kind === "issue" ? issuePath : pullPath, true)
  if (kind === "issue" && raw.pull_request) throw new GitHubError("not-found", "Open this item in Pull requests.")
  const [comments, timeline, labels, reviews, inline, mergeQueue] = await Promise.all([
    recent<RemoteActivity>(connection, `${issuePath}/comments`),
    recent<RemoteActivity>(connection, `${issuePath}/timeline`),
    kind === "issue" ? connection.get<Label[]>(`${endpoint}/labels?per_page=100`) : [],
    kind === "pull" ? recent<RemoteActivity>(connection, `${pullPath}/reviews`) : [],
    kind === "pull" ? recent<RemoteActivity>(connection, `${pullPath}/comments`).then(rows => includeThreadRoots(connection, rows)) : [],
    kind === "pull" ? pullOptions(connection, name, number).catch(() => undefined) : undefined,
  ])
  const linked = new Map<string, GitHubRow>()
  for (const entry of timeline) {
    const source = entry.source?.issue
    if (source?.pull_request && source.repository_url === `https://api.github.com/repos/${repo.full_name}`) linked.set(String(source.number), githubRow(name, "pull", source))
  }
  const ids = [raw, ...comments, ...reviews, ...inline].flatMap(entry => entry.node_id ? [entry.node_id] : [])
  const permissions = ids.length ? await connection.graph<{ nodes: ({ id: string; viewerCanUpdate?: boolean } | null)[] }>(
    "query EditPermissions($ids: [ID!]!) { nodes(ids: $ids) { id ... on Updatable { viewerCanUpdate } } }", { ids }
  ).catch(() => undefined) : undefined
  const editable = new Set(permissions?.nodes.flatMap(node => node?.viewerCanUpdate ? [node.id] : []))
  const activity = [
    ...comments.map((entry, index) => activityEntry(entry, "comment", index, editable)),
    ...timeline.filter(entry => ["closed", "reopened", "merged", "ready_for_review", "review_requested", "assigned", "unassigned", "labeled", "unlabeled", "cross-referenced"].includes(entry.event ?? "")).map((entry, index) => activityEntry(entry, "event", index)),
    ...reviews.filter(entry => entry.state !== "PENDING").map((entry, index) => activityEntry(entry, "review", index, editable)),
    ...inline.map((entry, index) => activityEntry(entry, "inline", index, editable)),
  ].sort((a, b) => a.at.localeCompare(b.at))
  const mergeMethods = [repo.allow_merge_commit && "merge", repo.allow_squash_merge && "squash", repo.allow_rebase_merge && "rebase"].filter(Boolean) as GitHubMergeMethod[]
  return { ...githubRow(name, kind, raw), body: raw.body ?? "", canEdit: Boolean(raw.node_id && editable.has(raw.node_id)),
    editPermissionsUnavailable: ids.length > 0 && !permissions, account: connection.account,
    assignees: logins(raw.assignees), labelsAvailable: labels.map(label => label.name), linked: [...linked.values()], activity,
    defaultBranch: repo.default_branch, canPush: repo.permissions?.push === true,
    ...(raw.head && raw.base && { pull: { head: raw.head.sha, base: raw.base.sha, headRef: raw.head.ref, baseRef: raw.base.ref, headRepo: raw.head.repo?.full_name.toLowerCase(),
      mergeable: raw.mergeable ?? null, mergeState: raw.mergeable_state ?? "unknown", reviewers: logins(raw.requested_reviewers),
      reviewerTeams: raw.requested_teams?.map(team => `${name.split("/")[0]}/${team.slug}`), changes: raw.changed_files ?? 0,
      additions: raw.additions, deletions: raw.deletions, commits: raw.commits ?? 0, mergeMethods, mergeQueue, viewedSupported: Boolean(raw.node_id) } }),
  }
}

export async function githubHead(connection: GitHubConnection, path: string, head: string, base?: string) {
  if (!gitHubSha.test(head) || (base !== undefined && !gitHubSha.test(base))) throw new GitHubError("bad-input", "Choose a valid pull request revision.")
  const pull = await connection.get<RemoteItem>(path, true)
  if (pull.head?.sha !== head || (base !== undefined && pull.base?.sha !== base)) throw new GitHubError("changed", "The pull request changed. Load the new commits before continuing.")
  return pull
}

export async function githubFiles(connection: GitHubConnection, repo: string, number: number, page: number, head: string, base: string): Promise<GitHubPage<GitHubFile>> {
  const path = `/repos/${repo}/pulls/${number}`
  await githubHead(connection, path, head, base)
  const [files, viewed] = await Promise.all([
    connection.request<RemoteFile[]>(`${path}/files?${pageQuery(page)}`, "GET", undefined, true),
    githubFileViews(connection, repo, number, Math.ceil(page * perPage / 100)).catch(() => undefined),
  ])
  await githubHead(connection, path, head, base)
  return { rows: files.data.map(file => githubFile(file, viewed?.seen.get(file.filename))), more: files.more }
}

export async function githubCommits(connection: GitHubConnection, path: string, page: number, head: string, base: string): Promise<GitHubPage<GitHubCommit>> {
  await githubHead(connection, path, head, base)
  const result = await connection.request<RemoteCommit[]>(`${path}/commits?${pageQuery(page)}`, "GET", undefined, true)
  await githubHead(connection, path, head, base)
  return { rows: result.data.map(githubCommitRow), more: result.more }
}

export async function githubCommit(connection: GitHubConnection, repo: string, number: number | undefined, sha: string, page: number): Promise<GitHubCommitDetail> {
  if (typeof sha !== "string" || !/^[a-f0-9]{7,40}$/.test(sha)) throw new GitHubError("bad-input", "Choose a valid GitHub commit hash.")
  const read = (name: string) => connection.request<RemoteCommit & { stats?: { additions: number; deletions: number }; files?: RemoteFile[] }>(
    `/repos/${name}/commits/${sha}?${pageQuery(page)}`)
  const result = await read(repo).catch(async error => {
    if (!number || !(error instanceof GitHubError) || error.code !== "not-found") throw error
    const pull = await connection.get<RemoteItem>(`/repos/${repo}/pulls/${number}`)
    const fork = pull.head?.repo?.full_name.toLowerCase()
    if (!fork || fork === repo || !gitHubRepository.test(fork)) throw error
    return read(fork)
  })
  if (!gitHubSha.test(result.data.sha) || !result.data.sha.startsWith(sha)) throw new GitHubError("not-found", "Could not resolve this commit. Use its full commit hash.")
  const commit = githubCommitRow(result.data)
  return { ...commit, body: result.data.commit.message.slice(commit.title.length).trim().slice(0, 32_000),
    additions: result.data.stats?.additions, deletions: result.data.stats?.deletions,
    files: { rows: (result.data.files ?? []).map(file => githubFile(file)), more: result.more } }
}
export async function githubChecks(connection: GitHubConnection, endpoint: string, number: number, head: string): Promise<GitHubCheck[]> {
  // Check suites come from the head repository for a fork PR.
  const pull = await githubHead(connection, `${endpoint}/pulls/${number}`, head)
  const headPath = pull.head?.repo?.full_name ? `/repos/${pull.head.repo.full_name}/commits/${head}` : `${endpoint}/commits/${head}`
  const [runs, status] = await Promise.all([
    connection.get<{ check_runs: { id: number; name: string; status: string; conclusion?: string; html_url?: string }[] }>(`${headPath}/check-runs?per_page=100`),
    connection.get<{ statuses: { id: number; context: string; state: string; target_url?: string }[] }>(`${headPath}/status?per_page=100`),
  ])
  return [...runs.check_runs.map(run => ({ id: `check-${run.id}`, name: run.name, state: run.conclusion || run.status, url: run.html_url })),
    ...status.statuses.map(item => ({ id: `status-${item.id}`, name: item.context, state: item.state, url: item.target_url }))]
}
