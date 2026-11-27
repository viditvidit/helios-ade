import { useMemo } from "react"
import { Tick02Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { DropdownMenu } from "radix-ui"
import { useProjectRead } from "../useProjectRead"
import type { WorkingTree } from "./projectGit"
import { fileRootKey } from "../projectRoots"
import type { FileChanges } from "@/shared/turnFileChanges"

export type ReviewCommit = { rootKey: string; hash: string; subject: string }

export function CommitMenuItems({ tree, select, grouped, selectedHash }: { selectedHash?: string; tree: WorkingTree; select: (commit: ReviewCommit) => void; grouped: boolean }) {
  const { data, error } = useProjectRead<string>("project_history", tree.root.directory, "", undefined, tree.revision, tree.access)
  const rows = data?.trimEnd().split("\n").filter(Boolean)
  return <>
    {grouped && <DropdownMenu.Label className="truncate px-2 py-1 text-xs text-muted-foreground" title={tree.root.directory}>{tree.root.directory}</DropdownMenu.Label>}
    {rows?.map(row => {
      const split = row.indexOf("\t")
      const hash = row.slice(0, split)
      const subject = row.slice(split + 1)
      return <DropdownMenu.Item key={hash} textValue={subject} className="flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-xs outline-none data-highlighted:bg-accent"
        onSelect={() => select({ rootKey: fileRootKey(tree.root), hash, subject })}>
        <span className="font-mono text-muted-foreground">{hash.slice(0, 7)}</span><span className="truncate">{subject}</span>
        {selectedHash === hash && <Icon icon={Tick02Icon} size={14} className="ms-auto shrink-0" />}
      </DropdownMenu.Item>
    })}
    {!rows?.length && <p className="px-2 py-1 text-xs text-muted-foreground" role={error ? "alert" : "status"}>{error ?? (data === undefined ? "Loading commits…" : "No commits in this folder.")}</p>}
  </>
}

export function useCommitFiles(commit: ReviewCommit | undefined, tree: WorkingTree | undefined) {
  const { data, error } = useProjectRead<string>("project_history", commit && tree?.root.directory, "", { commit: commit?.hash }, undefined, tree?.access)
  const files = useMemo(() => data?.split("\0").flatMap<FileChanges>(row => {
    const match = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(row)
    return match ? [{ path: match[3], additions: match[1] === "-" ? undefined : Number(match[1]), deletions: match[2] === "-" ? undefined : Number(match[2]) }] : []
  }) ?? [], [data])
  return { files, error, loading: data === undefined && !error }
}
