import { createContext, useContext, useEffect, useRef, useState } from "react"
import { DropdownMenu } from "radix-ui"
import { BubbleChatAddIcon, QuoteDownIcon, SmileIcon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/IconButton"
import { Icon } from "@/components/ui/icon"
import { Textarea } from "@/components/ui/textarea"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { gitHubReactions, type GitHubActivity, type GitHubReaction, type GitHubReactionGroup, type GitHubRoute, type GitHubWrite } from "@/shared/github"
import type { ReadGitHub } from "./githubCache"

type Actions = {
  send: (write: GitHubWrite) => Promise<void>
  /** Adds a quote to the conversation comment box. */
  quote: (entry: GitHubActivity) => void
  /** Appends a quoted excerpt to the chat composer. */
  addToChat?: (entry: GitHubActivity) => void
}
export const GitHubActions = createContext<Actions | undefined>(undefined)

const errorText = (error: unknown) => error instanceof Error ? error.message : String(error)

/** Sends a write on the tab's checkout, then reloads the item so GitHub's result is what the reader shows. */
export function useGitHubWrite(read: ReadGitHub, route: GitHubRoute, reload: () => void) {
  return async (write: GitHubWrite) => {
    await read({ ...route, write })
    reload()
  }
}

export function quoted(entry: GitHubActivity) {
  const lines = entry.body.trim().slice(0, 1_500).split("\n").map(line => `> ${line}`).join("\n")
  const place = entry.path ? ` on \`${entry.path}${entry.line != null ? `:${entry.line}` : ""}\`` : ""
  return `> **@${entry.author}**${place}${entry.url ? ` ([GitHub](${entry.url}))` : ""}:\n${lines}`
}

/** A comment form that keeps its text when GitHub rejects or can't confirm the post. */
export function GitHubCommentForm({ label, submit, value, setValue, cancel, autoFocus }: {
  label: string; submit: (body: string) => Promise<void>; value: string; setValue: (value: string) => void; cancel?: () => void; autoFocus?: boolean
}) {
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string>()
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (autoFocus) field.current?.focus() }, [autoFocus])
  async function post() {
    if (!value.trim() || sending) return
    setSending(true); setError(undefined)
    try { await submit(value); setValue("") } catch (cause) { setError(errorText(cause)) } finally { setSending(false) }
  }
  return <form className="space-y-2" onSubmit={event => { event.preventDefault(); void post() }}>
    <Textarea ref={field} aria-label={label} placeholder={label} value={value} rows={3} maxLength={65_536} className="min-h-18 border-border/30 text-sm"
      onChange={event => setValue(event.target.value)} onKeyDown={event => {
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void post() }
        if (event.key === "Escape" && cancel) { event.preventDefault(); cancel() }
      }} />
    {error && <p role="alert" className="wrap-anywhere text-xs text-destructive">{error}</p>}
    <div className="flex justify-end gap-1.5">
      {cancel && <Button type="button" size="xs" variant="ghost" onClick={cancel}>Cancel</Button>}
      <Button type="submit" size="xs" disabled={!value.trim() || sending}>{sending ? "Posting…" : "Comment"}</Button>
    </div>
  </form>
}

/** Reaction chips with an optimistic toggle. The next read replaces the local guess with GitHub's counts. */
export function GitHubReactions({ subjectId, groups }: { subjectId?: string; groups?: GitHubReactionGroup[] }) {
  const actions = useContext(GitHubActions)
  const [pending, setPending] = useState<{ content: GitHubReaction; viewer: boolean }>()
  const [error, setError] = useState<string>()
  useEffect(() => setPending(undefined), [groups])
  if (!actions || !subjectId || !groups) return null
  const shown = (Object.keys(gitHubReactions) as GitHubReaction[]).flatMap(content => {
    const group = groups.find(entry => entry.content === content) ?? { content, count: 0, viewer: false }
    if (pending?.content !== content) return group.count ? [group] : []
    const count = group.count + (pending.viewer === group.viewer ? 0 : pending.viewer ? 1 : -1)
    return count > 0 ? [{ content, count, viewer: pending.viewer }] : []
  })
  function toggle(content: GitHubReaction) {
    const viewer = !(pending?.content === content ? pending.viewer : groups!.find(group => group.content === content)?.viewer)
    setPending({ content, viewer }); setError(undefined)
    actions!.send({ kind: "react", subjectId: subjectId!, content, remove: !viewer }).catch(cause => { setPending(undefined); setError(errorText(cause)) })
  }
  return <>
    {shown.map(group => <Button key={group.content} size="xs" variant="ghost" aria-pressed={group.viewer}
      aria-label={`${group.content.toLowerCase().replace("_", " ")}, ${group.count}`}
      className="rounded-full border border-border/30 px-1.5 tabular-nums aria-pressed:border-(--file-mention)/40 aria-pressed:bg-accent"
      onClick={() => toggle(group.content)}><span aria-hidden="true">{gitHubReactions[group.content]}</span>{group.count}</Button>)}
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild><IconButton size="icon-xs" label="Add reaction" title="Add reaction" className="text-muted-foreground"><Icon icon={SmileIcon} size={13} /></IconButton></DropdownMenu.Trigger>
      <DropdownMenu.Portal><WorkspaceMenu variant="thread" align="start" sideOffset={4} className="flex min-w-0 gap-0.5 [&_[role^=menuitem]]:justify-center [&_[role^=menuitem]]:px-1.5">
        {(Object.entries(gitHubReactions) as [GitHubReaction, string][]).map(([content, emoji]) =>
          <DropdownMenu.Item key={content} aria-label={content.toLowerCase().replace("_", " ")} onSelect={() => toggle(content)}>{emoji}</DropdownMenu.Item>)}
      </WorkspaceMenu></DropdownMenu.Portal>
    </DropdownMenu.Root>
    {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
  </>
}

/** Reactions, quote reply, and add to chat beneath a GitHub message. */
export function GitHubMessageActions({ entry }: { entry: GitHubActivity }) {
  const actions = useContext(GitHubActions)
  if (!actions) return null
  return <div className="mt-1.5 flex flex-wrap items-center gap-1">
    <GitHubReactions subjectId={entry.nodeId} groups={entry.reactions} />
    <IconButton size="icon-xs" label="Quote reply" title="Quote reply" className="text-muted-foreground" onClick={() => actions.quote(entry)}><Icon icon={QuoteDownIcon} size={13} /></IconButton>
    {actions.addToChat && <IconButton size="icon-xs" label="Add to chat" title="Add to chat" className="text-muted-foreground" onClick={() => actions.addToChat!(entry)}><Icon icon={BubbleChatAddIcon} size={13} /></IconButton>}
  </div>
}
