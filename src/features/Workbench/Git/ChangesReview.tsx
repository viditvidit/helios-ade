import { useMemo, useState, type ComponentProps } from "react"
import { DropdownMenu } from "radix-ui"
import { Add01Icon, ArrowDown01Icon, ArrowRight01Icon, Copy01Icon, GitCommitHorizontalIcon, GitPullRequestIcon, MinusSignIcon, Tick02Icon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { WorkspaceAccessContext } from "@/features/Hub"
import type { Session, TurnReview } from "@/features/Sessions"
import { visibleConversationTurns } from "@/shared/conversationHistory"
import type { WorkspaceRunner } from "@/shared/runner"
import { turnFileChanges } from "@/shared/turnFileChanges"
import { FileDiff } from "../Files/FileDiff"
import { fileRootKey } from "../projectRoots"
import { Changes, changedFiles } from "./Changes"
import { CommitMenuItems, useCommitFiles, type ReviewCommit } from "./CommitReview"
import { DiffCounts, TurnDiffTotals } from "./DiffCounts"
import { GitMenu } from "./GitMenu"
import { workingTreeTotals } from "./projectGit"
import { RecordedDiff, ReviewFileList } from "./TurnChanges"

const sources = [
  { id: "turn", label: "Last turn", icon: GitPullRequestIcon },
  { id: "uncommitted", label: "Uncommitted", icon: Copy01Icon },
  { id: "staged", label: "Staged", icon: Add01Icon },
  { id: "unstaged", label: "Unstaged", icon: MinusSignIcon },
] as const
type Source = typeof sources[number]["id"] | "reply" | ReviewCommit

export function ChangesReview({ session, review, runner, trees, openFile, chooseLastTurn }: {
  session?: Session
  review?: TurnReview
  runner?: WorkspaceRunner
  chooseLastTurn: () => void
} & Pick<ComponentProps<typeof Changes>, "trees" | "openFile">) {
  const [choice, setChoice] = useState<{ review?: TurnReview; source: Source }>()
  const last = useMemo(() => visibleConversationTurns(session?.turns ?? []).reverse().find(turn =>
    !turn.pendingAdmission && !turn.error && !turn.stopped && (!turn.runState || turn.runState === "completed")), [session?.turns])
  const selected = review ? session?.turns.find(turn => turn.id === review.turnId) : last
  const initialSource = review && review.turnId !== last?.id ? "reply" : "turn"
  const source = choice && choice.review === review ? choice.source : initialSource
  const turnFiles = useMemo(() => selected ? turnFileChanges(selected) : [], [selected])
  const lastFiles = useMemo(() => selected === last ? turnFiles : last ? turnFileChanges(last) : [], [last, selected, turnFiles])
  const commit = typeof source === "object" ? source : undefined
  const owner = commit && trees.find(tree => fileRootKey(tree.root) === commit.rootKey)
  const history = useCommitFiles(commit, owner)
  const repositories = trees.filter(tree => tree.data?.repository)
  const select = (next: Source) => {
    if (next === "turn" && review) chooseLastTurn()
    setChoice({ review, source: next })
  }

  function counts(id: Source) {
    if (typeof id === "object") return <TurnDiffTotals compact files={history.files} />
    if (id === "turn" || id === "reply") return <TurnDiffTotals compact files={id === "turn" ? lastFiles : turnFiles} />
    if (id === "uncommitted") {
      const totals = repositories.map(tree => workingTreeTotals(tree.data!)).filter(total => total !== null)
      return totals.length ? <DiffCounts compact additions={totals.reduce((sum, t) => sum + t.additions, 0)} deletions={totals.reduce((sum, t) => sum + t.deletions, 0)} /> : null
    }
    const files = repositories.flatMap(tree => tree.data!.entries.flatMap(changedFiles)
      .filter(file => file.revision.stage === id).map(file => ({ path: file.path, additions: file.counts?.additions ?? undefined, deletions: file.counts?.deletions ?? undefined })))
    return <TurnDiffTotals compact files={files} incomplete={trees.some(tree => !tree.data || tree.data.truncated)} />
  }
  const current = sources.find(option => option.id === source)
  return <section aria-label="Review changes" className="isolate flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
    <header className="relative z-20 flex min-h-9 shrink-0 items-center gap-1 border-b border-border bg-(--settings-surface) px-2">
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild><Button size="sm" variant="ghost" aria-label={`Review source: ${current?.label ?? commit?.subject ?? "Selected turn"}`} className="min-w-0 justify-start gap-1.5 text-xs">
          <Icon icon={current?.icon ?? (commit ? GitCommitHorizontalIcon : GitPullRequestIcon)} size={14} />
          <span className="truncate">{current?.label ?? (commit ? commit.hash.slice(0, 7) : "Selected turn")}</span>
          {counts(source)}<Icon icon={ArrowDown01Icon} size={12} />
        </Button></DropdownMenu.Trigger>
        <DropdownMenu.Portal><WorkspaceMenu align="start" variant="project" sideOffset={4}>
          <DropdownMenu.RadioGroup value={typeof source === "string" ? source : "commit"}>
            {sources.map(option => <DropdownMenu.RadioItem key={option.id} value={option.id} onSelect={() => select(option.id)} className="text-xs">
              <Icon icon={option.icon} size={14} />{option.label}{counts(option.id)}
              <DropdownMenu.ItemIndicator className="ms-auto"><Icon icon={Tick02Icon} size={14} /></DropdownMenu.ItemIndicator>
            </DropdownMenu.RadioItem>)}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Sub><DropdownMenu.SubTrigger className="text-xs"><Icon icon={GitCommitHorizontalIcon} size={14} />Commits<Icon icon={ArrowRight01Icon} className="ms-auto" size={12} /></DropdownMenu.SubTrigger>
            <DropdownMenu.Portal><DropdownMenu.SubContent className="z-50 max-h-[min(24rem,var(--radix-dropdown-menu-content-available-height))] w-72 max-w-[90vw] overflow-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md">
              {repositories.map(tree => <CommitMenuItems key={fileRootKey(tree.root)} tree={tree} grouped={repositories.length > 1} selectedHash={tree === owner ? commit?.hash : undefined} select={select} />)}
              {!repositories.length && <p className="p-2 text-xs text-muted-foreground">No Git repository available.</p>}
            </DropdownMenu.SubContent></DropdownMenu.Portal>
          </DropdownMenu.Sub>
        </WorkspaceMenu></DropdownMenu.Portal>
      </DropdownMenu.Root>
      {!!repositories.length && <GitMenu side="bottom" trees={owner ? [owner] : trees} checkoutInUse={runner?.checkoutInUse} />}
    </header>
    {source === "turn" || source === "reply" ? <ReviewFileList key={selected?.id} files={turnFiles} review={review}
      renderDiff={file => <RecordedDiff key={file.patch?.hash} file={file} readPatch={runner?.readTurnPatch} />} empty="No file changes were recorded for this turn." />
      : typeof source === "object" ? owner ? <WorkspaceAccessContext.Provider value={owner.access}>
        <ReviewFileList key={source.rootKey + source.hash} files={history.files} empty={history.error ?? (history.loading ? "Loading commit…" : "No files changed in this folder.")}
          renderDiff={file => <FileDiff wrap directory={owner.root.directory} path={file.path} revision={{ stage: "unstaged", commit: source.hash }} />} />
      </WorkspaceAccessContext.Provider> : <p role="alert" className="p-3 text-xs">This commit’s checkout is unavailable.</p>
      : <Changes viewKey={JSON.stringify([session?.id, trees[0]?.root.computerId, source])} reported={session?.files ?? []}
        trees={trees} stageFilter={source === "uncommitted" ? undefined : source} openFile={openFile} />}
  </section>
}
