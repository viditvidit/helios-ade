import { useState } from "react"
import { Button } from "@/components/ui/button"
import { WebLink } from "@/components/WebLink"
import { usePreferences } from "@/shared/PreferencesProvider"
import type { GitHubContext, GitHubLink, GitHubRow, GitHubScope, GitHubTarget } from "@/shared/github"
import { GitHubErrorMessage, GitHubInput, GitHubSelect, GitHubText } from "./GitHubControls"
import { callGitHub, useGitHubRead, type GitHubGateway } from "./githubClient"
import { useGitHubWrite } from "./useGitHubWrite"

export type PushGitHubBranch = (target: GitHubTarget, remote: string, repo: string, branch: string, head: string, destination: string) => Promise<void>

export function GitHubCreate({ gateway, scope, target, context, issue, push, link, open, reload }: {
  gateway: GitHubGateway; scope: GitHubScope; target: GitHubTarget; context: GitHubContext; push?: PushGitHubBranch
  issue?: GitHubLink; link?: (item: GitHubLink) => void; open: (item: GitHubRow) => void; reload: () => void
}) {
  const [title, setTitle] = useState(() => issue?.title.slice(0, 256) ?? context.branch?.split("/").at(-1)?.replaceAll("-", " ") ?? "")
  const [body, setBody] = useState(() => issue ? `Closes #${issue.number}` : "")
  const { preferences } = usePreferences()
  const [draft, setDraft] = useState(preferences.gitDraftPullRequests)
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")
  const [base, setBase] = useState<string>()
  const [source, setSource] = useState(() => context.remotes.find(remote => remote.name === context.pushRemote && remote.pushRepo)?.name ?? context.remotes.find(remote => remote.pushRepo)?.name ?? "")
  const [headRef, setHeadRef] = useState<string>()
  const [pushing, setPushing] = useState(false)
  const [inspected, setInspected] = useState(false)
  const [checking, setChecking] = useState(false)
  const repository = useGitHubRead<{ defaultBranch: string }>(gateway, { target, scope, action: { kind: "repository" } })
  const feedback = useGitHubWrite(gateway, target, scope, "create", reload)
  const headRepo = context.remotes.find(remote => remote.name === source)?.pushRepo
  const head = context.head, branch = context.branch
  const sourceRef = headRef ?? (context.upstream?.startsWith(`${source}/`) ? context.upstream.slice(source.length + 1) : branch) ?? ""
  const baseRef = base ?? repository.value?.defaultBranch ?? ""
  const disabled = feedback.busy || Boolean(feedback.pending) || pushing
  async function publish() {
    if (!head || !headRepo || !sourceRef || !title.trim() || !baseRef || disabled) return
    const result = await feedback.write<{ item: GitHubRow }>({ kind: "create", title, body, head, headRepo, headRef: sourceRef, baseRef, draft })
    if (!result?.item) return
    if (link) {
      try { link({ ...result.item, hostId: target.hostId, directory: target.directory }) }
      catch (error) { setError(error instanceof Error ? error.message : String(error)); return }
    }
    open(result.item)
  }
  async function pushBranch() {
    if (!push || !head || !headRepo || !branch || !sourceRef || disabled) return
    setPushing(true); setMessage(""); setError("")
    try { await push(target, source, headRepo, branch, head, sourceRef); setMessage(`Pushed ${sourceRef}.`); reload() }
    catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setPushing(false) }
  }
  async function refreshConnection() {
    setChecking(true); setInspected(false); setError("")
    try { await callGitHub<GitHubContext>(gateway, target, { kind: "context" }); reload(); setInspected(true) }
    catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setChecking(false) }
  }
  return <section aria-label="Create pull request" className="max-w-2xl space-y-4 p-4">
    <h2 className="text-lg font-semibold">Create pull request</h2>
    <p className="text-sm text-muted-foreground">Commit changes in the Git menu. Publish the source branch before creating the pull request.</p>
    <form className="space-y-4" onSubmit={event => { event.preventDefault(); void publish() }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <GitHubSelect label="Source remote" value={source} disabled={disabled}
          options={context.remotes.filter(remote => remote.pushRepo).map(remote => [remote.name, `${remote.name} · ${remote.pushRepo}`])}
          onChange={remote => { setSource(remote); setHeadRef(undefined) }} />
        <GitHubInput label="Source branch" value={sourceRef} disabled={disabled} onChange={event => setHeadRef(event.target.value)} maxLength={250} />
        <GitHubInput label={`Target branch · ${scope.repo}`} value={baseRef} disabled={disabled} onChange={event => setBase(event.target.value)} maxLength={250} />
      </div>
      <GitHubInput label="Title" value={title} maxLength={256} onChange={event => setTitle(event.target.value)} />
      <GitHubText label="Description" value={body} maxLength={32_000} onChange={event => setBody(event.target.value)} />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft} onChange={event => setDraft(event.target.checked)} />Create as draft</label>
      {!branch && <p className="text-sm text-muted-foreground">Switch to a branch before publishing this checkout.</p>}
      <GitHubErrorMessage>{error || feedback.error || repository.issue?.message}</GitHubErrorMessage>
      {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
      <div className="flex flex-wrap gap-2">
        {push && <Button type="button" variant="outline" className="border-border/30" size="sm" disabled={disabled || !branch || !headRepo || !sourceRef} onClick={() => void pushBranch()}>{pushing ? "Pushing…" : "Push branch"}</Button>}
        <Button type="submit" size="sm" disabled={disabled || !branch || !headRepo || !baseRef || !sourceRef || !title.trim()}>Create pull request</Button>
      </div>
      {feedback.pending && !feedback.busy && <div className="space-y-2 rounded-md border border-border/30 p-3 text-sm text-muted-foreground">
        <p>Check the source and target on GitHub before clearing the previous attempt.</p>
        <WebLink href={`https://github.com/${scope.repo}/pulls`} external>Inspect pull requests on GitHub</WebLink>
        <div className="flex gap-2"><Button type="button" size="xs" variant="outline" className="border-border/30" disabled={checking} onClick={() => void refreshConnection()}>Refresh connection</Button>
          <Button type="button" size="xs" variant="outline" className="border-border/30" disabled={!inspected || checking} onClick={() => void feedback.reconcile()}>I checked the result</Button></div>
      </div>}
    </form>
  </section>
}
