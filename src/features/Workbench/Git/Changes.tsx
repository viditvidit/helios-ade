import { DiffCounts } from "./DiffCounts"
import { Add01Icon, ArrowRight01Icon, ArrowUpRight01Icon, MinusSignIcon, ReloadIcon } from "@hugeicons/core-free-icons"
import { useWorkbenchViewState } from "../useWorkbenchViewState"
import { useEffect, useId, useMemo, useRef } from "react"
import { Icon } from "@/components/ui/icon"
import { CopyButton } from "@/components/CopyButton"
import { IconButton } from "@/components/IconButton"
import { OpenInEditor } from "../Files/OpenInEditor"
import { ScrollEdges } from "@/components/ScrollEdges"
import { WorkspaceAccessContext } from "@/features/Hub"
import { projectName } from "@/features/Sessions"
import { fileRootKey } from "../projectRoots"
import type { FileRoot } from "@/features/Sessions"
import type { Change } from "@/shared/runner"
import { ReviewDiff } from "./ReviewFind"
import type { ChangeStage, FileRevision } from "../Files/FileDiff"
import { FileTypeIcon, fileName } from "../Files/FileTypeIcon"
import type { Counts, GitChange, GitChanges, IndexAction, WorkingTree } from "./projectGit"
import { parseProjectSearch, ProjectSearchInput, useProjectSearch } from "../Files/ProjectSearch"

type ChangedFile = { path: string; revision: FileRevision; counts: Counts | null; deleted: boolean; moved?: boolean; canOpen: boolean }

const stages = [{ stage: "staged", label: "Staged" }, { stage: "unstaged", label: "Unstaged" }] as const

export function changedFiles(change: GitChange): ChangedFile[] {
  const { path, index, worktree } = change
  const conflicted = ["DD", "AU", "UD", "UA", "DU", "AA", "UU"].includes(index + worktree)
  return stages.flatMap(({ stage }) => {
    const staged = stage === "staged"
    const status = staged ? index : worktree
    if (status === " " || (staged && (status === "?" || conflicted))) return []
    return [{
      path,
      revision: { stage, untracked: index === "?", previousPath: /[RC]/.test(status) ? change.previous_path ?? undefined : undefined },
      counts: staged ? change.staged_counts : change.unstaged_counts,
      deleted: change.deleted && (status === "D" || conflicted),
      moved: status === "R",
      canOpen: staged ? status !== "D" : !change.deleted,
    }]
  })
}

export function workingTreeFileRevision(data: GitChanges, path: string, stage: ChangeStage) {
  return data.entries.filter((change) => change.path === path).flatMap(changedFiles)
    .find((entry) => entry.revision.stage === stage)?.revision
}

function moveIndexEntry(entries: ChangedFile[], { kind, path }: IndexAction): ChangedFile[] {
  const target = kind === "stage" ? "staged" : "unstaged"
  const source = entries.find(entry => entry.path === path && entry.revision.stage !== target)
  if (!source) return entries
  const existing = entries.find(entry => entry.path === path && entry.revision.stage === target)
  const workingCopy = target === "unstaged" && existing ? existing : source
  return entries.flatMap(entry => {
    if (entry.path !== path) return [entry]
    if (entry !== source) return []
    const rename = source.moved ? source : existing?.moved ? existing : undefined
    return [{
      ...workingCopy,
      revision: { stage: target, previousPath: rename?.revision.previousPath },
      moved: rename?.moved,
      counts: existing ? null : source.counts,
    }]
  })
}

function ExpandedDiff({ wrap, group, order, id, directory, entry, refreshKey }: {
  group: number; order: number; wrap: boolean; id: string; directory: string; entry: ChangedFile; refreshKey: number
}) {
  // The whole diff shows in place, like the Last turn review; the list itself scrolls.
  return <div id={id} className="border-t border-border/30 bg-background" role="region" aria-label={"Diff for " + entry.path}>
    <ReviewDiff group={group} order={order} wrap={wrap} refreshKey={refreshKey} directory={directory} path={entry.path} revision={entry.revision} />
  </div>
}

function ChangeRow({ wrap, group, order, directory, entry, expanded, refreshKey, toggle, openFile, stageFile, busy, updatingIndex }: {
  group: number; order: number; wrap: boolean; directory: string; entry: ChangedFile; expanded: boolean; refreshKey: number
  toggle: () => void; openFile: (path: string, revision: FileRevision) => void
  stageFile?: () => void; busy: boolean; updatingIndex: boolean
}) {
  const id = useId()
  const name = fileName(entry.path)
  const folder = entry.path.slice(0, entry.path.length - name.length)
  const pathHint = entry.revision.previousPath ? entry.revision.previousPath + " → " + entry.path : entry.path
  const staged = entry.revision.stage === "staged"
  const reveal = "opacity-0 group-hover/change-row:opacity-100 group-focus-within/change-row:opacity-100"
  return <li className="border-b border-border/30" data-expanded={expanded || undefined}>
    <div className="group/change-row sticky top-0 z-10 isolate flex min-h-8 items-center gap-1.5 bg-(--settings-surface) px-2 py-1 has-[[data-change-action]:hover]:bg-accent">
      <button type="button" data-change-action className="absolute inset-0 cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring" aria-labelledby={id + "-name"} aria-description={pathHint}
        aria-expanded={expanded} aria-controls={expanded ? id : undefined} onClick={toggle} />
      <span className="pointer-events-none relative flex min-w-0 items-center gap-1.5 select-none text-xs">
        <Icon icon={ArrowRight01Icon} size={12} className={`shrink-0 text-muted-foreground ${expanded ? "rotate-90" : ""}`} />
        <FileTypeIcon path={entry.path} />
        <bdi dir="ltr" id={id + "-name"} className="min-w-0 wrap-anywhere">
          {folder && <span className="text-muted-foreground">{folder}</span>}{name}
        </bdi>
      </span>
      <span className={`relative ${reveal}`}><CopyButton content="file path" text={entry.path} /></span>
      {entry.canOpen && <IconButton data-change-action className="relative z-1 [&:not(:hover,:focus-visible)]:text-muted-foreground [@media(hover:hover)_and_(pointer:fine)]:group-[:not(:hover,:focus-within)]/change-row:pointer-events-none [@media(hover:hover)_and_(pointer:fine)]:group-[:not(:hover,:focus-within)]/change-row:opacity-0" label={"Open " + name} size="icon-xs" disabled={updatingIndex} onClick={() => openFile(entry.path, entry.revision)}>
        <Icon icon={ArrowUpRight01Icon} size={14} />
      </IconButton>}
      {entry.canOpen && <span className={`relative flex items-center has-[[role=alert]]:opacity-100 ${reveal}`}>
        <OpenInEditor compact directory={directory} path={entry.path} />
      </span>}
      <span className="pointer-events-none relative ms-auto flex shrink-0 items-center gap-[7px] ps-2">
        {entry.deleted ? <span className="text-[length:11px] text-(--diff-deletions)">Deleted</span> : <>
          {entry.moved && <span className="text-[length:11px] text-muted-foreground">Moved</span>}
          {entry.counts && <DiffCounts {...entry.counts} compact />}
        </>}
      </span>
      {stageFile && <IconButton data-change-action className="relative z-1 [&:not(:hover,:focus-visible)]:text-muted-foreground disabled:pointer-events-auto" label={(staged ? "Unstage " : "Stage ") + name} size="icon-xs"
        disabled={busy || updatingIndex} onClick={stageFile}>
        <Icon icon={staged ? MinusSignIcon : Add01Icon} size={14} />
      </IconButton>}
    </div>
      {expanded && (updatingIndex ? <p id={id} role="status" className="border-t border-border/30 px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground">Updating Git index…</p>
        : <ExpandedDiff group={group} order={order} wrap={wrap} id={id} directory={directory} entry={entry} refreshKey={refreshKey} />)}
  </li>
}

function entryKey(entry: ChangedFile) {
  return entry.revision.stage + ":" + entry.path
}

export function Changes({ viewKey, reported, openFile, trees, stageFilter, bulk, wrap, finding }: {
  bulk?: { expanded: boolean }; wrap: boolean; finding: boolean
  stageFilter?: ChangeStage
  viewKey: string
  reported: Change[]
  openFile: (path: string, revision: FileRevision, root: FileRoot) => void
  trees: WorkingTree[]
}) {
  const [query, setQuery] = useWorkbenchViewState(viewKey + ":changes-query", "")
  return <div className="flex min-h-0 flex-[1_1_auto] flex-col">
    <div className="shrink-0 pb-[7px]">
      <div className="flex min-h-[38px] items-center gap-1 pe-3 py-1 [&>div]:min-w-0 [&>div]:flex-1">
        <ProjectSearchInput target="changed files" query={query} setQuery={setQuery} />
        <IconButton label="Refresh changes" title="Refresh changes" onClick={() => trees.forEach(tree => tree.refresh())} size="icon-xs"
          className="focus-visible:ring-2 focus-visible:ring-ring"><Icon icon={ReloadIcon} size={14} /></IconButton>
      </div>
    </div>
    <ScrollEdges fill label="Changed files">
      {trees.map((tree, index) => <WorkspaceAccessContext.Provider key={fileRootKey(tree.root)} value={tree.access}>
        <section aria-label={tree.root.directory}>
          {trees.length > 1 && <h3 className="px-3 pt-3 text-xs font-medium" title={tree.root.directory}>{projectName(tree.root.directory)}</h3>}
          <CheckoutChanges checkoutIndex={index} finding={finding} wrap={wrap} bulk={bulk} stageFilter={stageFilter} workingTree={tree} viewKey={viewKey + fileRootKey(tree.root)} query={query}
            reported={index === 0 ? reported : []} openFile={(path, revision) => openFile(path, revision, tree.root)} />
        </section>
      </WorkspaceAccessContext.Provider>)}
    </ScrollEdges>
  </div>
}

function CheckoutChanges({ workingTree, viewKey, reported, query, openFile, stageFilter, bulk, wrap, checkoutIndex, finding }: {
  checkoutIndex: number
  bulk?: { expanded: boolean }; wrap: boolean; finding: boolean
  stageFilter?: ChangeStage
  workingTree: WorkingTree; viewKey: string; reported: Change[]; query: string
  openFile: (path: string, revision: FileRevision) => void
}) {
  const { data, error, actionError, diffRevision, staging } = workingTree
  const directory = workingTree.root.directory
  useEffect(() => {
    const poll = () => { if (!document.hidden) workingTree.poll() }
    poll()
    const timer = window.setInterval(poll, workingTree.access.remote(directory) ? 3_000 : 1_500)
    document.addEventListener("visibilitychange", poll)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", poll)
    }
  }, [workingTree, directory])
  const [expanded, setExpanded] = useWorkbenchViewState<ReadonlySet<string>>(viewKey + ":expanded", new Set())
  const [collapsed, setCollapsed] = useWorkbenchViewState<ReadonlySet<ChangeStage>>(viewKey + ":collapsed", new Set())
  const groupId = useId()
  const useReported = !data?.repository && reported.length > 0
  const savedEntries = useMemo<ChangedFile[]>(() => useReported ? reported.map((file) => ({
    path: file.file, revision: { stage: "unstaged", reportedPatch: file.patch }, counts: file,
    deleted: file.status === "deleted", canOpen: file.status !== "deleted",
  })) : (data?.entries ?? []).flatMap(changedFiles), [data?.entries, reported, useReported])
  const appliedBulk = useRef<typeof bulk>(undefined)
  useEffect(() => {
    if (!bulk || appliedBulk.current === bulk || !savedEntries.length) return
    appliedBulk.current = bulk
    setExpanded(new Set(bulk.expanded ? savedEntries.map(entryKey) : []))
    setCollapsed(new Set())
  }, [bulk, savedEntries, setCollapsed, setExpanded])
  const entries = staging.reduce(moveIndexEntry, savedEntries).filter(entry => !stageFilter || entry.revision.stage === stageFilter)
  const paths = useMemo(() => [...new Set(savedEntries.filter((entry) => !entry.deleted).map((entry) => entry.path))], [savedEntries])
  const { term, scope } = parseProjectSearch(query)
  const nameTerm = term.toLowerCase()
  const search = useProjectSearch(directory, scope === "contents" ? term : "", scope, diffRevision, paths)
  const contentMatches = new Set(search.data?.entries.map(({ path }) => path))
  const visible = !term ? entries : entries.filter((entry) => scope === "names"
    ? entry.path.toLowerCase().includes(nameTerm) || entry.revision.previousPath?.toLowerCase().includes(nameTerm)
    : contentMatches.has(entry.path))
  return <>
      {actionError && <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive whitespace-pre-line" role="alert">{actionError}</p>}
      {error && <div className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive" role="alert">
        <p className="font-medium">Couldn’t read Git status</p>
        <p className="whitespace-pre-line">{error.replace(/^Error:\s*/, "")}</p>
      </div>}
      {visible.length > 0 ? stages.map(({ stage, label }) => {
        const files = visible.filter((entry) => entry.revision.stage === stage)
        if (!files.length) return null
        const groupOpen = finding || !collapsed.has(stage)
        const group = groupId + "-" + stage
        return <section key={stage}>
          <div className="flex min-h-[30px] items-center border-b border-border/30 px-1">
            <button type="button" className="flex flex-1 items-center gap-1.5 self-stretch rounded-[inherit] px-[7px] text-start text-[12px] font-medium text-muted-foreground hover:text-foreground aria-expanded:[&>svg]:rotate-90" aria-controls={group} aria-expanded={groupOpen}
              onClick={() => setCollapsed((current) => {
                const next = new Set(current)
                if (next.has(stage)) next.delete(stage)
                else next.add(stage)
                return next
              })}>
              <Icon icon={ArrowRight01Icon} size={14} />{useReported ? "Reported changes" : label}<span className="tabular-nums opacity-70">{files.length}</span>
            </button>
          </div>
          <ul id={group} hidden={!groupOpen}>
            {files.map((entry, order) => {
              const key = entryKey(entry)
              return <ChangeRow group={checkoutIndex * 2 + Number(stage === "unstaged")} order={order} wrap={wrap} key={key} directory={directory} entry={entry} refreshKey={diffRevision} expanded={finding || expanded.has(key)}
                toggle={() => setExpanded((current) => {
                  const next = new Set(current)
                  if (next.has(key)) next.delete(key)
                  else next.add(key)
                  return next
                })} openFile={openFile} busy={workingTree.exclusiveBusy}
                updatingIndex={staging.some(move => move.path === entry.path || move.previousPath === entry.path)}
                stageFile={data?.repository ? () => workingTree.stage({
                  kind: stage === "staged" ? "unstage" : "stage",
                  path: entry.path,
                  previousPath: entry.moved ? entry.revision.previousPath : undefined,
                }) : undefined} />
            })}
          </ul>
        </section>
      }) : search.error ? <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive" role="alert">{search.error}</p>
        : error && !useReported ? null
        : search.pending ? <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive" role="status">Searching changed files…</p>
        : term && entries.length > 0 ? <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive grid flex-1 place-content-center text-center" role="status">No matching changed files.</p>
        : !data ? <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive" role="status">Checking Git changes…</p>
        : <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive grid flex-1 place-content-center text-center">{data.repository ? `No ${stageFilter ?? "uncommitted"} changes.` : "This project isn’t a Git repository."}</p>}
      {data?.truncated && <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive">Showing the first {data.entries.length} changed files.</p>}
      {search.data?.limited && <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive">Content search was limited by file size.</p>}
  </>
}
