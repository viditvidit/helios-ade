import { useState } from "react"
import { Button } from "@/components/ui/button"
import type { GitHubDetail, GitHubWrite } from "@/shared/github"
import { GitHubErrorMessage, GitHubInput, GitHubMarkdown, GitHubText } from "./GitHubControls"

export type SendGitHubWrite = (change: GitHubWrite, onError?: (message: string) => void) => Promise<unknown>

type EditorProps = {
  label: string; initialBody: string; initialTitle?: string; submitLabel: string; disabled: boolean; allowEmpty?: boolean
  close: () => void; save: (body: string, title: string | undefined, onError: (message: string) => void) => Promise<unknown>
}

export function GitHubBodyEditor({ label, initialBody, initialTitle, submitLabel, disabled, allowEmpty, close, save }: EditorProps) {
  const [body, setBody] = useState(initialBody)
  const [title, setTitle] = useState(initialTitle)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")
  const valid = (allowEmpty || body.trim()) && (title === undefined || title.trim()) && (body !== initialBody || title !== initialTitle)
  return <form className="space-y-2" onSubmit={async event => {
    event.preventDefault()
    if (!valid || sending || disabled) return
    setSending(true)
    setError("")
    try { if (await save(body, title, setError)) close() }
    finally { setSending(false) }
  }}>
    {title !== undefined && <GitHubInput autoFocus label="Title" value={title} disabled={sending} maxLength={256} onChange={event => setTitle(event.target.value)} />}
    <GitHubText autoFocus={title === undefined} label={label} rows={5} value={body} disabled={sending} maxLength={65_536} onChange={event => setBody(event.target.value)} />
    <GitHubErrorMessage>{error}</GitHubErrorMessage>
    <div className="flex justify-end gap-2">
      <Button size="xs" variant="ghost" type="button" disabled={sending} onClick={close}>Cancel</Button>
      <Button size="xs" type="submit" disabled={!valid || sending || disabled}>{submitLabel}</Button>
    </div>
  </form>
}

export function GitHubDescription({ detail, disabled, send }: { detail: GitHubDetail; disabled: boolean; send: SendGitHubWrite }) {
  const [original, setOriginal] = useState<{ body: string; title: string }>()
  const summary = detail.kind === "pull"
  return <section className="space-y-2" aria-label="Description">
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-base font-semibold">{summary ? "Summary" : "Description"}</h3>
      {detail.canEdit && !original && <Button size="xs" variant="ghost" disabled={disabled}
        aria-label={summary ? "Edit pull request title and description" : "Edit issue title and description"}
        onClick={() => setOriginal({ body: detail.body, title: detail.title })}>Edit</Button>}
    </div>
    {detail.editPermissionsUnavailable && <GitHubErrorMessage>Couldn’t load edit permissions. Use Refresh to try again.</GitHubErrorMessage>}
    {original ? <GitHubBodyEditor label="Description" initialBody={original.body} initialTitle={original.title} allowEmpty
      disabled={disabled || !detail.canEdit} close={() => setOriginal(undefined)} submitLabel="Save changes"
      save={(body, title, onError) => send({ kind: "edit-body", item: detail.kind, number: detail.number, body,
        title, previousBody: original.body, previousTitle: original.title }, onError)} /> :
      detail.body ? <GitHubMarkdown text={summary ? detail.body.replace(/^\s*#{1,6}\s+Summary[ \t]*\r?\n/i, "") : detail.body} /> :
        <p className="text-sm text-muted-foreground">No description.</p>}
  </section>
}
