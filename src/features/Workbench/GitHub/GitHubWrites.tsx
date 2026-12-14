import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react"
import { DropdownMenu } from "radix-ui"
import { BubbleChatAddIcon, Delete02Icon, PencilEdit01Icon, QuoteDownIcon, SmileIcon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/IconButton"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { gitHubReactions, type GitHubActivity, type GitHubReaction, type GitHubReactionGroup, type GitHubRoute, type GitHubWrite } from "@/shared/github"
import type { ReadGitHub } from "./githubCache"
import { prIcons } from "../Git/pullRequestStatus"

type Actions = {
  send: (write: GitHubWrite) => Promise<unknown>
  /** Replaces the text of a comment, line comment, or review. */
  edit: (entry: GitHubActivity, body: string) => Promise<unknown>
  /** Deletes a comment or line comment. */
  remove: (entry: GitHubActivity) => Promise<unknown>
  /** Adds a quote to the conversation comment box. */
  quote: (entry: GitHubActivity) => void
  /** Appends a direct comment link to the chat composer. */
  addToChat?: (url: string) => void
  /** Prefixes this tab's draft keys, so drafts survive switching workbench tabs. */
  draftKey: string
}
export const GitHubActions = createContext<Actions | undefined>(undefined)

const errorText = (error: unknown) => error instanceof Error ? error.message : String(error)

/** Sends a write on the tab's checkout, then reloads the item so GitHub's result is what the reader shows. Resolves to the hub's reply. */
export function useGitHubWrite(read: ReadGitHub, route: GitHubRoute, reload: () => void) {
  return async (write: GitHubWrite): Promise<unknown> => {
    const result = await read({ ...route, write })
    reload()
    return result
  }
}

const blockquote = (text: string) => text.trim() ? text.trim().slice(0, 1_500).split("\n").map(line => `> ${line}`).join("\n") : ""
const place = (entry: GitHubActivity) => entry.path ? ` on \`${entry.path}${entry.line != null ? `:${entry.line}` : ""}\`` : ""

/** What a message did, such as "approved these changes". Reviews without text still say this much. */
export function activityLabel(entry: GitHubActivity) {
  if (entry.kind === "review") return { APPROVED: "approved these changes", CHANGES_REQUESTED: "requested changes", DISMISSED: "had a review dismissed" }[entry.state ?? ""] ?? "reviewed"
  return entry.replies ? "commented on a line" : "commented"
}

/** A quote for the comment box. */
export function quoted(entry: GitHubActivity) {
  return `> **@${entry.author}**${place(entry)}${entry.url ? ` ([GitHub](${entry.url}))` : ""}:\n${blockquote(entry.body)}`
}

export function chatReference(item: { kind: "issue" | "pull"; repo: string; number: number; url: string }, commentUrl?: string) {
  const label = `${item.repo} ${item.kind === "pull" ? "PR" : "Issue"}#${item.number}`
  // A pill in the draft: the label shows, and the prompt carries the label and link.
  return `@github:${JSON.stringify(`${label}${commentUrl ? " comment" : ""}\n${commentUrl ?? item.url}`)} `
}

// Drafts outlive the pane, which unmounts while another workbench tab is open. They last for this desktop window.
const drafts = new Map<string, string>()

/** Comment and reply text keyed by tab, kept when the pane unmounts and cleared once GitHub accepts the post. */
export function useGitHubDraft(key: string) {
  const [value, setValue] = useState(() => drafts.get(key) ?? "")
  const update = useCallback((next: string | ((current: string) => string)) => setValue(current => {
    const text = typeof next === "function" ? next(current) : next
    if (text) drafts.set(key, text)
    else drafts.delete(key)
    return text
  }), [key])
  return [value, update] as const
}

/** Edit state for a description or comment. The draft outlives the pane, like comment drafts, until it is saved or cancelled. */
export function useGitHubEdit(key: string) {
  const [text, setText] = useGitHubDraft(key)
  const [editing, setEditing] = useState(Boolean(text))
  return {
    editing, text, setText,
    start: (body: string) => { setText(current => current || body); setEditing(true) },
    stop: () => { setText(""); setEditing(false) },
  }
}

/** Edits text in place. The draft stays when GitHub rejects or can't confirm the change. */
export function GitHubEditForm({ label, edit, save }: { label: string; edit: ReturnType<typeof useGitHubEdit>; save: (body: string) => Promise<unknown> }) {
  return <GitHubCommentForm label={label} submitLabel="Save" value={edit.text} setValue={edit.setText} cancel={edit.stop} autoFocus
    submit={async body => { await save(body); edit.stop() }} />
}

/** A comment form that keeps its text when GitHub rejects or can't confirm the post. */
export function GitHubCommentForm({ label, submitLabel = "Comment", submit, value, setValue, cancel, autoFocus }: {
  label: string; submitLabel?: string; submit: (body: string) => Promise<unknown>; value: string; setValue: (value: string) => void; cancel?: () => void; autoFocus?: boolean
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
    <Textarea ref={field} aria-label={label} placeholder={label} value={value} rows={3} maxLength={65_536} readOnly={sending} aria-busy={sending || undefined}
      className="min-h-18 border-border/30 text-sm read-only:opacity-70"
      onChange={event => setValue(event.target.value)} onKeyDown={event => {
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void post() }
        if (event.key === "Escape" && cancel) { event.preventDefault(); cancel() }
      }} />
    {error && <p role="alert" className="wrap-anywhere text-xs text-destructive">{error}</p>}
    <div className="flex justify-end gap-1.5">
      {cancel && <Button type="button" size="xs" variant="ghost" onClick={cancel}>Cancel</Button>}
      <Button type="submit" size="xs" disabled={!value.trim() || sending}>{sending ? "Posting…" : submitLabel}</Button>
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

/** The item's title, edited in place by double-click or its Edit title button when this login can. Enter saves and Escape cancels. */
export function GitHubTitle({ item, children }: { item: { repo: string; number: number; title: string; canEdit?: boolean }; children: React.ReactNode }) {
  const actions = useContext(GitHubActions)
  const [value, setValue] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const editable = Boolean(actions && item.canEdit)
  async function save() {
    const title = value?.trim()
    if (!title || title === item.title) { setValue(undefined); return }
    setSaving(true); setError(undefined)
    try { await actions!.send({ kind: "title", repo: item.repo, number: item.number, title }); setValue(undefined) }
    catch (cause) { setError(errorText(cause)) } finally { setSaving(false) }
  }
  if (value !== undefined) return <form className="min-w-0 flex-1 basis-48 space-y-1" onSubmit={event => { event.preventDefault(); void save() }}>
    <Input aria-label="Title" value={value} autoFocus maxLength={1_024} readOnly={saving} className="h-8 border-border/30 text-base font-semibold"
      onChange={event => setValue(event.target.value)} onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); setValue(undefined); setError(undefined) } }} />
    {error && <p role="alert" className="wrap-anywhere text-xs text-destructive">{error}</p>}
  </form>
  return <h2 className="min-w-0 flex-1 basis-48 text-base font-semibold wrap-anywhere" onDoubleClick={editable ? () => setValue(item.title) : undefined}>
    {children}
    {editable && <IconButton size="icon-xs" label="Edit title" title="Edit title" className="ms-1 align-middle text-muted-foreground" onClick={() => setValue(item.title)}>
      <Icon icon={PencilEdit01Icon} size={13} /></IconButton>}
  </h2>
}

/** Close or Reopen for an issue or pull request this login can change. */
export function GitHubStateButton({ item }: { item: { kind: "issue" | "pull"; repo: string; number: number; state: string } }) {
  const actions = useContext(GitHubActions)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  if (!actions) return null
  const open = item.state === "open"
  const noun = item.kind === "pull" ? "pull request" : "issue"
  async function toggle() {
    setBusy(true); setError(undefined)
    try { await actions!.send({ kind: "state", repo: item.repo, number: item.number, open: !open }) }
    catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
  }
  return <>
    <Button size="xs" variant="ghost" className="text-muted-foreground" disabled={busy} onClick={() => void toggle()}>
      <Icon icon={open ? prIcons.closed : prIcons.open} />{open ? `Close ${noun}` : `Reopen ${noun}`}</Button>
    {error && <span role="alert" className="basis-full text-end text-xs text-destructive wrap-anywhere">{error}</span>}
  </>
}

/** Reactions, edit, quote reply, and add to chat in a footer beneath a GitHub message. */
export function GitHubMessageActions({ entry, edit }: { entry: GitHubActivity; edit?: () => void }) {
  const actions = useContext(GitHubActions)
  const [deleting, setDeleting] = useState<"confirm" | "sending">()
  const [error, setError] = useState<string>()
  if (!actions) return null
  const { url } = entry
  const { addToChat } = actions
  const deletable = entry.canDelete && entry.commentId && (entry.kind === "comment" || entry.kind === "inline")
  async function remove() {
    setDeleting("sending"); setError(undefined)
    try { await actions!.remove(entry) } catch (cause) { setError(errorText(cause)); setDeleting("confirm") }
  }
  if (deleting) return <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5">
    <span className="me-auto text-xs">Delete this comment on GitHub?</span>
    <Button size="xs" variant="ghost" disabled={deleting === "sending"} onClick={() => { setDeleting(undefined); setError(undefined) }}>Cancel</Button>
    <Button size="xs" variant="destructive" disabled={deleting === "sending"} onClick={() => void remove()}>{deleting === "sending" ? "Deleting…" : "Delete"}</Button>
    {error && <p role="alert" className="basis-full wrap-anywhere text-xs text-destructive">{error}</p>}
  </div>
  return <div className="mt-2 flex flex-wrap items-center gap-1">
    <GitHubReactions subjectId={entry.nodeId} groups={entry.reactions} />
    <span className="ms-auto flex flex-wrap items-center justify-end gap-0.5">
      {edit && <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={edit}><Icon icon={PencilEdit01Icon} />Edit</Button>}
      {deletable && <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={() => setDeleting("confirm")}><Icon icon={Delete02Icon} />Delete</Button>}
      {entry.body.trim() && <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={() => actions.quote(entry)}><Icon icon={QuoteDownIcon} />Quote reply</Button>}
      {url && addToChat && <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={() => addToChat(url)}><Icon icon={BubbleChatAddIcon} />Add to chat</Button>}
    </span>
  </div>
}
