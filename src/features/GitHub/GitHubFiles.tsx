import { useMemo, useState, type ReactNode } from "react"
import { CheckmarkCircle02Icon, File01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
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
        rows.push({ code: { text: text.slice(1), number, kind: left ? "delete" : mark === "+" ? "insert" : undefined },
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
    {!complete && <p className="px-3 py-2 text-xs text-muted-foreground">{rows.length ? "GitHub returned a partial patch." : "GitHub did not provide a text patch for this file."}</p>}
    {rows.length > 0 && <div className="max-h-[60vh] overflow-auto"><CodeLines lines={lines} view="diff" label={`Diff for ${file.path}`} wrap={false}
      renderLine={index => {
        const row = rows[index]
        const line = row.line
        if (!line || !complete || !available) return row.code.text
        const active = selected?.line === line.line && selected.side === line.side
        return <span className="group/line inline-flex min-w-full items-baseline gap-2" data-selected={active || undefined}>
          <button type="button" className="w-5 shrink-0 rounded-sm bg-muted/60 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:bg-accent data-[active=true]:bg-accent"
            aria-label={`Select ${line.side === "LEFT" ? "old" : "new"} line ${line.line} for review`} data-active={active || undefined}
            onClick={() => { select(line); if (moving) onComment(line, "") }}>+</button>{row.code.text}
        </span>
      }} /></div>}
    {selected && !moving && complete && available && <form className="space-y-2 border-t border-border/30 bg-card p-3" onSubmit={event => {
      event.preventDefault(); if (comment.trim()) { onComment(selected, comment.trim()); setComment(""); select(undefined) }
    }}>
      <GitHubText label={`${selected.side === "LEFT" ? "Old" : "New"} line ${selected.line}`} value={comment} onChange={event => setComment(event.target.value)} maxLength={8_000} />
      <div className="flex flex-wrap gap-2">
        <Button size="xs" type="submit" disabled={!comment.trim()}>Add review comment</Button>
        {canAsk && <Button size="xs" variant="outline" className="border-border/30" type="button" onClick={() => ask(selected)}>Ask agent about this line</Button>}
        <Button size="xs" variant="ghost" type="button" onClick={() => select(undefined)}>Cancel</Button>
      </div>
    </form>}
  </div>
}

type FileActions = {
  discussion: (path: string) => ReactNode
  available: boolean; moving: boolean; onComment: (line: GitHubDiffLine, body: string) => void
  markViewed: (file: GitHubFile) => Promise<unknown>; ask: (line: GitHubDiffLine) => void; canAsk: boolean; viewedSupported: boolean
}

function FileTotals({ file }: { file: Pick<GitHubFile, "additions" | "deletions"> }) {
  return <span className="shrink-0 font-mono tabular-nums">
    <span className="text-(--success)">+{file.additions}</span>{" "}<span className="text-destructive">−{file.deletions}</span>
  </span>
}

export function GitHubFileBrowser({ files, actions, revision }: { files: GitHubFile[]; actions?: FileActions; revision: string }) {
  const [open, setOpen] = useState<string>()
  const file = files.find(file => file.path === open) ?? files[0]
  if (!file) return <p className="py-3 text-sm text-muted-foreground">No changed files.</p>
  return <div className="grid min-w-0 items-start gap-4 @min-[620px]:grid-cols-[minmax(160px,25%)_minmax(0,1fr)]">
    <ul aria-label="Changed files" className="max-h-48 space-y-0.5 overflow-auto @min-[620px]:max-h-[65vh]">
      {files.map(item => {
        const divider = item.path.lastIndexOf("/")
        return <li key={item.path}>
          <button type="button" title={item.path} aria-current={file.path === item.path ? "true" : undefined} onClick={() => setOpen(item.path)}
            className="flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-start text-xs hover:bg-muted focus-visible:bg-muted aria-[current=true]:bg-accent">
            <Icon icon={item.viewed === "VIEWED" ? CheckmarkCircle02Icon : File01Icon} size={14} className={item.viewed === "VIEWED" ? "shrink-0 text-(--success)" : "shrink-0 text-muted-foreground"} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{item.path.slice(divider + 1)}</span>
              {divider > 0 && <span className="block truncate text-[11px] text-muted-foreground">{item.path.slice(0, divider)}</span>}
              {item.viewed === "DISMISSED" && <span className="sr-only">Changed since last viewed</span>}
            </span>
            <FileTotals file={item} />
          </button>
        </li>
      })}
    </ul>
    <section className="min-w-0 overflow-hidden rounded-lg border border-border/30" aria-label="Selected file diff">
      <header className="flex min-h-10 flex-wrap items-center justify-between gap-2 border-b border-border/30 bg-muted/40 px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <Icon icon={File01Icon} size={14} className="shrink-0 text-muted-foreground" />
          <h3 className="wrap-anywhere font-mono text-xs font-medium">{file.previousPath ? `${file.previousPath} → ` : ""}{file.path}</h3>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <FileTotals file={file} />
          {actions?.viewedSupported && file.viewed && <Button size="xs" variant="ghost" aria-pressed={file.viewed === "VIEWED"}
            disabled={!actions.available} onClick={() => void actions.markViewed(file)}>
            {file.viewed === "VIEWED" ? "Viewed" : "Mark viewed"}
          </Button>}
        </div>
      </header>
      <GitHubPatch key={`${revision}:${file.path}`} file={file} available={actions?.available ?? false} moving={actions?.moving ?? false}
        onComment={(line, body) => actions?.onComment(line, body)} ask={line => actions?.ask(line)} canAsk={actions?.canAsk ?? false} />
      {actions?.discussion(file.path)}
    </section>
  </div>
}

export function GitHubFiles({ gateway, target, scope, detail, available, moving, revision, onComment, markViewed, ask, canAsk, discussion }: {
  gateway: GitHubGateway; target: GitHubTarget; scope: GitHubScope; detail: GitHubDetail; revision: number
} & Omit<FileActions, "viewedSupported">) {
  const pull = detail.pull!
  const [page, setPage] = useState(1)
  const files = useGitHubRead<GitHubPage<GitHubFile>>(gateway, { target, scope, action: { kind: "files", number: detail.number, head: pull.head, base: pull.base, page } }, revision)
  const items = files.value?.rows ?? []
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
      <span>{pull.changes} changed files{items.some(file => file.viewed) && ` · ${items.filter(file => file.viewed === "VIEWED").length} viewed on this page`}</span>
      <GitHubPages page={page} more={Boolean(files.value?.more)} loading={files.loading} setPage={setPage} />
    </div>
    {moving && <p role="status" className="text-sm text-muted-foreground">Select a line in the new diff to move the comment.</p>}
    <GitHubErrorMessage>{files.issue?.message}</GitHubErrorMessage>
    {files.loading && <p role="status" className="text-sm text-muted-foreground">Loading changed files…</p>}
    {files.value && <GitHubFileBrowser key={page} files={items} revision={`${pull.head}:${pull.base}`}
      actions={{ discussion, available: available && !files.issue && !files.refreshing, moving, onComment, markViewed, ask, canAsk, viewedSupported: pull.viewedSupported }} />}
  </div>
}
