import { useEffect, useMemo, useRef, useState, type ComponentProps } from "react"
import { DropdownMenu } from "radix-ui"
import { TextWrapIcon, ArrowExpand01Icon, ArrowShrink01Icon, Add01Icon, ArrowDown01Icon, ArrowRight01Icon, Copy01Icon, GitCommitHorizontalIcon, GitPullRequestIcon, MinusSignIcon, Tick02Icon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { WorkspaceAccessContext } from "@/features/Hub"
import { summaryOf, type FileRoot, type Session, type TurnReview, type WorkbenchTab } from "@/features/Sessions"
import { visibleConversationTurns } from "@/shared/conversationHistory"
import type { WorkspaceRunner } from "@/shared/runner"
import { turnFileChanges } from "@/shared/turnFileChanges"
import { IconButton } from "@/components/IconButton"
import { ReviewDiff, ReviewFindContext, useReviewFind } from "./ReviewFind"
import { CommitActions } from "./CommitActions"
import { pendingPullRequest, usePullRequestRequests } from "./pullRequestRequests"
import { fileRootKey, sameFileRoot } from "../projectRoots"
import { Changes, changedFiles } from "./Changes"
import { CommitMenuItems, useCommitFiles, type ReviewCommit } from "./CommitReview"
import { TurnDiffTotals, UncommittedDiffTotals } from "./DiffCounts"
import { GitMenu } from "./GitMenu"
import { RecordedDiff, ReviewFileList } from "./TurnChanges"

const sources = [
  { id: "turn", label: "Last turn", icon: GitPullRequestIcon },
  { id: "uncommitted", label: "Uncommitted", icon: Copy01Icon },
  { id: "staged", label: "Staged", icon: Add01Icon },
  { id: "unstaged", label: "Unstaged", icon: MinusSignIcon },
] as const
type Source = typeof sources[number]["id"] | ReviewCommit

export function ChangesReview({ visible, tab, session, prWritingModelId, review, runner, trees, openFile, activeRoot, chooseLastTurn }: {
  visible: boolean
  tab?: Extract<WorkbenchTab, { kind: "panel"; id: "changes" }>
  chooseLastTurn: () => void
  session?: Session
  prWritingModelId?: string
  review?: TurnReview
  runner?: WorkspaceRunner
  activeRoot?: FileRoot
} & Pick<ComponentProps<typeof Changes>, "trees" | "openFile">) {
  const [choice, setChoice] = useState<{ tab?: object; review?: TurnReview; source: Source }>()
  // A turn still editing counts once it has recorded files, so Last turn follows the agent live; until then the previous completed turn stays.
  const { selected, liveFiles } = useMemo(() => {
    if (review) return { selected: session?.turns.find(turn => turn.id === review.turnId) }
    const turns = visibleConversationTurns(session?.turns ?? [], session?.history === "partial").reverse().filter(turn => !turn.pendingAdmission && !turn.error && !turn.stopped)
    const running = turns.find(turn => turn.runState === "starting" || turn.runState === "running")
    const files = running && turnFileChanges(running)
    if (files?.length) return { selected: running, liveFiles: files }
    return { selected: turns.find(turn => !turn.runState || turn.runState === "completed") }
  }, [session?.turns, session?.history, review])
  const turnFiles = useMemo(() => liveFiles ?? (selected ? turnFileChanges(selected) : []), [liveFiles, selected])
  // The tab title and source menu both use the current checkout totals.
  const pane = useRef<HTMLElement>(null)
  const polledTrees = useRef(trees)
  if (polledTrees.current.length !== trees.length || trees.some((tree, index) => tree !== polledTrees.current[index])) polledTrees.current = trees
  const stableTrees = polledTrees.current
  useEffect(() => {
    if (!visible) return
    let last = 0
    const poll = () => { if (!document.hidden && !pane.current?.closest("[inert]")) { last = Date.now(); stableTrees.forEach(tree => tree.poll()) } }
    // An unfocused window polls at most every 5 s, and catches up as soon as it regains focus.
    const tick = () => { if (document.hasFocus() || Date.now() - last >= 5_000) poll() }
    poll()
    const timer = window.setInterval(tick, stableTrees.some(tree => tree.access.remote(tree.root.directory)) ? 3_000 : 1_500)
    document.addEventListener("visibilitychange", poll)
    window.addEventListener("focus", poll)
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", poll); window.removeEventListener("focus", poll) }
  }, [stableTrees, visible])
  const [repositoryKey, setRepositoryKey] = useState<string>()
  const repositories = trees.filter(tree => tree.data?.repository)
  // `/pr` selects the chat's checkout so its Git action, and no other repository, picks up the request.
  const prRequest = usePullRequestRequests()
  const requestedRoot = session && pendingPullRequest(session.id)
  const requestedKey = requestedRoot && repositories.some(tree => sameFileRoot(tree.root, requestedRoot)) ? fileRootKey(requestedRoot) : undefined
  useEffect(() => { if (requestedKey) setRepositoryKey(requestedKey) }, [requestedKey, prRequest])
  const repository = repositories.find(tree => fileRootKey(tree.root) === (requestedKey ?? repositoryKey))
    ?? repositories.find(tree => activeRoot && fileRootKey(tree.root) === fileRootKey(activeRoot)) ?? repositories[0]
  const candidate = choice?.tab === tab && choice?.review === review ? choice?.source : undefined
  // Top-right Changes opens on live Uncommitted changes; reply cards and explicit Last turn switches open on Last turn.
  const defaultSource = review || tab?.source === "turn" ? "turn" : "uncommitted"
  const source = typeof candidate === "object" && (candidate.rootKey !== (repository && fileRootKey(repository.root)) || candidate.branch !== repository?.data?.branch)
    ? defaultSource : candidate ?? defaultSource
  const commit = typeof source === "object" ? source : undefined
  const owner = commit && repository
  const history = useCommitFiles(commit, owner)
  // Recorded turn files open only from the checkout that ran the turn, never a stand-in for it.
  const turnRoot = selected && session && runner?.previewRunRoot?.(session.id, selected.id)
  const turnTree = turnRoot ? trees.find(tree => sameFileRoot(tree.root, turnRoot)) : undefined
  const select = (next: Source) => {
    setChoice({ tab, review, source: next })
  }

  function counts(id: Source) {
    if (typeof id === "object") return <TurnDiffTotals compact files={history.files} />
    if (id === "turn") return <TurnDiffTotals compact files={turnFiles} />
    if (id === "uncommitted") return <UncommittedDiffTotals trees={trees} />
    const files = repositories.flatMap(tree => tree.data!.entries.flatMap(changedFiles)
      .filter(file => file.revision.stage === id).map(file => ({ path: file.path, additions: file.counts?.additions ?? undefined, deletions: file.counts?.deletions ?? undefined })))
    return <TurnDiffTotals compact files={files} incomplete={trees.some(tree => !tree.data || tree.data.truncated)} />
  }
  const find = useReviewFind()
  const recorded = source === "turn" || !!commit
  const [wrap, setWrap] = useState(false)
  const [bulk, setBulk] = useState<{ source: Source; review?: TurnReview; expanded: boolean }>()
  const currentBulk = bulk?.source === source && bulk.review === review ? bulk : undefined
  const expanded = currentBulk?.expanded ?? recorded
  const current = sources.find(option => option.id === source)
  // Keep a recorded review intact while a different turn streams in the chat.
  const readPatch = runner?.readTurnPatch
  const turnList = useMemo(() => source === "turn" && <ReviewFileList key={selected?.id + String(expanded) + JSON.stringify(review)} expanded={expanded} finding={find.active} files={turnFiles} review={review}
    checkout={turnTree && { directory: turnTree.root.directory, access: turnTree.access }}
    openFile={turnTree && (path => openFile(path, { stage: "unstaged" }, turnTree.root))}
    renderDiff={(file, order) => <RecordedDiff wrap={wrap} order={order} key={file.patch?.hash} file={file} readPatch={readPatch} />} empty="No file changes were recorded for this turn." />,
  [source, selected?.id, expanded, review, find.active, turnFiles, turnTree, openFile, wrap, readPatch])
  return <ReviewFindContext.Provider value={find}><section ref={pane} aria-label="Review changes" className="isolate flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
    <header className={`relative z-20 flex min-h-9 shrink-0 items-center gap-1 flex-wrap border-t border-border/30 bg-(--settings-surface) px-2 ${recorded ? "border-b" : ""}`}>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild><Button size="sm" variant="ghost" aria-label={`Review source: ${current?.label ?? commit?.subject ?? "Last turn"}`} className="min-w-0 justify-start gap-1.5 text-xs">
          <Icon icon={current?.icon ?? (commit ? GitCommitHorizontalIcon : GitPullRequestIcon)} size={14} />
          <span className="truncate">{current?.label ?? (commit ? commit.hash.slice(0, 7) : "Last turn")}</span>
          {counts(source)}<Icon icon={ArrowDown01Icon} size={12} />
        </Button></DropdownMenu.Trigger>
        <DropdownMenu.Portal><WorkspaceMenu align="start" variant="project" sideOffset={4}>
          <DropdownMenu.RadioGroup value={typeof source === "string" ? source : "commit"}>
            {sources.map(option => <DropdownMenu.RadioItem key={option.id} value={option.id} onSelect={() => { if (option.id === "turn" && review) chooseLastTurn(); else select(option.id) }} className="text-xs">
              <Icon icon={option.icon} size={14} />{option.label}{counts(option.id)}
              <DropdownMenu.ItemIndicator className="ms-auto"><Icon icon={Tick02Icon} size={14} /></DropdownMenu.ItemIndicator>
            </DropdownMenu.RadioItem>)}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Sub><DropdownMenu.SubTrigger className="text-xs"><Icon icon={GitCommitHorizontalIcon} size={14} />Commits<Icon icon={ArrowRight01Icon} className="ms-auto" size={12} /></DropdownMenu.SubTrigger>
            <DropdownMenu.Portal><DropdownMenu.SubContent className="z-50 max-h-[min(24rem,var(--radix-dropdown-menu-content-available-height))] w-72 max-w-[90vw] overflow-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md">
              {repository?.data?.branch && !repository.data.detached && <CommitMenuItems key={fileRootKey(repository.root)} tree={repository} selectedHash={commit?.hash} select={select} />}
              {repository?.data?.detached && <p className="p-2 text-xs text-muted-foreground">Check out a branch to browse its commits.</p>}
              {!repositories.length && <p className="p-2 text-xs text-muted-foreground">No Git repository available.</p>}
            </DropdownMenu.SubContent></DropdownMenu.Portal>
          </DropdownMenu.Sub>
        </WorkspaceMenu></DropdownMenu.Portal>
      </DropdownMenu.Root>
      {!!repositories.length && <GitMenu side="bottom" trees={trees} activeTree={repository} onRepository={tree => { setRepositoryKey(fileRootKey(tree.root)); if (commit) select(defaultSource) }} checkoutInUse={runner?.checkoutInUse} />}
      <div className="ms-auto flex items-center gap-0.5">
        {find.control}
        <IconButton size="icon-xs" label="Wrap lines" title="Wrap lines" aria-pressed={wrap} className="aria-pressed:bg-accent" onClick={() => setWrap(!wrap)}><Icon icon={TextWrapIcon} /></IconButton>
        <IconButton size="icon-xs" disabled={find.active} label={expanded ? "Collapse all diffs" : "Expand all diffs"} title={expanded ? "Collapse all diffs" : "Expand all diffs"} onClick={() => setBulk({ source, review, expanded: !expanded })}><Icon icon={expanded ? ArrowShrink01Icon : ArrowExpand01Icon} /></IconButton>
        {repository && <CommitActions key={fileRootKey(repository.root)} tree={repository} threadId={session?.id} runner={runner} modelId={prWritingModelId ?? session?.modelId ?? (session && summaryOf(session).lastTurn?.modelId)} locked={!!runner?.checkoutInUse?.(repository.root.computerId, repository.root.directory)} />}
      </div>
    </header>
    {source === "turn" ? turnList
      : typeof source === "object" ? owner ? <WorkspaceAccessContext.Provider value={owner.access}>
        <ReviewFileList key={source.rootKey + source.hash + expanded} expanded={expanded} finding={find.active} files={history.files} checkout={{ directory: owner.root.directory, access: owner.access }} openFile={path => openFile(path, { stage: "unstaged" }, owner.root)} empty={history.error ?? (history.loading ? "Loading commit…" : "No files changed in this folder.")}
          renderDiff={(file, order) => <ReviewDiff wrap={wrap} order={order} directory={owner.root.directory} path={file.path} revision={{ stage: "unstaged", commit: source.hash }} />} />
      </WorkspaceAccessContext.Provider> : <p role="alert" className="p-3 text-xs">This commit’s checkout is unavailable.</p>
      : <Changes finding={find.active} key={String(source)} bulk={currentBulk} wrap={wrap} viewKey={JSON.stringify([session?.id, trees[0]?.root.computerId, source])} reported={session?.files ?? []}
        trees={trees} stageFilter={source === "uncommitted" ? undefined : source} openFile={openFile} />}
  </section></ReviewFindContext.Provider>
}
