import { useState } from "react"
import { AlertCircleIcon, CheckmarkCircle02Icon, Message01Icon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Textarea } from "@/components/ui/textarea"
import type { GitHubWrite } from "@/shared/github"
import { useGitHubDraft } from "./GitHubWrites"

type Event = Extract<GitHubWrite, { kind: "review" }>["event"]
const events: { event: Event; label: string; icon: typeof Message01Icon; needsText: boolean }[] = [
  { event: "COMMENT", label: "Comment", icon: Message01Icon, needsText: true },
  { event: "REQUEST_CHANGES", label: "Request changes", icon: AlertCircleIcon, needsText: true },
  { event: "APPROVE", label: "Approve", icon: CheckmarkCircle02Icon, needsText: false },
]

/**
 * Submits a review of the whole pull request. Approving needs no text; commenting and requesting changes do.
 * Like comments, a review is not repeated: its draft stays when GitHub rejects or can't confirm it.
 */
export function PullReviewForm({ repo, number, draftKey, send }: { repo: string; number: number; draftKey: string; send: (write: GitHubWrite) => Promise<unknown> }) {
  const [body, setBody] = useGitHubDraft(`${draftKey}:review`)
  const [open, setOpen] = useState(Boolean(body))
  const [sending, setSending] = useState<Event>()
  const [error, setError] = useState<string>()
  if (!open) return <Button size="xs" variant="secondary" onClick={() => setOpen(true)}>Review changes</Button>
  async function submit(event: Event) {
    setSending(event); setError(undefined)
    try { await send({ kind: "review", repo, number, event, body: body.trim() }); setBody(""); setOpen(false) }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setSending(undefined) }
  }
  return <section aria-label="Review changes" className="space-y-2 rounded-lg border border-border/30 bg-card p-3">
    <Textarea aria-label="Review summary" placeholder="Leave a review summary" value={body} rows={3} maxLength={65_536} readOnly={Boolean(sending)}
      className="min-h-18 border-border/30 text-sm read-only:opacity-70" autoFocus onChange={event => setBody(event.target.value)}
      onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); setOpen(false) } }} />
    {error && <p role="alert" className="wrap-anywhere text-xs text-destructive">{error}</p>}
    <div className="flex flex-wrap justify-end gap-1.5">
      <Button size="xs" variant="ghost" disabled={Boolean(sending)} onClick={() => setOpen(false)}>Cancel</Button>
      {events.map(({ event, label, icon, needsText }) => <Button key={event} size="xs" variant={event === "APPROVE" ? "default" : "secondary"}
        disabled={Boolean(sending) || (needsText && !body.trim())} onClick={() => void submit(event)}>
        <Icon icon={icon} />{sending === event ? "Submitting…" : label}</Button>)}
    </div>
  </section>
}
