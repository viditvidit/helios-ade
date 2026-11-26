import { useState } from "react"
import { CheckmarkCircle02Icon, InformationCircleIcon, Message01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { Button } from "@/components/ui/button"
import { WebLink } from "@/components/WebLink"
import { gitHubItemUrl, type GitHubDetail, type GitHubDiffLine, type GitHubReviewDraft, type GitHubReviewLine } from "@/shared/github"
import { localGitHubState, saveGitHubState } from "./githubClient"
import { GitHubErrorMessage, GitHubText } from "./GitHubControls"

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

const decisions = [
  { value: "COMMENT", title: "Comment", detail: "Leave feedback.", icon: Message01Icon, tone: "text-muted-foreground" },
  { value: "APPROVE", title: "Approve", detail: "Approve these changes.", icon: CheckmarkCircle02Icon, tone: "text-(--success)" },
  { value: "REQUEST_CHANGES", title: "Request changes", detail: "Ask for updates before merging.", icon: InformationCircleIcon, tone: "text-destructive" },
] as const

export function GitHubReview({ item, model, available, submit, move, close }: {
  item: GitHubDetail; model: ReturnType<typeof useGitHubReview>; available: boolean
  submit: (review: GitHubReviewDraft) => Promise<unknown>; move: (index: number) => void; close: () => void
}) {
  const { draft, stale, update, revision } = model
  const ownPull = item.author.toLowerCase() === item.account.login.toLowerCase()
  const submitDisabled = !available || (ownPull && draft.event !== "COMMENT") || stale || draft.comments.some(comment => comment.revision !== revision) ||
    (draft.event === "COMMENT" && !draft.body.trim() && !draft.comments.length) || (draft.event === "REQUEST_CHANGES" && !draft.body.trim())
  return <form className="space-y-4" onSubmit={event => {
    event.preventDefault(); if (!submitDisabled) void submit(draft).then(sent => { if (sent) model.clear() })
  }}>
    {stale && <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <span>The diff changed. Check your comments against the latest commits.</span>
      <Button type="button" size="xs" variant="outline" className="border-border/30" onClick={() => update({ ...draft, head: item.pull!.head, base: item.pull!.base })}>Use latest revision</Button>
    </div>}
    {draft.comments.length > 0 && <ul className="space-y-2">{draft.comments.map((comment, index) => <li className="rounded-md border border-border/30 p-2 text-sm" key={index}>
      <p className="wrap-anywhere font-mono text-xs text-muted-foreground">{comment.path} · {comment.side === "LEFT" ? "old" : "new"} line {comment.line}</p>
      <p className="wrap-anywhere whitespace-pre-wrap">{comment.body}</p>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {comment.revision !== revision && <><span>Choose a line in the latest diff.</span><Button type="button" size="xs" variant="outline" className="border-border/30" onClick={() => move(index)}>Move comment</Button></>}
        <Button type="button" size="xs" variant="ghost" aria-label={`Remove comment on ${comment.path} line ${comment.line}`}
          onClick={() => { model.setMoving(undefined); update({ ...draft, comments: draft.comments.filter((_, i) => i !== index) }) }}>Remove</Button>
      </div>
    </li>)}</ul>}
    <GitHubText label="Review summary" placeholder="Explain your review…" value={draft.body} maxLength={32_000} onChange={event => update({ ...draft, body: event.target.value })} />
    <fieldset className="space-y-1">
      <legend className="mb-1 text-xs text-muted-foreground">Decision</legend>
      {decisions.map(decision => <label key={decision.value}
        className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 hover:bg-muted has-checked:bg-muted has-disabled:cursor-default has-disabled:opacity-55">
        <input type="radio" name="review-decision" checked={draft.event === decision.value} disabled={ownPull && decision.value !== "COMMENT"}
          onChange={() => update({ ...draft, event: decision.value })} />
        <Icon icon={decision.icon} className={decision.tone} />
        <span><span className="block text-sm font-medium">{decision.title}</span><span className="block text-xs text-muted-foreground">{decision.detail}</span></span>
      </label>)}
    </fieldset>
    {ownPull && <p className="text-xs text-muted-foreground">You can comment on your own pull request.</p>}
    <GitHubErrorMessage>{model.error}</GitHubErrorMessage>
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/30 pt-3">
      <span className="text-xs"><WebLink href={`${gitHubItemUrl(item)}/files`} external>Review on GitHub</WebLink></span>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="ghost" type="button" onClick={close}>Cancel</Button>
        <Button size="sm" type="submit" disabled={submitDisabled}>Submit review</Button>
      </div>
    </div>
  </form>
}
