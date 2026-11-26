import { useState } from "react"
import { Button } from "@/components/ui/button"
import { gitHubItemUrl, type GitHubActivity, type GitHubDetail } from "@/shared/github"
import { GitHubBodyEditor, type SendGitHubWrite } from "./GitHubBodyEditor"

export function GitHubActivityActions({ detail, entry, disabled, send, controls }: {
  detail: GitHubDetail; entry: GitHubActivity; disabled: boolean; send: SendGitHubWrite; controls: "both" | "reply" | "edit"
}) {
  const [editor, setEditor] = useState<{ kind: "reply" | "edit"; original: string }>()
  const comment = entry.comment
  if (!comment || controls === "edit" && !entry.canEdit && !editor) return null
  const reply = () => {
    const anchor = comment.kind === "review" ? "pullrequestreview" : "issuecomment"
    const link = gitHubItemUrl({ ...detail, anchor: `#${anchor}-${comment.id}` })
    setEditor({ kind: "reply", original: comment.kind === "inline" ? "" : `In reply to [${entry.author}](${link}):\n\n` })
  }
  if (!editor) return <div className="flex gap-1">
    {controls !== "edit" && <Button size="xs" variant="ghost" disabled={disabled} onClick={reply}>{controls === "reply" ? "Reply to thread" : "Reply"}</Button>}
    {controls !== "reply" && entry.canEdit && <Button size="xs" variant="ghost" disabled={disabled} onClick={() => setEditor({ kind: "edit", original: entry.body })}>Edit</Button>}
  </div>
  const edit = editor.kind === "edit"
  const inline = comment.kind === "inline"
  const label = edit ? "Edit comment" : inline ? "Reply in review thread" : "Reply in conversation"
  return <GitHubBodyEditor label={label} initialBody={editor.original} disabled={disabled || edit && !entry.canEdit}
    submitLabel={edit ? "Save changes" : "Post reply"} close={() => setEditor(undefined)}
    save={(body, _title, onError) => {
      if (edit) return send({ kind: "edit-body", item: detail.kind, number: detail.number, comment, previousBody: editor.original, body }, onError)
      if (inline) return send({ kind: "reply", number: detail.number, commentId: comment.id, body }, onError)
      return send({ kind: "comment", item: detail.kind, number: detail.number, body }, onError)
    }} />
}
