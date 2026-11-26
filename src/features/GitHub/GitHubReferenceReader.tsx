import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { WebLink } from "@/components/WebLink"
import { gitHubReferenceUrl, type GitHubContext, type GitHubItem, type GitHubKind, type GitHubReference, type GitHubTarget } from "@/shared/github"
import { GitHubCommitReader } from "./GitHubCommits"
import { GitHubErrorMessage, GitHubSelect } from "./GitHubControls"
import { useGitHubRead, type GitHubGateway } from "./githubClient"
import type { GitHubInboxRoute } from "./githubInboxData"

export function GitHubReferenceReader({ reference, origin, linkedRepo, routes, discovering, revision, retry, gateway, open }: {
  reference: GitHubReference; origin?: GitHubTarget; linkedRepo?: string; routes: GitHubInboxRoute[]; discovering: boolean
  revision: number; retry: () => void; gateway: GitHubGateway; open: (item: GitHubItem, target: GitHubTarget) => void
}) {
  const context = useGitHubRead<GitHubContext>(gateway, origin && { target: origin, action: { kind: "context" } }, revision)
  const repos = [...new Set(context.value?.remotes.map(remote => remote.repo))]
  const [chosen, setChosen] = useState<string>()
  const namedRepo = reference.repo ?? linkedRepo
  const repo = namedRepo ?? chosen ?? (repos.length === 1 ? repos[0] : undefined)
  const remote = context.value?.remotes.find(option => option.repo === repo)
  // Discover another checkout only after the originating computer confirms this is a different repository.
  const discover = !origin || Boolean(namedRepo && !remote && (context.value || context.issue?.code === "no-remote"))
  const route = discover && !discovering ? routes.find(route => route.scope.repo === repo) : undefined
  const target = remote ? origin : route?.target
  const scope = remote && context.value ? { remote: remote.name, repo: remote.repo, accountId: context.value.account.id } : route?.scope
  const lookup = useGitHubRead<GitHubKind>(gateway, reference.kind === "number" && target && scope ?
    { target, scope, action: { kind: "item-kind", number: reference.number } } : undefined, revision)
  const kind = reference.kind === "number" ? lookup.value : reference.kind
  useEffect(() => {
    if (target && repo && reference.kind !== "commit" && (kind === "issue" || kind === "pull")) {
      open({ kind, repo, number: reference.number, anchor: reference.anchor }, target)
    }
  }, [reference, target, repo, kind, open])

  if (target && scope && reference.kind === "commit") return <div className="min-h-0 flex-1 overflow-auto overscroll-contain p-4">
    <GitHubCommitReader gateway={gateway} target={target} scope={scope} sha={reference.sha} revision={revision} />
  </div>
  if (!repo && repos.length > 1) return <div className="max-w-sm p-4">
    <GitHubSelect label="Choose the repository for this reference" value={chosen ?? ""} options={repos.map(repo => [repo, repo])} onChange={setChosen} />
  </div>
  const issue = (!discover && context.issue) || lookup.issue
  if (!issue && (context.loading || discover && discovering || target)) return <p role="status" className="p-4 text-sm text-muted-foreground">Opening GitHub reference…</p>
  const url = gitHubReferenceUrl(reference, repo)
  return <div className="space-y-2 p-4 text-sm">
    <GitHubErrorMessage>{issue?.message || (repo ? `Connect a checkout with the ${repo} remote to open this reference.` : "Connect a checkout with a GitHub remote to open this reference.")}</GitHubErrorMessage>
    <div className="flex items-center gap-3">
      <Button size="xs" variant="outline" onClick={retry}>Retry</Button>
      {url && <WebLink href={url} external>Open on GitHub</WebLink>}
    </div>
  </div>
}
