import { useState } from "react"
import { Button } from "@/components/ui/button"
import { WebLink } from "@/components/WebLink"
import { gitHubItemUrl, type GitHubDetail, type GitHubDiffLine, type GitHubReviewDraft, type GitHubReviewLine } from "@/shared/github"
import { localGitHubState, saveGitHubState } from "./githubClient"
import { GitHubErrorMessage, GitHubSelect, GitHubText } from "./GitHubControls"

type Draft = Omit<GitHubReviewDraft, "comments"> & { comments: (GitHubReviewLine & { revision: string })[] }
const hasContent = (draft: Draft) => Boolean(draft.body || draft.comments.length || draft.event !== "COMMENT")

export function useGitHubReview(key: string, pull: NonNullable<GitHubDetail["pull"]>) {
  const storage = `helios.github.review.${key}`
  const fresh = (): Draft => ({ head: pull.head, base: pull.base, body: "", event: "COMMENT", comments: [] })
  const [saved, setDraft] = useState(() => localGitHubState<Draft>(storage, fresh()))
  const [error, setError] = useState("")
  const [moving, setMoving] = useState<number>()
  const revision = `${pull.head}:${pull.base}`
  const draft = hasContent(saved) ? saved : fresh()
  const stale = draft.head !== pull.head || draft.base !== pull.base

  function update(next: Draft) {
    setDraft(next)
    try { saveGitHubState(storage, hasContent(next) ? next : undefined); setError("") }
    catch { setError("Could not save this draft on this desktop. Keep the review open until you submit it.") }
  }
  function comment(line: GitHubDiffLine, body: string) {
    const comments = [...draft.comments]
    if (moving !== undefined) {
      if (comments[moving]) comments[moving] = { ...line, body: comments[moving].body, revision }
      setMoving(undefined)
    } else {
      if (comments.length >= 40) { setError("A review can include up to 40 line comments."); return }
      comments.push({ ...line, body, revision })
    }
    update({ ...draft, head: pull.head, base: pull.base, comments })
  }
  return { draft, stale, revision, update, comment, moving, setMoving, error, clear: () => update(fresh()) }
}

export function GitHubReview({ item, model, available, submit, move }: {
  item: GitHubDetail; model: ReturnType<typeof useGitHubReview>; available: boolean
  submit: (review: GitHubReviewDraft) => Promise<unknown>; move: (index: number) => void
}) {
  const { draft, stale, update, revision } = model
  const submitDisabled = !available || stale || draft.comments.some(comment => comment.revision !== revision) ||
    (draft.event === "COMMENT" && !draft.body.trim() && !draft.comments.length) || (draft.event === "REQUEST_CHANGES" && !draft.body.trim())
  return <form className="space-y-3 rounded-lg border bg-card p-3" onSubmit={event => {
    event.preventDefault(); if (!submitDisabled) void submit(draft).then(sent => { if (sent) model.clear() })
  }}>
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-sm font-medium">Review draft</h3><span className="font-mono text-xs text-muted-foreground">{draft.head.slice(0, 8)}</span>
    </div>
    {stale && <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <span>The diff changed. Check your comments against the latest commits.</span>
      <Button type="button" size="xs" variant="outline" onClick={() => update({ ...draft, head: item.pull!.head, base: item.pull!.base })}>Use latest revision</Button>
    </div>}
    {draft.comments.length > 0 && <ul className="space-y-2">{draft.comments.map((comment, index) => <li className="rounded-md border p-2 text-sm" key={index}>
      <p className="wrap-anywhere font-mono text-xs text-muted-foreground">{comment.path} · {comment.side === "LEFT" ? "old" : "new"} line {comment.line}</p>
      <p className="wrap-anywhere whitespace-pre-wrap">{comment.body}</p>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {comment.revision !== revision && <><span>Choose a line in the latest diff.</span><Button type="button" size="xs" variant="outline" onClick={() => move(index)}>Move comment</Button></>}
        <Button type="button" size="xs" variant="ghost" aria-label={`Remove comment on ${comment.path} line ${comment.line}`}
          onClick={() => { model.setMoving(undefined); update({ ...draft, comments: draft.comments.filter((_, i) => i !== index) }) }}>Remove</Button>
      </div>
    </li>)}</ul>}
    <GitHubText label="Review summary" value={draft.body} maxLength={32_000} onChange={event => update({ ...draft, body: event.target.value })} />
    <GitHubSelect label="Decision" value={draft.event} onChange={event => update({ ...draft, event: event.target.value as Draft["event"] })}>
      <option value="COMMENT">Comment</option><option value="APPROVE">Approve</option><option value="REQUEST_CHANGES">Request changes</option>
    </GitHubSelect>
    <GitHubErrorMessage>{model.error}</GitHubErrorMessage>
    <div className="flex items-center gap-3"><Button size="xs" type="submit" disabled={submitDisabled}>Submit review</Button>
      <WebLink href={`${gitHubItemUrl(item)}/files`} external>Review on GitHub</WebLink></div>
  </form>
}
