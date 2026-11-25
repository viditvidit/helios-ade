import { useMemo, useState } from "react"
import { parsePatch } from "diff"
import { Button } from "@/components/ui/button"
import { CodeLines, type CodeLine } from "@/features/Workbench"
import type { GitHubDetail, GitHubDiffLine, GitHubFile, GitHubPage, GitHubScope, GitHubTarget } from "@/shared/github"
import { GitHubErrorMessage, GitHubPages, GitHubText } from "./GitHubControls"
import { useGitHubRead, type GitHubGateway } from "./githubClient"

function fileLines(file: GitHubFile) {
  if (!file.patch) return { rows: [], complete: false }
  const rows: { code: CodeLine; line?: GitHubDiffLine }[] = []
  let additions = 0, deletions = 0
  try {
    for (const { hunks } of parsePatch(file.patch)) for (const hunk of hunks) {
      let before = hunk.oldStart, after = hunk.newStart
      rows.push({ code: { text: `@@ -${before},${hunk.oldLines} +${after},${hunk.newLines} @@`, kind: "hunk" } })
      for (const text of hunk.lines) {
        const mark = text[0]
        if (mark !== "+" && mark !== "-" && mark !== " ") continue
        const left = mark === "-"
        const number = left ? before++ : after++
        if (left) deletions++
        else if (mark === "+") additions++
        else before++
        if (rows.length >= 3_000) return { rows, complete: false }
        rows.push({ code: { text, number, kind: left ? "delete" : mark === "+" ? "insert" : undefined },
          line: { path: file.path, side: left ? "LEFT" : "RIGHT", line: number, text: text.slice(1, 800) } })
      }
    }
  } catch { return { rows: [], complete: false } }
  return { rows, complete: additions === file.additions && deletions === file.deletions }
}

function GitHubPatch({ file, available, moving, onComment, ask, canAsk }: {
  file: GitHubFile; available: boolean; moving: boolean; onComment: (line: GitHubDiffLine, body: string) => void
  ask: (line: GitHubDiffLine) => void; canAsk: boolean
}) {
  const { rows, complete } = useMemo(() => fileLines(file), [file])
  const lines = useMemo(() => rows.map(row => row.code), [rows])
  const [selected, select] = useState<GitHubDiffLine>()
  const [comment, setComment] = useState("")
  return <div className="min-w-0 space-y-2">
    {!complete && <p className="px-3 text-xs text-muted-foreground">{rows.length ? "GitHub returned a partial patch. Open the full diff on GitHub for review." : "GitHub did not provide a text patch for this file."}</p>}
    {rows.length > 0 && <div className="max-h-[52vh] overflow-auto rounded-md border"><CodeLines lines={lines} view="diff" label={`Diff for ${file.path}`} wrap={false}
      renderLine={index => {
        const row = rows[index]
        const line = row.line
        if (!line || !complete || !available) return row.code.text
        const active = selected?.line === line.line && selected.side === line.side
        return <span className="group/line inline-flex min-w-full items-baseline gap-2" data-selected={active || undefined}>
          <button type="button" className="px-1 opacity-50 hover:opacity-100 focus-visible:opacity-100 data-[active=true]:opacity-100"
            aria-label={`Select ${line.side === "LEFT" ? "old" : "new"} line ${line.line} for review`} data-active={active || undefined}
            onClick={() => { select(line); if (moving) onComment(line, "") }}>+</button>{row.code.text}
        </span>
      }} /></div>}
    {selected && !moving && complete && available && <form className="space-y-2 rounded-md border bg-card p-3" onSubmit={event => {
      event.preventDefault(); if (comment.trim()) { onComment(selected, comment.trim()); setComment(""); select(undefined) }
    }}>
      <GitHubText label={`${selected.side === "LEFT" ? "Old" : "New"} line ${selected.line}`} value={comment} onChange={event => setComment(event.target.value)} maxLength={8_000} />
      <div className="flex flex-wrap gap-2">
        <Button size="xs" type="submit" disabled={!comment.trim()}>Add review comment</Button>
        {canAsk && <Button size="xs" variant="outline" type="button" onClick={() => ask(selected)}>Ask agent about this line</Button>}
        <Button size="xs" variant="ghost" type="button" onClick={() => select(undefined)}>Cancel</Button>
      </div>
    </form>}
  </div>
}

export function GitHubFiles({ gateway, target, scope, detail, available, moving, revision, onComment, markViewed, ask, canAsk }: {
  gateway: GitHubGateway; target: GitHubTarget; scope: GitHubScope; detail: GitHubDetail; available: boolean; moving: boolean; revision: number
  onComment: (line: GitHubDiffLine, body: string) => void; markViewed: (file: GitHubFile) => Promise<unknown>
  ask: (line: GitHubDiffLine) => void; canAsk: boolean
}) {
  const pull = detail.pull!
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<string>()
  const files = useGitHubRead<GitHubPage<GitHubFile>>(gateway, { target, scope, action: { kind: "files", number: detail.number, head: pull.head, base: pull.base, page } }, revision)
  const items = files.value?.rows ?? []
  const file = items.find(file => file.path === open)
  return <div className="space-y-3">
    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
      <span>{pull.changes} changed files{items.some(file => file.viewed) && ` · ${items.filter(file => file.viewed === "VIEWED").length} viewed on this page`}</span>
      <GitHubPages page={page} more={Boolean(files.value?.more)} loading={files.loading} setPage={value => { setPage(value); setOpen(undefined) }} />
    </div>
    {moving && <p role="status" className="text-sm text-muted-foreground">Select a line in the new diff to move the comment.</p>}
    <GitHubErrorMessage>{files.issue?.message}</GitHubErrorMessage>
    {files.loading && !files.value && <p role="status" className="text-sm text-muted-foreground">Loading changed files…</p>}
    {items.length > 0 && <ul className="divide-y overflow-hidden rounded-md border">{items.map(item => <li key={item.path} className="flex min-w-0 items-center gap-2 px-2">
      <button type="button" aria-expanded={open === item.path} onClick={() => setOpen(open === item.path ? undefined : item.path)}
        className="flex min-w-0 flex-1 items-center justify-between gap-2 py-2 text-start text-xs hover:text-(--file-mention)">
        <span className="wrap-anywhere">{item.previousPath ? `${item.previousPath} → ` : ""}{item.path}{item.viewed === "DISMISSED" && <span className="ms-1 text-muted-foreground">Changed</span>}</span>
        <span className="shrink-0 tabular-nums"><span className="text-(--success)">+{item.additions}</span> <span className="text-destructive">−{item.deletions}</span></span>
      </button>
      {pull.viewedSupported && item.viewed && <label className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
        <input type="checkbox" checked={item.viewed === "VIEWED"} disabled={!available || files.loading || Boolean(files.issue)}
          onChange={() => void markViewed(item).then(ok => { if (ok && item.viewed !== "VIEWED" && open === item.path) setOpen(undefined) })} />
        <span>Viewed<span className="sr-only"> {item.path}</span></span>
      </label>}
    </li>)}</ul>}
    {file && <GitHubPatch key={file.path} file={file} available={available && !files.issue && !files.loading} moving={moving} onComment={onComment} ask={ask} canAsk={canAsk} />}
  </div>
}
