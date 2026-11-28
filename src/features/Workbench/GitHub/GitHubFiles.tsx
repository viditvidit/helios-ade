import { memo, useMemo, useState, type ReactNode } from "react"
import { ArrowExpand01Icon, ArrowShrink01Icon, TextWrapIcon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/IconButton"
import { Icon } from "@/components/ui/icon"
import type { GitHubFile } from "@/shared/github"
import { TurnDiffTotals } from "../Git/DiffCounts"
import { ReviewDiff, ReviewFindContext, useReviewFind } from "../Git/ReviewFind"
import { ReviewFileList } from "../Git/TurnChanges"

/** A PR or commit's patches in the same continuous review as Changes, with its find, wrap, and fold controls. */
export const GitHubFiles = memo(function GitHubFiles({ files, more, loadMore, loading, label }: {
  files: GitHubFile[]; more?: boolean; loadMore?: () => void; loading?: boolean; label?: ReactNode
}) {
  const changes = useMemo(() => files.map(({ path, additions, deletions, patch }) => ({ path, additions, deletions, patches: patch ? [patch] : undefined })), [files])
  const find = useReviewFind()
  const [wrap, setWrap] = useState(true)
  const [expanded, setExpanded] = useState(true)
  return <ReviewFindContext.Provider value={find}><div className="isolate flex min-h-0 flex-1 flex-col">
    {/* The toolbar overlaps the list by 1px: WebKit can leave a half-pixel row of scrolled content above the sticky file header. */}
    <header className="relative z-20 -mb-px flex min-h-9 shrink-0 flex-wrap items-center gap-1 border-b border-border/30 bg-(--settings-surface) px-3 text-xs text-muted-foreground select-none">
      <span className="flex min-w-0 items-center gap-1.5">{label ?? <>{files.length}{more ? "+" : ""} {files.length === 1 ? "file" : "files"}</>}
        <TurnDiffTotals compact files={changes} incomplete={more} /></span>
      <div className="ms-auto flex items-center gap-0.5">
        {find.control}
        <IconButton size="icon-xs" label="Wrap lines" title="Wrap lines" aria-pressed={wrap} className="aria-pressed:bg-accent" onClick={() => setWrap(!wrap)}><Icon icon={TextWrapIcon} /></IconButton>
        <IconButton size="icon-xs" disabled={find.active} label={expanded ? "Collapse all diffs" : "Expand all diffs"} title={expanded ? "Collapse all diffs" : "Expand all diffs"}
          onClick={() => setExpanded(!expanded)}><Icon icon={expanded ? ArrowShrink01Icon : ArrowExpand01Icon} /></IconButton>
      </div>
    </header>
    <ReviewFileList key={String(expanded)} files={changes} expanded={expanded} finding={find.active} empty={loading ? "Loading files…" : "No changed files."}
      renderDiff={(file, index) => {
        const patch = file.patches?.[0]
        return patch
          ? <ReviewDiff directory="" path={file.path} order={index} wrap={wrap} revision={{ stage: "unstaged", reportedPatch: patch }} />
          : <p className="px-3 py-2 text-xs text-muted-foreground">GitHub didn’t return a text diff for this file.</p>
      }} />
    {more && loadMore && <Button className="m-2 self-start" size="xs" variant="ghost" disabled={loading} onClick={loadMore}>{loading ? "Loading…" : "Load more files"}</Button>}
  </div></ReviewFindContext.Provider>
})
