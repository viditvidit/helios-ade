import type { GitHubMergeMethod, GitHubPullStatus } from "../src/shared/github.ts"
import type { GitHubConnection } from "./githubTransport.ts"

type PullStatusResult = { repository: {
  mergeCommitAllowed: boolean; squashMergeAllowed: boolean; rebaseMergeAllowed: boolean; deleteBranchOnMerge: boolean; viewerPermission: string | null
  pullRequest: {
    id: string; headRefOid: string; mergeable: GitHubPullStatus["mergeable"]; mergeStateStatus: string
    viewerCanDeleteHeadRef: boolean; viewerCanEnableAutoMerge: boolean; viewerCanDisableAutoMerge: boolean
    autoMergeRequest: { mergeMethod: string } | null
  } | null
} | null }

const writers = new Set(["WRITE", "MAINTAIN", "ADMIN"])

/** The merge state, allowed methods, and this login's merge permissions for an open pull request. */
export async function pullStatus(connection: GitHubConnection, repo: string, number: number): Promise<GitHubPullStatus | undefined> {
  const [owner, name] = repo.split("/")
  const result = await connection.graph<PullStatusResult>(`query PullStatus($owner: String!, $name: String!, $number: Int!) {
    repository(owner: $owner, name: $name) { mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed deleteBranchOnMerge viewerPermission
      pullRequest(number: $number) { id headRefOid mergeable mergeStateStatus viewerCanDeleteHeadRef
        viewerCanEnableAutoMerge viewerCanDisableAutoMerge autoMergeRequest { mergeMethod } } } }`, { owner, name, number })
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
    canMerge: writers.has(repository.viewerPermission ?? ""), canDeleteHead: pull.viewerCanDeleteHeadRef, deletesBranch: repository.deleteBranchOnMerge,
    autoMerge: methods.includes(autoMerge as GitHubMergeMethod) ? autoMerge as GitHubMergeMethod : undefined,
    canEnableAutoMerge: pull.viewerCanEnableAutoMerge, canDisableAutoMerge: pull.viewerCanDisableAutoMerge,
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
