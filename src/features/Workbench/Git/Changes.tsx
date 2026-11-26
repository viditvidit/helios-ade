import { Add01Icon, ArrowRight01Icon, ArrowUpRight01Icon, MinusSignIcon, ReloadIcon } from "@hugeicons/core-free-icons"
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react"
import { useWorkbenchViewState } from "../useWorkbenchViewState"
import { useId, useMemo } from "react"
import { Icon } from "@/components/ui/icon"
import { IconButton } from "@/components/IconButton"
import { ScrollEdges } from "@/components/ScrollEdges"
import { WorkspaceAccessContext } from "@/features/Hub"
import { projectName } from "@/features/Sessions"
import { fileRootKey } from "../projectRoots"
import type { FileRoot } from "@/features/Sessions"
import type { Change } from "@/shared/runner"
import { FileDiff } from "../Files/FileDiff"
import type { ChangeStage, FileRevision } from "../Files/FileDiff"
import { FileTypeIcon, fileName } from "../Files/FileTypeIcon"
import { workingTreeTotals, workingTreeChangeCount } from "./projectGit"
import type { Counts, GitChange, GitChanges, IndexAction, WorkingTree } from "./projectGit"
import { parseProjectSearch, ProjectSearchInput, useProjectSearch } from "../Files/ProjectSearch"

type ChangedFile = { path: string; revision: FileRevision; counts: Counts | null; deleted: boolean; moved?: boolean; canOpen: boolean }

const stages = [{ stage: "staged", label: "Staged" }, { stage: "unstaged", label: "Unstaged" }] as const

function changedFiles(change: GitChange): ChangedFile[] {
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

export function DiffCounts({ additions, deletions, label, compact }: Counts & { label?: string; compact?: boolean }) {
  if (additions == null || deletions == null || !Number.isFinite(additions) || !Number.isFinite(deletions) || (compact && !additions && !deletions)) return null
  return <span className="inline-flex shrink-0 gap-[5px] font-mono text-[length:11px]/[1.4] font-semibold tabular-nums" role="group" aria-label={(label ? label + ": " : "") + additions + " additions, " + deletions + " deletions"}>
    {(!compact || additions > 0) && <span className="text-(--diff-additions)" aria-hidden="true">+{additions.toLocaleString()}</span>}
    {(!compact || deletions > 0) && <span className="text-(--diff-deletions)" aria-hidden="true">−{deletions.toLocaleString()}</span>}
  </span>
}

function ExpandedDiff({ id, directory, entry, refreshKey }: {
  id: string; directory: string; entry: ChangedFile; refreshKey: number
}) {
  const reduceMotion = useReducedMotion()
  const present = useIsPresent()
  const transition = { duration: reduceMotion ? 0 : .2, ease: [.2, 0, 0, 1] as const }
  return <motion.div id={id} data-diff-reveal className="flex max-h-[min(340px,48dvh)] flex-col overflow-hidden rounded-b-[calc(var(--radius-lg)-1px)]" inert={!present} aria-hidden={!present || undefined}
    initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }}
    exit={{ height: 0, opacity: 0 }} transition={transition}>
    <div className="min-h-0 overflow-auto overscroll-contain border-t border-border/30 pb-1" role="region" aria-label={"Diff for " + entry.path}>
      <FileDiff key={refreshKey} directory={directory} path={entry.path} revision={entry.revision} />
    </div>
  </motion.div>
}

function ChangeRow({ directory, entry, expanded, refreshKey, toggle, openFile, stageFile, busy, updatingIndex }: {
  directory: string; entry: ChangedFile; expanded: boolean; refreshKey: number
  toggle: () => void; openFile: (path: string, revision: FileRevision) => void
  stageFile?: () => void; busy: boolean; updatingIndex: boolean
}) {
  const id = useId()
  const name = fileName(entry.path)
  const folder = entry.path.slice(0, entry.path.length - name.length)
  const pathHint = entry.revision.previousPath ? entry.revision.previousPath + " → " + entry.path : entry.path
  const staged = entry.revision.stage === "staged"
  return <li className="group/change-card my-0.5 rounded-lg border border-transparent data-expanded:mb-1.5 data-expanded:border-border/30 data-expanded:bg-card has-[[data-diff-reveal]]:mb-1.5 has-[[data-diff-reveal]]:border-border/30 has-[[data-diff-reveal]]:bg-card" data-expanded={expanded || undefined}>
    <div className="group/change-row relative isolate flex min-h-7 items-center gap-[3px] rounded-[calc(var(--radius-lg)-1px)] px-2.5 group-data-expanded/change-card:rounded-b-none has-[[data-change-action]:hover]:bg-accent">
      <button type="button" data-change-action className="absolute inset-0 cursor-pointer rounded-[inherit]" aria-labelledby={id + "-name"} aria-description={pathHint}
        aria-expanded={expanded} aria-controls={expanded ? id : undefined} onClick={toggle} />
      <span className="pointer-events-none relative flex min-w-0 items-center gap-1.5 text-[length:13px]/[18px]">
        <FileTypeIcon path={entry.path} />
        <span className="flex min-w-0 items-baseline">
          {expanded && folder && <span className="min-w-0 overflow-hidden text-ellipsis text-muted-foreground" aria-hidden="true">{folder}</span>}
          <span id={id + "-name"} className={`min-w-0 truncate ${expanded && folder ? "max-w-[65%] shrink-0" : ""}`}>{name}</span>
        </span>
      </span>
      {entry.canOpen && <IconButton data-change-action className="relative z-1 [&:not(:hover,:focus-visible)]:text-muted-foreground [@media(hover:hover)_and_(pointer:fine)]:group-[:not(:hover,:focus-within)]/change-row:pointer-events-none [@media(hover:hover)_and_(pointer:fine)]:group-[:not(:hover,:focus-within)]/change-row:opacity-0" label={"Open " + name} size="icon-xs" disabled={updatingIndex} onClick={() => openFile(entry.path, entry.revision)}>
        <Icon icon={ArrowUpRight01Icon} size={14} />
      </IconButton>}
      <span className="pointer-events-none relative ms-auto flex shrink-0 items-center gap-[7px]">
        {entry.deleted ? <span className="text-[length:11px] text-muted-foreground data-[kind=deleted]:text-(--diff-deletions)" data-kind="deleted">Deleted</span> : <>
          {entry.moved && <span className="text-[length:11px] text-muted-foreground data-[kind=deleted]:text-(--diff-deletions)">Moved</span>}
          {entry.counts && <DiffCounts {...entry.counts} compact />}
        </>}
      </span>
      {stageFile && <IconButton data-change-action className="relative z-1 [&:not(:hover,:focus-visible)]:text-muted-foreground disabled:pointer-events-auto" label={(staged ? "Unstage " : "Stage ") + name} size="icon-xs"
        disabled={busy || updatingIndex} onClick={stageFile}>
        <Icon icon={staged ? MinusSignIcon : Add01Icon} size={14} />
      </IconButton>}
    </div>
    <AnimatePresence initial={false}>
      {expanded && (updatingIndex ? <p id={id} role="status" className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive">Updating Git index…</p>
        : <ExpandedDiff id={id} directory={directory} entry={entry} refreshKey={refreshKey} />)}
    </AnimatePresence>
  </li>
}

function entryKey(entry: ChangedFile) {
  return entry.revision.stage + ":" + entry.path
}

export function Changes({ viewKey, reported, openFile, trees }: {
  viewKey: string
  reported: Change[]
  openFile: (path: string, revision: FileRevision, root: FileRoot) => void
  trees: WorkingTree[]
}) {
  const [query, setQuery] = useWorkbenchViewState(viewKey + ":changes-query", "")
  const fileCount = trees.reduce((sum, tree, index) => sum + workingTreeChangeCount(tree.data, index === 0 ? reported : []), 0)
  const counts = trees.map((tree, index) => tree.data?.repository ? workingTreeTotals(tree.data) :
    index === 0 && reported.length ? reported.reduce((sum, file) => ({
      additions: sum.additions + file.additions, deletions: sum.deletions + file.deletions,
    }), { additions: 0, deletions: 0 }) : undefined)
  const totals = counts.reduce<{ additions: number; deletions: number }>((sum, count) => ({
    additions: sum.additions + (count?.additions ?? 0), deletions: sum.deletions + (count?.deletions ?? 0),
  }), { additions: 0, deletions: 0 })
  return <div className="flex min-h-0 flex-[1_1_auto] flex-col">
    <div className="shrink-0 pb-[7px]">
      <div className="flex min-h-[38px] items-center gap-[7px] px-3 text-[12px] text-muted-foreground flex-wrap py-1">
        <div className="flex flex-1 flex-wrap items-center gap-x-2.5 gap-y-1.5 font-medium text-foreground">
          <span>{fileCount} changed {fileCount === 1 ? "file" : "files"}</span>
          {fileCount > 0 && counts.some(Boolean) && <DiffCounts {...totals} label="Line totals" />}
        </div>
        <IconButton label="Refresh changes" title="Refresh changes" onClick={() => trees.forEach(tree => tree.refresh())} size="icon-xs"
          className="focus-visible:ring-2 focus-visible:ring-ring"><Icon icon={ReloadIcon} size={14} /></IconButton>
      </div>
      <ProjectSearchInput target="changed files" query={query} setQuery={setQuery} />
    </div>
    <ScrollEdges sidebar fill label="Changed files">
      {trees.map((tree, index) => <WorkspaceAccessContext.Provider key={fileRootKey(tree.root)} value={tree.access}>
        <section aria-label={tree.root.directory}>
          {trees.length > 1 && <h3 className="px-3 pt-3 text-xs font-medium" title={tree.root.directory}>{projectName(tree.root.directory)}</h3>}
          <CheckoutChanges workingTree={tree} viewKey={viewKey + fileRootKey(tree.root)} query={query}
            reported={index === 0 ? reported : []} openFile={(path, revision) => openFile(path, revision, tree.root)} />
        </section>
      </WorkspaceAccessContext.Provider>)}
    </ScrollEdges>
  </div>
}

function CheckoutChanges({ workingTree, viewKey, reported, query, openFile }: {
  workingTree: WorkingTree; viewKey: string; reported: Change[]; query: string
  openFile: (path: string, revision: FileRevision) => void
}) {
  const { data, error, actionError, revision, staging } = workingTree
  const directory = workingTree.root.directory
  const [expanded, setExpanded] = useWorkbenchViewState<ReadonlySet<string>>(viewKey + ":expanded", new Set())
  const [collapsed, setCollapsed] = useWorkbenchViewState<ReadonlySet<ChangeStage>>(viewKey + ":collapsed", new Set())
  const groupId = useId()
  const useReported = !data?.repository && reported.length > 0
  const savedEntries = useMemo<ChangedFile[]>(() => useReported ? reported.map((file) => ({
    path: file.file, revision: { stage: "unstaged", reportedPatch: file.patch }, counts: file,
    deleted: file.status === "deleted", canOpen: file.status !== "deleted",
  })) : (data?.entries ?? []).flatMap(changedFiles), [data?.entries, reported, useReported])
  const entries = staging.reduce(moveIndexEntry, savedEntries)
  const paths = useMemo(() => [...new Set(savedEntries.filter((entry) => !entry.deleted).map((entry) => entry.path))], [savedEntries])
  const { term, scope } = parseProjectSearch(query)
  const nameTerm = term.toLowerCase()
  const search = useProjectSearch(directory, scope === "contents" ? term : "", scope, revision, paths)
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
        const groupOpen = !collapsed.has(stage)
        const group = groupId + "-" + stage
        return <section key={stage}>
          <div className="mx-2 flex min-h-[30px] items-center rounded-md">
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
          <ul id={group} className="px-2 pt-0.5 pb-2" hidden={!groupOpen}>
            {files.map((entry) => {
              const key = entryKey(entry)
              return <ChangeRow key={key} directory={directory} entry={entry} refreshKey={revision} expanded={expanded.has(key)}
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
        : <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive grid flex-1 place-content-center text-center">{data.repository ? "No uncommitted changes." : "This project isn’t a Git repository."}</p>}
      {data?.truncated && <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive">Showing the first {data.entries.length} changed files.</p>}
      {search.data?.limited && <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive">Content search was limited by file size.</p>}
  </>
}
