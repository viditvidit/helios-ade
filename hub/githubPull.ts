import type { GitHubCheck, GitHubMergeMethod, GitHubPullStatus } from "../src/shared/github.ts"
import type { GitHubConnection } from "./githubTransport.ts"

type PullStatusResult = { repository: {
  mergeCommitAllowed: boolean; squashMergeAllowed: boolean; rebaseMergeAllowed: boolean; deleteBranchOnMerge: boolean; viewerPermission: string | null
  pullRequest: {
    id: string; headRefOid: string; mergeable: GitHubPullStatus["mergeable"]; mergeStateStatus: string
    viewerCanDeleteHeadRef: boolean; viewerCanUpdateBranch: boolean; viewerCanEnableAutoMerge: boolean; viewerCanDisableAutoMerge: boolean
    autoMergeRequest: { mergeMethod: string } | null
    commits: { nodes: { commit: { statusCheckRollup: { contexts: { nodes: (CheckRun | StatusContext | null)[] } } | null } }[] }
  } | null
} | null }

type CheckRun = { __typename: "CheckRun"; name: string; status: string; conclusion: string | null; detailsUrl: string | null; checkSuite: { workflowRun: { databaseId: number } | null } | null }
type StatusContext = { __typename: "StatusContext"; context: string; state: string; targetUrl: string | null }

const writers = new Set(["WRITE", "MAINTAIN", "ADMIN"])
const failed = new Set(["FAILURE", "TIMED_OUT", "STARTUP_FAILURE", "ACTION_REQUIRED", "CANCELLED", "ERROR"])
const httpsUrl = (url: string | null) => url && /^https:\/\//.test(url) ? url : undefined

function check(node: CheckRun | StatusContext): GitHubCheck {
  if (node.__typename === "StatusContext") return { name: node.context, url: httpsUrl(node.targetUrl),
    state: node.state === "SUCCESS" ? "success" : failed.has(node.state) ? "failure" : "pending" }
  const state = node.status !== "COMPLETED" ? "pending" : node.conclusion === "SUCCESS" ? "success" : failed.has(node.conclusion ?? "") ? "failure" : "neutral"
  return { name: node.name, state, url: httpsUrl(node.detailsUrl), runId: node.checkSuite?.workflowRun?.databaseId }
}

/** The merge state, allowed methods, and this login's merge permissions for an open pull request. */
export async function pullStatus(connection: GitHubConnection, repo: string, number: number): Promise<GitHubPullStatus | undefined> {
  const [owner, name] = repo.split("/")
  const result = await connection.graph<PullStatusResult>(`query PullStatus($owner: String!, $name: String!, $number: Int!) {
    repository(owner: $owner, name: $name) { mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed deleteBranchOnMerge viewerPermission
      pullRequest(number: $number) { id headRefOid mergeable mergeStateStatus viewerCanDeleteHeadRef viewerCanUpdateBranch
        viewerCanEnableAutoMerge viewerCanDisableAutoMerge autoMergeRequest { mergeMethod }
        commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { nodes { __typename
          ... on CheckRun { name status conclusion detailsUrl checkSuite { workflowRun { databaseId } } }
          ... on StatusContext { context state targetUrl } } } } } } } } } }`, { owner, name, number })
  const repository = result.repository
  const pull = repository?.pullRequest
  if (!repository || !pull) return
  const methods: GitHubMergeMethod[] = [
    ...repository.mergeCommitAllowed ? ["merge" as const] : [], ...repository.squashMergeAllowed ? ["squash" as const] : [],
    ...repository.rebaseMergeAllowed ? ["rebase" as const] : [],
  ]
  const autoMerge = pull.autoMergeRequest?.mergeMethod.toLowerCase()
  return {
    id: pull.id, headSha: pull.headRefOid, mergeable: pull.mergeable, mergeState: pull.mergeStateStatus, methods,
    canMerge: writers.has(repository.viewerPermission ?? ""), canDeleteHead: pull.viewerCanDeleteHeadRef, deletesBranch: repository.deleteBranchOnMerge, canUpdateBranch: pull.viewerCanUpdateBranch,
    autoMerge: methods.includes(autoMerge as GitHubMergeMethod) ? autoMerge as GitHubMergeMethod : undefined,
    canEnableAutoMerge: pull.viewerCanEnableAutoMerge, canDisableAutoMerge: pull.viewerCanDisableAutoMerge,
    checks: (pull.commits.nodes[0]?.commit.statusCheckRollup?.contexts.nodes ?? []).flatMap(node => node ? [check(node)] : []),
  }
}

/** Deletes a merged pull request's head branch when it lives in the same repository. Returns a note when the branch stays. */
export async function deleteMergedBranch(connection: GitHubConnection, repo: string, number: number) {
  try {
    const pull = await connection.get<{ head?: { ref: string; repo?: { full_name?: string } | null } }>(`/repos/${repo}/pulls/${number}`)
    if (!pull.head || pull.head.repo?.full_name?.toLowerCase() !== repo) return "Merged. The branch belongs to another repository, so it stays."
    await connection.send("DELETE", `/repos/${repo}/git/refs/heads/${pull.head.ref.split("/").map(encodeURIComponent).join("/")}`)
  } catch {
    return "Merged, but GitHub kept the branch."
  }
}
