import { ArrowRight01Icon, GitBranchIcon, ReloadIcon } from "@hugeicons/core-free-icons"
import { useEffect, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { FileTypeIcon, fileName } from "./file-types"
import { IconButton } from "@/components/icon-button"
import { FilePreview, useProjectRead } from "./project-files"
import type { TextPreview } from "./project-files"
import type { Change } from "@/shared/runner"

type Counts = { additions?: number | null; deletions?: number | null }
type GitChange = Counts & { path: string; index: string; worktree: string }
type GitChanges = { repository: boolean; branch?: string | null; entries: GitChange[]; truncated: boolean; totals: Counts | null }
type GitDiff = { staged: string; unstaged: string; preview: TextPreview | null; truncated: boolean }

export function useWorkingTree(directory: string | undefined) {
  const result = useProjectRead<GitChanges>("project_changes", directory)
  const { refresh } = result
  useEffect(() => {
    if (!directory) return
    window.addEventListener("focus", refresh)
    return () => window.removeEventListener("focus", refresh)
  }, [directory, refresh])
  return result
}

function LocalDiff({ directory, change }: { directory: string; change: GitChange }) {
  const { data, error } = useProjectRead<GitDiff>("project_diff", directory, change.path, change.index === "?")
  if (error) return <p className="inspector-note" role="alert">{error}</p>
  if (!data) return <p className="inspector-note" role="status">Loading diff…</p>
  if (data.preview) return <FilePreview preview={data.preview} />
  if (!data.staged && !data.unstaged) return <p className="inspector-note">No text diff available.</p>
  return <>
    {data.staged && <Patch label="Staged" patch={data.staged} />}
    {data.unstaged && <Patch label="Unstaged" patch={data.unstaged} />}
    {data.truncated && <p className="inspector-note">Large diffs are limited to 128 KB per section.</p>}
  </>
}

function DiffCounts({ additions, deletions, label }: Counts & { label?: string }) {
  if (additions == null || deletions == null || !Number.isFinite(additions) || !Number.isFinite(deletions)) return null
  return <span className="diff-counts" role="group" aria-label={(label ? label + ": " : "") + additions + " additions, " + deletions + " deletions"}>
    <span aria-hidden="true">+{additions.toLocaleString()}</span><span aria-hidden="true">−{deletions.toLocaleString()}</span>
  </span>
}

export function Changes({ directory, reported, openFile, workingTree }: {
  directory: string
  reported: Change[]
  openFile: (path: string) => void
  workingTree: ReturnType<typeof useWorkingTree>
}) {
  const { data, error, refresh, revision } = workingTree
  const [selectedPath, setSelectedPath] = useState<string | null>()
  const diffId = useId()
  const useReported = !data?.repository && reported.length > 0
  const local = data?.entries ?? []
  const entries = useReported
    ? reported.map((file) => ({ path: file.file, status: file.status, file, counts: file, canOpen: file.status !== "deleted" }))
    : local.map((change) => ({
        path: change.path, change, counts: change,
        status: change.index === "?" ? "Untracked" : change.worktree === " " ? "Staged" : change.index === " " ? "Unstaged" : "Mixed",
        canOpen: change.index !== "D" && change.worktree !== "D",
      }))
  const selected = selectedPath === null ? undefined : entries.find((entry) => entry.path === selectedPath) ?? entries[0]
  const total = useReported
    ? reported.reduce((sum, file) => ({ additions: sum.additions + file.additions, deletions: sum.deletions + file.deletions }), { additions: 0, deletions: 0 })
    : data?.totals

  return <div className="changes-pane">
    <div className="inspector-toolbar change-list-heading">
      <span>{data?.repository || useReported
        ? entries.length + (data?.truncated ? "+" : "") + (entries.length === 1 ? " changed file" : " changed files")
        : "Working tree"}</span>
      {entries.length > 0 && total && <div className="change-totals">
        {data?.repository && (data.truncated || local.some(({ index }) => index === "?")) && <span aria-hidden="true">Tracked</span>}
        <DiffCounts {...total} label={useReported ? "Reported line totals" : "Tracked line totals"} />
      </div>}
      <IconButton label="Refresh changes" tooltip={false} onClick={refresh} size="icon-xs"><Icon icon={ReloadIcon} size={14} /></IconButton>
    </div>
    {entries.length > 0 ?
      <ul className="inspector-list">
        {entries.map((entry) => {
          const expanded = selected === entry
          return <li key={entry.path}>
            <Button variant="ghost" size="sm" className="inspector-row" aria-description={entry.path} aria-expanded={expanded}
              aria-controls={expanded ? diffId : undefined} onClick={() => setSelectedPath(expanded ? null : entry.path)}>
              <span className="change-file-name">
                <Icon icon={ArrowRight01Icon} className={expanded ? "rotate-90" : undefined} />
                <FileTypeIcon path={entry.path} /><span className="truncate">{fileName(entry.path)}</span>
              </span>
              {entry.counts.additions == null ? <span className="inspector-row-detail">{entry.status}</span> : <DiffCounts {...entry.counts} />}
            </Button>
            {expanded && <div id={diffId} className="diff-card">
              <div className="inspector-toolbar diff-heading">
                <span className="truncate" title={entry.path}>{entry.path}</span>
                {entry.canOpen && <Button type="button" variant="ghost" size="xs" onClick={() => openFile(entry.path)}>Open file</Button>}
              </div>
              <div className="diff-card-body" tabIndex={0} role="region" aria-label={"Diff for " + entry.path}>
                {"file" in entry
                  ? <Patch label="Reported changes" patch={entry.file.patch} />
                  : <LocalDiff key={entry.path + ":" + revision} directory={directory} change={entry.change} />}
              </div>
            </div>}
          </li>
        })}
      </ul>
    : error ? <p className="inspector-note" role="alert">{error}</p>
      : !data ? <p className="inspector-note" role="status">Checking Git changes…</p>
      : <p className="inspector-note">{data.repository ? "No uncommitted changes." : "This project isn’t a Git repository."}</p>}
    {data?.repository && <footer className="working-tree-footer">
      <Icon icon={GitBranchIcon} size={14} /><span>Working tree</span>
      {data.branch && <span className="truncate" title={data.branch}>{data.branch}</span>}
    </footer>}
  </div>
}

function Patch({ label, patch }: { label: string; patch: string }) {
  if (!patch) return <p className="inspector-note">No text diff available.</p>
  const lines = patch.trimEnd().split("\n")
  let before = 0
  let after = 0
  let inHunk = false

  return <>
    <p className="inspector-note diff-label">{label}</p>
    <div className="patch" tabIndex={0} aria-label={label + " diff"}>
      {lines.slice(0, 800).map((line, index) => {
        const range = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
        if (range) {
          inHunk = true
          before = Number(range[1])
          after = Number(range[2])
          return <div key={index} className="hunk">{line}</div>
        }
        if (line.startsWith("diff --git ")) inHunk = false
        const removed = inHunk && line.startsWith("-")
        const added = inHunk && line.startsWith("+")
        const lineNumber = removed ? before++ : added ? after++ : inHunk && line.startsWith(" ") ? (before++, after++) : ""
        return <div key={index} className={removed ? "delete" : added ? "insert" : inHunk ? undefined : "meta"}>
          <span className="diff-line-number" aria-hidden="true">{lineNumber}</span>{line || " "}
        </div>
      })}
      {lines.length > 800 && <p className="inspector-note">Showing the first 800 lines.</p>}
    </div>
  </>
}
