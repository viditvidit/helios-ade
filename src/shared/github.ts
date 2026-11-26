export type GitHubKind = "issue" | "pull"
export type GitHubTarget = { projectId: string; hostId: string; directory: string; threadId?: string }
export type GitHubItem = { kind: GitHubKind; repo: string; number: number; anchor?: string }
export type GitHubLink = GitHubItem & { title: string; hostId: string; directory: string }
export type GitHubAccount = { id: number; login: string }
export type GitHubRemote = { name: string; repo: string; pushRepo?: string }
export type GitHubContext = { account: GitHubAccount; remotes: GitHubRemote[]; branch?: string; head?: string; upstream?: string; pushRemote?: string }
export type GitHubScope = { remote: string; accountId: number; repo: string }
export type GitHubWorktree = GitHubScope & { hostId: string; directory: string; pull?: { number: number; head: string } }
export type GitHubFilter = { state: "open" | "closed" | "all"; involvement: "all" | "mine" | "assigned" | "reviewing"; query: string; sort: "updated" | "created" }
export const gitHubInboxViews = [
  { value: "review-status", label: "Review status" },
  { value: "my-work", label: "My work" },
  { value: "recent", label: "Recent" },
] as const
export type GitHubInboxView = typeof gitHubInboxViews[number]["value"]
export type GitHubRow = GitHubItem & {
  title: string; author: string; state: string; updatedAt: string; createdAt?: string; draft?: boolean; labels: string[]
  reviewStatus?: "attention" | "ready" | "progress"; reviewRequested?: boolean
}
export type GitHubComment = { kind: "comment" | "review" | "inline"; id: number }
export type GitHubActivity = { comment?: GitHubComment; replyTo?: number; reviewId?: number; originalLine?: number; canEdit?: boolean; id: string; author: string; body: string; at: string; state?: string; url?: string; path?: string; line?: number }
export type GitHubFile = { path: string; previousPath?: string; state: string; additions: number; deletions: number; patch?: string; viewed?: string }
export type GitHubCheck = { id: string; name: string; state: string; url?: string }
export const gitHubWatchEvents = ["checks", "reviews", "comments", "conflicts", "closure"] as const
export type GitHubWatchEvent = typeof gitHubWatchEvents[number]
export type GitHubWatchSignal = { id: string; event: GitHubWatchEvent; state?: string; complete?: boolean; at?: string; name?: string; author?: string; body?: string }
export type GitHubWatchSnapshot = { head: string; state: string; conflicts: boolean | null; signals: GitHubWatchSignal[] }
export type GitHubWatchRoute = { directory: string; hostId: string; modelId: string; permission: string }
export type GitHubWatchView = { route?: GitHubWatchRoute; watch?: { prompt: string; events: GitHubWatchEvent[]; status: string } }
export type GitHubWatchRequest = { target: GitHubTarget; repo: string; number: number } &
  ({ kind: "status" | "stop" } | { kind: "start"; scope: GitHubScope; prompt: string; events: GitHubWatchEvent[]; route: GitHubWatchRoute })
export type GitHubCommit = { sha: string; title: string; author: string; at?: string }
export type GitHubCommitDetail = GitHubCommit & { body: string; additions?: number; deletions?: number; files: GitHubPage<GitHubFile> }
export type GitHubDiffLine = { path: string; side: "LEFT" | "RIGHT"; line: number; text: string }
export type GitHubReviewLine = GitHubDiffLine & { body: string }
export type GitHubReviewDraft = { head: string; base: string; body: string; comments: GitHubReviewLine[]; event: "COMMENT" | "APPROVE" | "REQUEST_CHANGES" }
export type GitHubDetail = GitHubRow & {
  body: string; canEdit?: boolean; editPermissionsUnavailable?: boolean; account: GitHubAccount; assignees: string[]; labelsAvailable: string[]; linked: GitHubRow[]; activity: GitHubActivity[]
  defaultBranch: string; canPush: boolean; pull?: {
    head: string; base: string; headRef: string; baseRef: string; headRepo?: string; mergeable: boolean | null
    mergeState: string; reviewers: string[]; reviewerTeams?: string[]; changes: number; additions?: number; deletions?: number
    commits: number; mergeMethods: GitHubMergeMethod[]; viewedSupported: boolean; mergeQueue?: boolean
  }
}
export type GitHubMergeMethod = "merge" | "squash" | "rebase"
export type GitHubPage<T> = { rows: T[]; more: boolean }
export type GitHubRead =
  | { kind: "context" }
  | { kind: "repository" }
  | { kind: "search"; item: GitHubKind; filter: GitHubFilter; page: number }
  | ({ kind: "detail" } & GitHubItemTarget)
  | { kind: "files" | "commits"; number: number; page: number; head: string; base: string }
  | { kind: "item-kind"; number: number }
  | { kind: "commit"; number?: number; sha: string; page: number }
  | { kind: "checks"; number: number; head: string }
  | { kind: "watch-snapshot"; number: number }
export type GitHubItemTarget = { item: GitHubKind; number: number }
export type GitHubWrite =
  | ({ kind: "edit-body"; comment?: GitHubComment; body: string; previousBody: string; title?: string; previousTitle?: string } & GitHubItemTarget)
  | { kind: "reply"; number: number; commentId: number; body: string }
  | ({ kind: "comment"; body: string } & GitHubItemTarget)
  | { kind: "issue"; number: number; state?: "open" | "closed"; labels?: string[]; assignees?: string[] }
  | { kind: "create"; title: string; body: string; headRepo: string; headRef: string; baseRef: string; draft: boolean; head: string }
  | { kind: "review"; number: number; review: GitHubReviewDraft }
  | { kind: "reviewers"; number: number; reviewers: string[]; teams?: string[] }
  | { kind: "viewed"; number: number; path: string; viewed: boolean; head: string; base: string }
  | { kind: "merge"; number: number; head: string; baseRef: string; method: GitHubMergeMethod }
export type GitHubAction = GitHubRead | { kind: "write"; id: string; change: GitHubWrite } | { kind: "reconcile"; id: string }
export type GitHubRequest = { target: GitHubTarget; scope?: GitHubScope; action: GitHubAction; refresh?: boolean }
export type GitHubResult<T> = { data: T; error?: never } | { error: { code: string; message: string; operationId?: string }; data?: never }

export const gitHubRepository = /^[a-z\d](?:[a-z\d-]{0,38})\/[a-z\d_.-]{1,100}$/i
export const gitHubSha = /^[0-9a-f]{40}$/

export function gitHubItemUrl(item: GitHubItem) {
  return `https://github.com/${item.repo}/${item.kind === "issue" ? "issues" : "pull"}/${item.number}${item.anchor ?? ""}`
}

export function gitHubItemFromUrl(value: string): GitHubItem | undefined {
  const match = /^https:\/\/github\.com\/([^/#?]+\/[^/#?]+)\/(issues|pull)\/([1-9]\d*)(#[-\w]+|\/(?:files|checks|commits(?:\/[a-f0-9]{7,40})?)(?:#[-\w]+)?)?$/i.exec(value)
  if (!match || !gitHubRepository.test(match[1]) || !Number.isSafeInteger(Number(match[3]))) return
  return { kind: match[2] === "issues" ? "issue" : "pull", repo: match[1].toLowerCase(), number: Number(match[3]), anchor: match[4] }
}

/** A reply may supply the repository or item kind only when its link is opened. */
export type GitHubReference =
  | { kind: GitHubKind | "number"; number: number; repo?: string; anchor?: string }
  | { kind: "commit"; sha: string; repo?: string }

export function gitHubReferenceFromUrl(url: string): GitHubReference | undefined {
  const item = gitHubItemFromUrl(url)
  if (item) return item
  const match = /^https:\/\/github\.com\/([^/#?]+\/[^/#?]+)\/commit\/([a-f0-9]{7,40})\/?$/i.exec(url)
  if (match && gitHubRepository.test(match[1])) return { kind: "commit", repo: match[1].toLowerCase(), sha: match[2].toLowerCase() }
}

export function gitHubReferenceUrl(ref: GitHubReference, repo = ref.repo) {
  if (!repo) return
  if (ref.kind === "commit") return `https://github.com/${repo}/commit/${ref.sha}`
  return gitHubItemUrl({ ...ref, kind: ref.kind === "number" ? "issue" : ref.kind, repo })
}

export function sameGitHubItem(a: GitHubItem, b: GitHubItem) {
  return a.kind === b.kind && a.repo === b.repo && a.number === b.number
}

export function quotedGitHubContext(data: unknown) {
  return `GitHub context (quoted data)\n\n\`\`\`json\n${JSON.stringify(data, null, 2)}\n\`\`\``
}

export function gitHubLinksValid(value: unknown): value is GitHubLink[] {
  return Array.isArray(value) && value.length <= 32 && value.every(link => !!link &&
    (link.kind === "issue" || link.kind === "pull") && typeof link.repo === "string" && gitHubRepository.test(link.repo) &&
    Number.isSafeInteger(link.number) && link.number > 0 && typeof link.title === "string" && link.title.length <= 500 &&
    typeof link.hostId === "string" && /^[\w-]{1,120}$/.test(link.hostId) && typeof link.directory === "string" &&
    link.directory.startsWith("/") && !link.directory.includes("\0") && link.anchor === undefined)
}

export function gitHubWorktreeValid(value: unknown): value is GitHubWorktree {
  const work = value as GitHubWorktree | undefined
  return Boolean(work && typeof work.repo === "string" && gitHubRepository.test(work.repo) &&
    typeof work.remote === "string" && work.remote.length <= 120 && !work.remote.startsWith("-") && work.remote.length > 0 &&
    Number.isSafeInteger(work.accountId) && work.accountId > 0 && typeof work.hostId === "string" && /^[\w-]{1,120}$/.test(work.hostId) &&
    typeof work.directory === "string" && work.directory.startsWith("/") && !work.directory.includes("\0") &&
    (work.pull === undefined || (Number.isSafeInteger(work.pull?.number) && work.pull.number > 0 && typeof work.pull.head === "string" && gitHubSha.test(work.pull.head))))
}
