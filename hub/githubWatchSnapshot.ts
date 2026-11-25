import type { GitHubWatchSignal, GitHubWatchSnapshot } from "../src/shared/github.ts"
import { GitHubError, type GitHubConnection } from "./githubTransport.ts"

const snapshotQuery = `query WatchPullRequest($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) { pullRequest(number: $number) {
    headRefOid state mergeable
    comments(last: 40) { nodes { id createdAt body author { login } } }
    reviews(last: 30, states: [APPROVED, CHANGES_REQUESTED, COMMENTED, DISMISSED]) { nodes {
      id submittedAt state body author { login }
    } }
    reviewThreads(last: 20) { nodes { comments(last: 5) { nodes {
      id publishedAt state body author { login }
    } } } }
    statusCheckRollup { contexts(first: 100) { nodes {
      ... on CheckRun { id name status conclusion completedAt }
      ... on StatusContext { id context state createdAt }
    } } }
  } }
}`

type Nodes<T> = { nodes: (T | null)[] | null }
type Discussion = { id: string; body?: string; author?: { login: string }; state?: string; createdAt?: string; submittedAt?: string; publishedAt?: string }
type Check = { id: string; name?: string; context?: string; status?: string; state?: string; conclusion?: string; completedAt?: string; createdAt?: string }
type Pull = { headRefOid: string; state: string; mergeable: string; comments: Nodes<Discussion>; reviews: Nodes<Discussion> | null;
  reviewThreads: Nodes<{ comments: Nodes<Discussion> }>; statusCheckRollup: { contexts: Nodes<Check> } | null }

function nodes<T>(connection?: Nodes<T> | null): T[] {
  return (connection?.nodes ?? []).filter((row): row is T => row != null)
}

function discussion(row: Discussion, event: "comments" | "reviews"): GitHubWatchSignal {
  return { event, id: row.id, at: row.submittedAt ?? row.publishedAt ?? row.createdAt, state: event === "reviews" ? row.state : undefined,
    author: row.author?.login, body: row.body?.slice(0, 1_000) }
}

export async function githubWatchSnapshot(connection: GitHubConnection, repo: string, number: number): Promise<GitHubWatchSnapshot> {
  const [owner, name] = repo.split("/")
  const response = await connection.graph<{ repository?: { pullRequest?: Pull | null } }>(snapshotQuery, { owner, repo: name, number })
  const pull = response.repository?.pullRequest
  if (!pull) throw new GitHubError("not-found", "GitHub could not find this pull request for the saved account.")
  return { head: pull.headRefOid, state: pull.state, conflicts: pull.mergeable === "UNKNOWN" ? null : pull.mergeable === "CONFLICTING",
    signals: [
      ...nodes(pull.comments).map(row => discussion(row, "comments")),
      ...nodes(pull.reviews).map(row => discussion(row, "reviews")),
      ...nodes(pull.reviewThreads).flatMap(thread => nodes(thread.comments).filter(row => row.state === "SUBMITTED").map(row => discussion(row, "comments"))),
      ...nodes(pull.statusCheckRollup?.contexts).map((row): GitHubWatchSignal => ({ event: "checks", id: row.id,
        name: row.name ?? row.context, state: row.conclusion ?? row.state ?? row.status, at: row.completedAt ?? row.createdAt,
        complete: row.status ? row.status === "COMPLETED" : Boolean(row.state && !["PENDING", "EXPECTED"].includes(row.state)) })),
    ] }
}
