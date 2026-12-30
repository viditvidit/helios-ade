/** A PR, issue, or commit named in chat. A reply may omit the repository, which the checkout's remotes supply. */
export type GitHubRef = { repo?: string; number: number; anchor?: string } | { repo?: string; sha: string }

/** The checkout whose GitHub CLI account reads the reference. */
export type GitHubRoute = { projectId: string; threadId: string; hostId: string; directory: string }

export type GitHubRead =
  | { kind: "item"; ref: GitHubRef }
  | { kind: "files"; repo: string; number: number; page: number }
  | { kind: "pulse"; repo: string; number: number }
  | { kind: "watch"; repo: string; number: number }
  | { kind: "image"; url: string }

/** An image from a description or comment as a raster data URL, read with the checkout computer's GitHub login. */
export type GitHubImage = { data: string }

/**
 * The address to read for an image GitHub hosts, or nothing for other hosts. Repository files read from
 * raw.githubusercontent.com; uploads read from their github.com address, which redirects to signed storage.
 */
export function gitHubImageSource(value: string) {
  let url: URL
  try { url = new URL(value) } catch { return }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return
  if (url.hostname === "github.com") {
    const file = /^\/([^/]+\/[^/]+)\/(?:raw|blob)\/(.+)$/.exec(url.pathname)
    if (file) return gitHubRepository.test(file[1]) ? `https://raw.githubusercontent.com/${file[1]}/${file[2]}` : undefined
    return /^\/(?:user-attachments|[^/]+\/[^/]+)\/assets\/[\w./-]+$/.test(url.pathname) ? url.origin + url.pathname : undefined
  }
  if (["raw.githubusercontent.com", "user-images.githubusercontent.com", "private-user-images.githubusercontent.com"].includes(url.hostname)) return url.href
}

/** What a PR watch looks at: the checks on the head commit, merge conflicts, and feedback from others. */
export type GitHubPulse = {
  state: "open" | "closed" | "merged"; sha: string; own: boolean; conflict: boolean; pending: number; failing: string[]
  feedback: { id: string; author: string; body: string; path?: string; line?: number; url?: string }[]
}
/** A chat's watch on one pull request, kept by the coordinating hub. */
export type GitHubWatch = { state: "watching" | "paused"; note?: string; wakes: number }

export const gitHubReactions = { THUMBS_UP: "👍", THUMBS_DOWN: "👎", LAUGH: "😄", HOORAY: "🎉", CONFUSED: "😕", HEART: "❤️", ROCKET: "🚀", EYES: "👀" } as const
export type GitHubReaction = keyof typeof gitHubReactions
export type GitHubReactionGroup = { content: GitHubReaction; count: number; viewer: boolean }

/** Lightweight GitHub writes from the reader. Reactions, thread resolution, and edits are idempotent; comments are not. */
export type GitHubWrite =
  | { kind: "comment"; repo: string; number: number; body: string }
  | { kind: "reply"; repo: string; number: number; commentId: number; body: string }
  /** Replaces the text of the item's description, or of the comment, line comment, or review `commentId` names. */
  | { kind: "edit"; repo: string; number: number; target: "item" | "comment" | "inline" | "review"; commentId?: number; body: string }
  | { kind: "title"; repo: string; number: number; title: string }
  /** Deletes a conversation comment or a line comment. */
  | { kind: "delete"; repo: string; target: "comment" | "inline"; commentId: number }
  | { kind: "react"; subjectId: string; content: GitHubReaction; remove: boolean }
  | { kind: "resolve"; threadId: string; resolved: boolean }
  | { kind: "watch"; repo: string; number: number; enabled: boolean }
  /** Merges at `sha`, so GitHub refuses a branch that moved since the read. */
  | { kind: "merge"; repo: string; number: number; method: GitHubMergeMethod; sha: string; deleteBranch: boolean }
  | { kind: "autoMerge"; pullId: string; method?: GitHubMergeMethod; enabled: boolean }
  | { kind: "draft"; pullId: string; draft: boolean }
  /** Submits a review of the whole pull request. Like comments, reviews are not idempotent. */
  | { kind: "review"; repo: string; number: number; event: "APPROVE" | "REQUEST_CHANGES" | "COMMENT"; body: string }
  /** Closes or reopens an issue or pull request. */
  | { kind: "state"; repo: string; number: number; open: boolean }
  /** Merges the base branch into the head, refused if the head moved past `sha`. */
  | { kind: "updateBranch"; repo: string; number: number; sha: string }
  /** Re-runs the failed jobs of one Actions workflow run. */
  | { kind: "rerun"; repo: string; runId: number }

export type GitHubMergeMethod = "merge" | "squash" | "rebase"
export const gitHubMergeMethods: Record<GitHubMergeMethod, string> = { merge: "Create a merge commit", squash: "Squash and merge", rebase: "Rebase and merge" }

/** What a pull request's merge controls need, read for this login. `mergeState` is GitHub's merge state status, such as CLEAN or BEHIND. */
export type GitHubPullStatus = {
  id: string; headSha: string; mergeable: "MERGEABLE" | "CONFLICTING" | "UNKNOWN"; mergeState: string
  methods: GitHubMergeMethod[]; canMerge: boolean; canDeleteHead: boolean; deletesBranch: boolean; canUpdateBranch: boolean
  autoMerge?: GitHubMergeMethod; canEnableAutoMerge: boolean; canDisableAutoMerge: boolean
  /** Checks and commit statuses on the head commit. `runId` names the Actions workflow run that can re-run a failed check. */
  checks: GitHubCheck[]
}
export type GitHubCheck = { name: string; state: "success" | "failure" | "pending" | "neutral"; url?: string; runId?: number }

export type GitHubRequest = GitHubRoute & ({ read: GitHubRead; write?: never } | { write: GitHubWrite; read?: never }) & { refresh?: boolean }

/** `color` is GitHub's six-digit hex without `#`, or empty when GitHub sent none. */
export type GitHubLabel = { name: string; color: string }
export type GitHubThread = { id: string; resolved: boolean; canResolve: boolean; canUnresolve: boolean }
/** `commit` rows carry the commit title in `body`. `event` rows carry a short phrase such as "merged this pull request" in `body` and the event name in `state`. */
export type GitHubActivity = {
  id: string; kind: "comment" | "review" | "inline" | "commit" | "event"; author: string; body: string; at: string; state?: string; url?: string
  sha?: string; additions?: number; deletions?: number; path?: string; line?: number; diffHunk?: string; replies?: GitHubActivity[]
  /** GraphQL subject for reactions and the REST id for review replies, edits, and deletion. `canEdit` and `canDelete` are GitHub's answers for this login. */
  nodeId?: string; commentId?: number; reactions?: GitHubReactionGroup[]; thread?: GitHubThread; canEdit?: boolean; canDelete?: boolean
}
export type GitHubFile = { path: string; previousPath?: string; state: string; additions: number; deletions: number; patch?: string }
export type GitHubPage<T> = { rows: T[]; more: boolean }

export type GitHubItemView = {
  kind: "issue" | "pull"; repo: string; number: number; title: string; state: string; author: string; body: string
  createdAt: string; labels: GitHubLabel[]; activity: GitHubActivity[]; url: string
  nodeId?: string; reactions?: GitHubReactionGroup[]; canEdit?: boolean
  pull?: { headRef: string; baseRef: string; draft: boolean; changes: number; additions: number; deletions: number; commits: number; status?: GitHubPullStatus }
}
export type GitHubItemStatus = "open" | "closed" | "merged" | "draft"

export function gitHubItemStatus(view: GitHubItemView): GitHubItemStatus | undefined {
  if (view.state === "open") return view.pull?.draft ? "draft" : "open"
  if (view.state === "closed" || view.state === "merged") return view.state
}
export type GitHubCommitView = {
  kind: "commit"; repo: string; sha: string; title: string; body: string; author: string; at?: string; files: GitHubFile[]
}
/** A shorthand reference whose checkout has several GitHub remotes. */
export type GitHubChoice = { kind: "choose"; repos: string[] }
export type GitHubView = GitHubItemView | GitHubCommitView | GitHubChoice

export const gitHubRepository = /^[a-z\d](?:[a-z\d-]{0,38})\/[a-z\d_.-]{1,100}$/i

export function gitHubRefFromUrl(value: string): GitHubRef | undefined {
  const item = /^https:\/\/github\.com\/([^/#?]+\/[^/#?]+)\/(?:issues|pull)\/([1-9]\d*)(?:\/(?:files|checks|commits)\/?)?(#[-\w]+)?\/?$/i.exec(value)
  if (item && gitHubRepository.test(item[1]) && Number.isSafeInteger(Number(item[2]))) {
    return { repo: item[1].toLowerCase(), number: Number(item[2]), ...(item[3] && { anchor: item[3] }) }
  }
  const commit = /^https:\/\/github\.com\/([^/#?]+\/[^/#?]+)\/(?:pull\/\d+\/)?commits?\/([a-f\d]{7,40})\/?$/i.exec(value)
  if (commit && gitHubRepository.test(commit[1])) return { repo: commit[1].toLowerCase(), sha: commit[2].toLowerCase() }
}

// `owner/repo#42`, `PR #42`, `pull request #42`, or `issue #42` in agent prose.
export const gitHubShorthand = /(?<![\w./@-])(?:([a-z\d-]+\/[\w.-]+)#([1-9]\d{0,9})\b|(?:PR|pull request|issue)\s+#([1-9]\d{0,9})\b)/gi

export function gitHubShorthandRef(match: RegExpMatchArray): GitHubRef | undefined {
  const [, repo, qualified, typed] = match
  if (repo && !gitHubRepository.test(repo)) return
  return { ...(repo && { repo: repo.toLowerCase() }), number: Number(qualified ?? typed) }
}

/** GitHub references a reply links, in order: full URLs, and shorthand when `shorthand` is set. */
export function gitHubRefsInText(text: string, shorthand: boolean) {
  const refs = [...text.matchAll(/https:\/\/github\.com\/[^\s)<>\]"'`]+/g)].flatMap(match => {
    const ref = gitHubRefFromUrl(match[0].replace(/[.,;:!?]+$/, ""))
    return ref ? [ref] : []
  })
  if (shorthand) for (const match of text.matchAll(gitHubShorthand)) {
    const ref = gitHubShorthandRef(match)
    if (ref) refs.push(ref)
  }
  return refs
}

export function gitHubRefUrl(ref: GitHubRef, kind?: GitHubItemView["kind"]) {
  if (!ref.repo) return
  if ("sha" in ref) return `https://github.com/${ref.repo}/commit/${ref.sha}`
  return `https://github.com/${ref.repo}/${kind === "pull" ? "pull" : "issues"}/${ref.number}${ref.anchor ?? ""}`
}

export function gitHubRefLabel(ref: GitHubRef) {
  return "sha" in ref ? ref.sha.slice(0, 7) : `#${ref.number}`
}

export function sameGitHubRef(a: GitHubRef, b: GitHubRef) {
  return a.repo === b.repo && ("sha" in a ? "sha" in b && a.sha === b.sha : !("sha" in b) && a.number === b.number)
}

export function gitHubRefValid(value: unknown): value is GitHubRef {
  const ref = value as Record<string, unknown> | null
  if (!ref || typeof ref !== "object" || (ref.repo !== undefined && (typeof ref.repo !== "string" || !gitHubRepository.test(ref.repo)))) return false
  if ("sha" in ref) return typeof ref.sha === "string" && /^[a-f\d]{7,40}$/.test(ref.sha)
  return Number.isSafeInteger(ref.number) && Number(ref.number) > 0 &&
    (ref.anchor === undefined || typeof ref.anchor === "string" && /^#[-\w]{1,120}$/.test(ref.anchor))
}
