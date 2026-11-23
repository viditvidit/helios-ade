import { ArrowDownDoubleIcon, ArrowUpDoubleIcon } from "@hugeicons/core-free-icons"
import { WorkspaceAccessContext, useWorkspaceAccess } from "@/features/Hub/workspaceAccess"
import { useReducedMotion } from "motion/react"
import { lazy, Suspense, useContext, useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { ScrollEdges } from "@/components/ScrollEdges"
import {
  TreeExpander, TreeIcon, TreeLabel, TreeNode, TreeNodeContent, TreeNodeTrigger,
  TreeProvider, TreeView,
} from "@/components/ui/file-tree"
import { FileTypeIcon, fileType } from "./FileTypeIcon"
import { FileFind } from "./FileFind"
import { DiffSource, useFileDiff } from "./FileDiff"
import type { FileRevision } from "./FileDiff"
import { useProjectRead } from "./useProjectRead"
import type { TextPreview } from "./useProjectRead"
import type { SourceMatch } from "./CodeLines"
import { IconButton } from "@/components/IconButton"
import type { WorkspaceAccess } from "@/shared/hosts"
import type { FileRoot } from "@/features/Sessions/workspaceState"
import { projectName } from "@/features/Sessions"
import { parseProjectSearch, ProjectSearchInput, useProjectSearch } from "./ProjectSearch"
import { ChatImage, isImagePath } from "@/features/Conversations/ChatImage"
import { fileRootKey, ProjectRoots, sameFileRoot } from "./projectRoots"

const FileSource = lazy(() => import("./FileSource").then(({ FileSource }) => ({ default: FileSource })))
const FileMarkdown = lazy(() => import("./FileSource").then(({ FileMarkdown }) => ({ default: FileMarkdown })))

type FileList = { entries: { name: string; directory: boolean; ignored?: boolean }[]; truncated: boolean }

export function ProjectFile({ directory, path, revision, staged, refreshKey, fragment, openFile }: {
  directory: string; path: string; revision?: FileRevision; staged?: true; refreshKey: number; fragment?: string; openFile: (path: string, fragment?: string) => void
}) {
  const image = isImagePath(path) && !staged
  const { data, error, refresh, revision: previewRevision } = useProjectRead<TextPreview>("project_file", image ? undefined : directory, path, { staged: staged && revision?.stage === "staged" }, refreshKey)
  const [diff, setDiff] = useState(false)
  const showDiff = diff && revision !== undefined
  const diffSource = useFileDiff(directory, path, showDiff ? revision : undefined, true, data, refreshKey)
  const [wrap, setWrap] = useState(false)
  const [preview, setPreview] = useState(true)
  const [match, setMatch] = useState<SourceMatch>()
  const type = fileType(path)
  const markdown = type.grammar === "markdown"
  const showPreview = markdown && preview && !showDiff
  const searchText = showDiff ? diffSource.view?.text ?? "" : data?.text ?? ""
  const loading = <p className="inspector-note" role="status">Opening file…</p>

  return <>
    <div className="inspector-toolbar file-toolbar">
      <FileTypeIcon path={path} /><span className="truncate">{path}</span>
      {revision && <Button type="button" variant="ghost" size="xs" aria-pressed={showDiff} onClick={() => setDiff(!diff)}>Show diff</Button>}
      {markdown && !showDiff && <Button type="button" variant="ghost" size="xs" aria-pressed={showPreview} onClick={() => setPreview(!preview)}>Preview</Button>}
      <Button type="button" variant="ghost" size="xs" aria-pressed={!showPreview && wrap} disabled={!searchText} onClick={() => {
        if (showPreview) setPreview(false)
        setWrap(showPreview || !wrap)
      }}>Wrap</Button>
      <FileFind text={searchText} showSource={() => { if (showPreview) setPreview(false) }} onMatch={setMatch} />
      <Button type="button" variant="ghost" size="xs" onClick={() => {
        refresh()
        if (showDiff) diffSource.refresh()
      }}>Refresh</Button>
    </div>
    <div className="file-viewer">
      {showDiff ? <DiffSource {...diffSource} grammar={type.grammar} wrap={wrap} match={match} />
        : image ? <div className="overflow-auto p-4"><ChatImage key={`${refreshKey}:${previewRevision}`} directory={directory} source={path} alt={path} /></div>
        : error ? <p role="alert" className="inspector-note">{error}</p>
        : !data ? loading
        : data.text === null ? <p className="inspector-note">Text preview is unavailable for this file.</p>
        : !data.text ? <p className="inspector-note">Empty file.</p>
        : <Suspense fallback={loading}>{showPreview
            ? <FileMarkdown text={data.text} path={path} fragment={fragment} openFile={openFile} />
            : <FileSource text={data.text} grammar={type.grammar} wrap={wrap} match={match} />}
          </Suspense>}
      {!showDiff && data?.truncated && <p className="inspector-note">Showing the first 128 KB.</p>}
    </div>
  </>
}

function ProjectBranch({ directory, folder = "", level = 0, openFile, listings }: {
  directory: string; folder?: string; level?: number; openFile: (path: string) => void; listings: ReadonlyMap<string, FileList>
}) {
  const cached = listings.get(folder)
  const { data: loaded, error, refresh } = useProjectRead<FileList>("project_files", cached ? undefined : directory, folder)
  const data = cached ?? loaded
  const noteStyle = { paddingInlineStart: `min(${12 + level * 14}px, 35%)` }

  return <>
    {error ? <div className="inspector-note" style={noteStyle}>
      <p role="alert" className="text-destructive">{error}</p>
      <Button variant="ghost" size="xs" onClick={refresh}>Try again</Button>
    </div> : data ? <>
      {data.entries.map((entry) => {
        const path = folder ? `${folder}/${entry.name}` : entry.name
        return <TreeNode key={path} nodeId={path} level={level}>
          <TreeNodeTrigger className="project-tree-row" data-hidden={entry.ignored || (entry.directory && entry.name.startsWith(".")) || undefined} hasChildren={entry.directory}
            onClick={entry.directory ? undefined : () => openFile(path)}>
            <TreeExpander hasChildren={entry.directory} className="text-muted-foreground" />
            <TreeIcon hasChildren={entry.directory} className="text-muted-foreground" icon={entry.directory ? undefined : <FileTypeIcon path={path} />} />
            <TreeLabel>{entry.name}</TreeLabel>
          </TreeNodeTrigger>
          {entry.directory && <TreeNodeContent hasChildren>
            <ProjectBranch directory={directory} folder={path} level={level + 1} openFile={openFile} listings={listings} />
          </TreeNodeContent>}
        </TreeNode>
      })}
      {!data.entries.length && <p className={folder ? "inspector-note" : "inspector-note workbench-empty"}
        style={folder ? noteStyle : undefined}>This folder is empty.</p>}
      {data.truncated && <p className="inspector-note" style={noteStyle}>Showing up to 500 entries.</p>}
    </> : <p className="inspector-note" style={noteStyle} role="status">Loading files…</p>}
  </>
}

export function ProjectFiles({ directory, roots, activeRoot, revealedFolder, accessFor, openFile, onRefresh, revision }: {
  directory: string; roots: FileRoot[]; activeRoot?: FileRoot; accessFor: (root: FileRoot) => WorkspaceAccess | undefined
  revealedFolder?: { root: FileRoot; path: string }
  openFile: (path: string, root?: FileRoot) => void; onRefresh: () => void; revision: number
}) {
  const inherited = useWorkspaceAccess()
  const project = useContext(ProjectRoots)
  const [query, setQuery] = useState("")
  useEffect(() => { if (revealedFolder) setQuery("") }, [revealedFolder])
  const searching = Boolean(parseProjectSearch(query).term)
  const grouped = roots.length > 1
  return <div className="workbench-list-pane">
    <div className="workbench-list-header">
      <ProjectSearchInput target="project files" query={query} setQuery={setQuery} />
    </div>
    <ScrollEdges label={searching ? "File search results" : "Project file tree"}>
      {(roots.length ? roots : [undefined]).map(root => {
        const key = root ? fileRootKey(root) : directory
        const access = root ? accessFor(root) : inherited
        const current = sameFileRoot(root, activeRoot)
        const location = root && project?.nameFor(root)
        return <WorkspaceAccessContext.Provider value={access ?? inherited} key={key}>
          {access ? <ProjectFileTree directory={root?.directory ?? directory}
            grouped={grouped} initiallyOpen={current} query={query} location={location}
            offline={Boolean(root && project?.offline(root))}
            reveal={sameFileRoot(root, revealedFolder?.root) ? revealedFolder : undefined}
            revisionKey={revision} openFile={path => openFile(path, root)} onRefresh={!root || current ? onRefresh : undefined} />
            : <p className="inspector-note" role="alert">{root && projectName(root.directory)}{location && ` · ${location}`} is unavailable.</p>}
        </WorkspaceAccessContext.Provider>
      })}
    </ScrollEdges>
  </div>
}

function ProjectFileTree({ directory, grouped, initiallyOpen, query, location, offline, reveal, revisionKey, openFile, onRefresh }: {
  directory: string; grouped: boolean; initiallyOpen: boolean; query: string; revisionKey: number
  location?: string; offline: boolean; reveal?: { path: string }
  openFile: (path: string) => void; onRefresh?: () => void
}) {
  const { invoke } = useWorkspaceAccess()
  const [revision, setRevision] = useState(0)
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [animateFolders, setAnimateFolders] = useState(true)
  const [listings, setListings] = useState<ReadonlyMap<string, FileList>>(() => new Map())
  const [expanding, setExpanding] = useState(false)
  const [expandNote, setExpandNote] = useState("")
  const [rootOpen, setRootOpen] = useState(initiallyOpen)
  const { term, scope } = parseProjectSearch(query)
  const searching = Boolean(term)
  const results = useProjectSearch(directory, term, scope, revision + revisionKey)
  const traversal = useRef<AbortController | null>(null)
  const reduceMotion = useReducedMotion()

  useEffect(() => {
    if (!reveal) return
    const segments = reveal.path.split("/").filter(Boolean)
    setRootOpen(true)
    setExpanded(previous => new Set([...previous, ...segments.map((_, index) => segments.slice(0, index + 1).join("/"))]))
  }, [reveal])

  useEffect(() => {
    const operation = traversal.current
    operation?.abort()
    traversal.current = null
    setExpanding(false)
    setListings(new Map())
    return () => traversal.current?.abort()
  }, [directory, revisionKey])

  function cancelExpansion() {
    traversal.current?.abort()
    traversal.current = null
    setExpanding(false)
    setExpandNote("")
  }

  async function expandFolders() {
    if (traversal.current) return
    const controller = new AbortController()
    traversal.current = controller
    setExpanding(true)
    setExpandNote("")
    const pending = [""]
    const found = new Map<string, FileList>()
    let entriesRead = 0
    let limited = false
    let failed = false

    // ponytail: reuse the lazy folder loader and bound bulk expansion for large dependency trees.
    for (let index = 0; index < pending.length && !controller.signal.aborted; index++) {
      if (index >= 200 || entriesRead >= 5_000) {
        limited = true
        break
      }
      const path = pending[index]
      try {
        const listing = await invoke<FileList>("project_files", { directory, path })
        found.set(path, listing)
        entriesRead += listing.entries.length
        limited ||= listing.truncated
        for (const entry of listing.entries) {
          if (entry.directory && !entry.ignored) pending.push(path ? `${path}/${entry.name}` : entry.name)
        }
      } catch {
        failed = true
      }
    }
    if (controller.signal.aborted) return
    traversal.current = null
    setExpanding(false)
    setListings((current) => new Map([...current, ...found]))
    setAnimateFolders(false)
    setExpanded((current) => new Set([...current, ...Array.from(found.keys()).filter(Boolean)]))
    if (failed || limited) setExpandNote("Some folders couldn’t be expanded in bulk. Open them individually.")
  }

  const showTree = !grouped || rootOpen
  return <section aria-label={location ? `${directory} on ${location}` : directory}>
    <div className="inspector-toolbar" aria-busy={expanding}>
      {grouped && !searching
        ? <Button size="xs" variant="ghost" className="min-w-0 flex-1 justify-start" aria-expanded={rootOpen} title={directory} onClick={() => setRootOpen(!rootOpen)}>
            <span aria-hidden="true">{rootOpen ? "▾" : "▸"}</span><span className="truncate">{projectName(directory)}</span>
          </Button>
        : <span className="flex-1 truncate" title={directory}>{projectName(directory)}</span>}
      {location && <small className="truncate text-muted-foreground" title={location}>{location}{offline && " · Offline"}</small>}
      <IconButton label="Expand all folders" size="icon-xs" disabled={expanding || searching} onClick={() => { setRootOpen(true); void expandFolders() }}>
        <Icon icon={ArrowDownDoubleIcon} />
      </IconButton>
      <IconButton label="Collapse all folders" size="icon-xs" disabled={searching || (!expanded.size && !expanding)}
        onClick={() => { cancelExpansion(); setAnimateFolders(false); setExpanded(new Set()) }}>
        <Icon icon={ArrowUpDoubleIcon} />
      </IconButton>
      <Button variant="ghost" size="xs" onClick={() => {
        cancelExpansion()
        setListings(new Map())
        setRevision((value) => value + 1)
        onRefresh?.()
      }}>Refresh</Button>
    </div>
      {searching ? <>
        {results.pending && <p role="status" className="inspector-note">Searching files…</p>}
        {results.error && <p role="alert" className="inspector-note">{results.error}</p>}
        {results.data && <>
          {results.data.entries.length ? <ul className="inspector-list">
            {results.data.entries.map(({ path, line, excerpt }) => <li key={path}>
              <Button variant="ghost" className="inspector-row file-search-result" size="sm" onClick={() => openFile(path)}>
                <FileTypeIcon path={path} />
                <span>
                  <span className="truncate">{path}{line === null ? "" : `:${line}`}</span>
                  {excerpt && <span className="truncate">{excerpt}</span>}
                </span>
              </Button>
            </li>)}
          </ul> : <p role="status" className="inspector-note workbench-empty">No matching files.</p>}
          {results.data.limited && <p className="inspector-note">Search was limited by project or file size. Try a more specific query or use Find in an open file.</p>}
        </>}
      </> : showTree && <>
        {(expanding || expandNote) && <p role="status" className="inspector-note">{expanding ? "Expanding folders…" : expandNote}</p>}
        <TreeProvider className="project-tree" showLines={false} indent={14} animateExpand={animateFolders && !reduceMotion}
          selectable={false} expandedIds={expanded} onExpandedChange={(next) => { setAnimateFolders(true); setExpanded(next) }}>
          <TreeView role="group" aria-label="Project files" className="project-tree-list px-1.5 py-0.5">
            <ProjectBranch key={`${revision}:${revisionKey}`} directory={directory} openFile={openFile} listings={listings} />
          </TreeView>
        </TreeProvider>
      </>}
  </section>
}
