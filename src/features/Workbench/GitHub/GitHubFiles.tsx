import { Button } from "@/components/ui/button"
import type { GitHubFile } from "@/shared/github"
import { ReviewDiff } from "../Git/ReviewFind"
import { ReviewFileList } from "../Git/TurnChanges"

/** A PR or commit's patches in the same continuous review as Changes. */
export function GitHubFiles({ files, more, loadMore, loading }: { files: GitHubFile[]; more?: boolean; loadMore?: () => void; loading?: boolean }) {
  return <div className="flex min-h-0 flex-1 flex-col">
    <ReviewFileList files={files.map(({ path, additions, deletions, patch }) => ({ path, additions, deletions, patches: patch ? [patch] : undefined }))} expanded finding={false} empty={loading ? "Loading files…" : "No changed files."}
      renderDiff={(file, index) => {
        const patch = file.patches?.[0]
        return patch
          ? <ReviewDiff directory="" path={file.path} order={index} wrap revision={{ stage: "unstaged", reportedPatch: patch }} />
          : <p className="px-3 py-2 text-xs text-muted-foreground">GitHub didn’t return a text diff for this file.</p>
      }} />
    {more && loadMore && <Button className="m-2 self-start" size="xs" variant="ghost" disabled={loading} onClick={loadMore}>{loading ? "Loading…" : "Load more files"}</Button>}
  </div>
}
