import { FileViewKey, useWorkbenchViewState } from "../useWorkbenchViewState"
import { ArrowRight01Icon, ReloadIcon, TextWrapIcon } from "@hugeicons/core-free-icons"
import { WorkspaceAccessContext, useWorkspaceAccess } from "@/features/Hub"
import { useReducedMotion } from "motion/react"
import { lazy, memo, Suspense, useCallback, useContext, useEffect, useRef, useState, type DragEvent } from "react"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { cn } from "cn"
import { ScrollEdges } from "@/components/ScrollEdges"
import {
  TreeExpander, TreeIcon, TreeLabel, TreeNode, TreeNodeContent, TreeNodeTrigger,
  TreeProvider, TreeView,
} from "@/components/ui/file-tree"
import { FilePath, FileTypeIcon, fileType } from "./FileTypeIcon"
import { FileFind } from "./FileFind"
import { OpenInEditor } from "./OpenInEditor"
import { DownloadButton, FileTransferStatus, UploadButton, type FileTransferActions } from "./FileTransferControls"
import { useFileTransfers } from "./useFileTransfers"
import { DiffSource, useFileDiff } from "./FileDiff"
import { workingTreeFileRevision } from "../Git/Changes"
import type { GitChanges } from "../Git/projectGit"
import type { Change } from "@/shared/runner"
import { useProjectRead } from "../useProjectRead"
import type { TextPreview } from "../useProjectRead"
import type { SourceMatch } from "./CodeLines"
import { IconButton } from "@/components/IconButton"
import type { WorkspaceAccess } from "@/shared/hosts"
import type { FileRoot } from "@/features/Sessions"
import { projectName } from "@/features/Sessions"
import { parseProjectSearch, ProjectSearchInput, useProjectSearch } from "./ProjectSearch"
import { ChatImage, isImagePath } from "@/features/Conversations"
import { fileRootKey, ProjectRoots, sameFileRoot } from "../projectRoots"
import { isNotebookPath } from "./notebook"
import { usePreference } from "@/shared/PreferencesProvider"
import { CopyButton } from "@/components/CopyButton"
import { staticPreviewCsp } from "@/shared/staticPreview"
import { fileEditDirty, fileEditDraft, setFileEditDraft } from "./fileEditDrafts"

const FileSource = lazy(() => import("./FileSource").then(({ FileSource }) => ({ default: FileSource })))
const FileMarkdown = lazy(() => import("./FileSource").then(({ FileMarkdown }) => ({ default: FileMarkdown })))
const FileNotebook = lazy(() => import("./FileNotebook").then(({ FileNotebook }) => ({ default: FileNotebook })))
const PdfViewer = lazy(() => import("./PdfViewer"))
const WorkbookViewer = lazy(() => import("./WorkbookViewer"))
const PresentationViewer = lazy(() => import("./PresentationViewer"))
const ModelViewer = lazy(() => import("./ModelViewer"))
const FileDelimited = lazy(() => import("./FileDelimited"))
const FileEditor = lazy(() => import("./FileEditor"))

type FileList = { entries: { name: string; directory: boolean; ignored?: boolean }[]; truncated: boolean }
const folderContentClass = "invisible grid grid-rows-[0fr] opacity-0 data-expanded:visible data-expanded:grid-rows-[1fr] data-expanded:opacity-100 motion-safe:[transition:grid-template-rows_180ms_cubic-bezier(.2,0,0,1),opacity_140ms_ease-out,visibility_0s_180ms] motion-safe:data-expanded:delay-0"

export const ProjectFile = memo(function ProjectFile({ tabId, active, directory, path, status, readStatus, report, staged, refreshKey, filesRevision, fragment, tabDirectory, tabRoot, openFile, pinned, onSaved }: {
  tabId: string; active: boolean; directory: string; path: string; status?: GitChanges; readStatus?: boolean; report?: Change; staged?: true; refreshKey: number; filesRevision: number; fragment?: string; tabDirectory?: string; tabRoot?: FileRoot; openFile: (path: string, fragment?: string, directory?: string, root?: FileRoot) => void; pinned: boolean; onSaved?: () => void
}) {
  const openRelative = useCallback((nextPath: string, nextFragment?: string) => openFile(nextPath, nextFragment, tabDirectory, tabRoot), [openFile, tabDirectory, tabRoot])
  const access = useWorkspaceAccess()
  const dark = usePreference(state => state.dark)
  const defaultEdit = usePreference(state => state.preferences.fileOpenMode === "edit")
  const delimiter = /\.csv$/i.test(path) ? "," : /\.tsv$/i.test(path) ? "\t" : undefined
  const [explicitEditing, setExplicitEditing] = useState(() => !delimiter && !defaultEdit && !!fileEditDraft(tabId))
  const [editUnsupportedKey, setEditUnsupportedKey] = useState<string>()
  const original = useProjectRead<GitChanges>("project_changes", readStatus && active ? directory : undefined)
  const tree = status ?? original.data
  const revision = tree?.repository ? (staged ? workingTreeFileRevision(tree, path, "staged") : undefined) ?? workingTreeFileRevision(tree, path, "unstaged")
    : report ? { stage: "unstaged" as const, reportedPatch: report.patch } : undefined
  const image = isImagePath(path) && !staged
  const pdf = /\.pdf$/i.test(path)
  const workbook = /\.xlsx$/i.test(path)
  const presentation = /\.pptx$/i.test(path)
  const model = /\.(?:stl|3mf|obj|glb)$/i.test(path)
  const binaryViewer = pdf || workbook || presentation || model
  const notebook = isNotebookPath(path)
  const [diff, setDiff] = useWorkbenchViewState(tabId + ":diff", false)
  const showDiff = diff && revision !== undefined
  const [wrap, setWrap] = useWorkbenchViewState(tabId + ":wrap", false)
  const [preview, setPreview] = useWorkbenchViewState(tabId + ":preview", true)
  const [match, setMatch] = useState<SourceMatch>()
  const type = fileType(path)
  const markdown = type.grammar === "markdown"
  const html = /\.(?:html?|xhtml|svg)$/i.test(path)
  // Notebooks always open as cells; rendered text files can switch to their source.
  const showNotebook = notebook && !showDiff
  const showPreview = (markdown || html || !!delimiter) && preview && !showDiff
  const editable = pinned && access.fileEditing && !staged && !image && !notebook && !binaryViewer
  const fileKey = `${directory}\0${path}\0${refreshKey}`
  const editUnsupported = editUnsupportedKey === fileKey
  const hasDirtyDraft = fileEditDirty(fileEditDraft(tabId))
  const autoEdit = !editUnsupported && (!!delimiter || (defaultEdit && !showPreview))
  const editing = editable && !showDiff && (explicitEditing || autoEdit || (hasDirtyDraft && (!!delimiter || !showPreview)))
  const explicit = explicitEditing || (!delimiter && !defaultEdit)

  useEffect(() => {
    if (!delimiter && !defaultEdit && !explicitEditing && !fileEditDirty(fileEditDraft(tabId))) setFileEditDraft(tabId)
  }, [delimiter, defaultEdit, explicitEditing, tabId])

  const { data, error, refresh, revision: previewRevision } = useProjectRead<TextPreview>("project_file", image || binaryViewer || editing ? undefined : directory, path, { staged: staged && revision?.stage === "staged", notebook: notebook || undefined }, refreshKey)
  // Window focus increments refreshKey even when the preview file is unchanged.
  const entry = image || binaryViewer ? tree?.entries.find(item => item.path === path) : undefined
  const fileStamp = [filesRevision, tree?.branch, entry?.worktree_stamp, entry?.deleted].join("\0")
  const previewKey = [access.id, directory, path, fileStamp, previewRevision].join("\0")
  const diffSource = useFileDiff(directory, path, showDiff ? revision : undefined, true, data, refreshKey)
  const searchText = showDiff ? diffSource.view?.text ?? "" : data?.text ?? ""
  const loading = <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive" role="status">Opening file…</p>
  const headerPath = <><FileTypeIcon path={path} /><FilePath path={path} className="flex-[1_1_5rem] text-foreground" /></>
  const headerClass = "flex min-h-[38px] shrink-0 items-center gap-[7px] px-3 text-[12px] text-muted-foreground flex-wrap py-[3px]"
  const diffButton = revision && <Button type="button" variant="ghost" size="xs" className="aria-pressed:bg-sidebar-accent aria-pressed:text-foreground" aria-pressed={showDiff} onClick={() => setDiff(!diff)}>Show diff</Button>
  const previewButton = (markdown || html || delimiter) && !showDiff && <Button type="button" variant="ghost" size="xs" className="aria-pressed:bg-sidebar-accent aria-pressed:text-foreground" aria-pressed={delimiter ? undefined : showPreview} onClick={() => setPreview(!preview)}>{delimiter ? preview ? "Source" : "Table" : "Preview"}</Button>
  const openInEditor = <OpenInEditor directory={directory} path={path} />
  const copyPath = <CopyButton content="file path" text={path} />
  const wrapButton = <IconButton label="Wrap lines" title="Wrap lines" size="icon-xs" className="aria-pressed:bg-sidebar-accent aria-pressed:text-foreground" aria-pressed={!showPreview && wrap} disabled={!editing && !searchText} onClick={() => {
    if (showPreview) setPreview(false)
    setWrap(showPreview || !wrap)
  }}><Icon icon={TextWrapIcon} /></IconButton>

  if (editing) {
    return <Suspense fallback={<><div className={headerClass}>{headerPath}{openInEditor}</div>{loading}</>}>
      <FileEditor tabId={tabId} active={active} directory={directory} path={path} headerClass={headerClass} headerPath={headerPath} openInEditor={openInEditor}
        explicit={explicit} wrap={wrap} refreshKey={refreshKey}
        delimited={delimiter && { delimiter, preview, showSource: () => setPreview(false) }}
        beforeActions={<>{diffButton}{previewButton}</>}
        afterActions={<>{copyPath}{wrapButton}</>}
        onUnsupported={() => setEditUnsupportedKey(fileKey)}
        onDone={() => {
          setFileEditDraft(tabId)
          setExplicitEditing(false)
          refresh()
        }} onSaved={() => { refresh(); onSaved?.() }} />
    </Suspense>
  }

  return <>
    <div className={headerClass}>
      {headerPath}
      {diffButton}
      {previewButton}
      {editable && (!defaultEdit || delimiter) && !showDiff && (fileEditDraft(tabId) || (typeof data?.text === "string" && !data.truncated)) && <Button type="button" variant="ghost" size="xs" onClick={() => setExplicitEditing(true)}>Edit</Button>}
      {openInEditor}
      {copyPath}
      {!showNotebook && !image && (!binaryViewer || showDiff) && <>
        {wrapButton}
        <FileFind text={searchText} showSource={() => { if (showPreview) setPreview(false) }} onMatch={setMatch} />
      </>}
      <IconButton label="Refresh file" title="Refresh file" size="icon-xs" onClick={() => {
        refresh()
        if (showDiff) diffSource.refresh()
      }}><Icon icon={ReloadIcon} /></IconButton>
    </div>
    <FileViewKey.Provider value={active ? tabId : undefined}><div className="mx-1.5 mb-1.5 flex min-h-0 min-w-0 flex-auto flex-col overflow-clip rounded-md bg-background">
      {showDiff ? <DiffSource viewer {...diffSource} grammar={type.grammar} wrap={wrap} match={match} />
        : image ? <div className="min-h-0 flex-auto overflow-auto p-4"><ChatImage key={previewKey} directory={directory} source={path} alt={path} workspace /></div>
        : pdf ? staged
          ? <p className="px-3 py-2 text-xs text-muted-foreground">Open the PDF from Files to preview the working-tree copy.</p>
          : <Suspense fallback={loading}><PdfViewer key={previewKey} tabId={tabId} directory={directory} path={path} /></Suspense>
        : workbook || presentation ? staged
          ? <p className="px-3 py-2 text-xs text-muted-foreground">Open the document from Files to preview the working-tree copy.</p>
          : <Suspense fallback={loading}>{workbook
            ? <WorkbookViewer key={previewKey} tabId={tabId} directory={directory} path={path} active={active} />
            : <PresentationViewer key={previewKey} tabId={tabId} directory={directory} path={path} active={active} />}</Suspense>
        : model ? staged
          ? <p className="px-3 py-2 text-xs text-muted-foreground">Open the model from Files to preview the working-tree copy.</p>
          : <Suspense fallback={loading}><ModelViewer key={`${access.id}:${directory}\0${path}`} tabId={tabId} active={active} directory={directory} path={path}
            fileStamp={fileStamp} reloadToken={previewRevision} /></Suspense>
        : error ? <p role="alert" className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive">{error}</p>
        : !data ? loading
        : data.text === null ? <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive">Text preview is unavailable for this file.</p>
        : !data.text ? <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive">Empty file.</p>
        : <Suspense fallback={loading}>{showNotebook
            ? <FileNotebook text={data.text} path={path} viewKey={tabId} openFile={openRelative} />
            : showPreview && delimiter ? <FileDelimited text={data.text} delimiter={delimiter} tabId={tabId} truncated={data.truncated} />
            : showPreview && html ? <iframe title={`Preview of ${path}`} sandbox="" style={{ colorScheme: dark ? "dark" : "light" }} srcDoc={`<meta http-equiv="Content-Security-Policy" content="${staticPreviewCsp}"><style>:root{color-scheme:${dark ? "dark" : "light"}}html,body{background:transparent}</style>${data.text}`} className="min-h-0 w-full flex-auto border-0 bg-background" />
            : showPreview ? <FileMarkdown text={data.text} path={path} fragment={fragment} openFile={openRelative} />
            : <FileSource text={data.text} grammar={type.grammar} wrap={wrap} match={match} />}
          </Suspense>}
      {!showDiff && data?.truncated && <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive">Showing the first {notebook && !staged ? "16 MB" : "128 KB"}.</p>}
    </div></FileViewKey.Provider>
  </>
})

function ProjectBranch({ directory, folder = "", level = 0, openFile, expanded, transfers }: {
  transfers?: FileTransferActions; directory: string; folder?: string; level?: number; openFile: (path: string) => void; expanded: ReadonlySet<string>
}) {
  const { data, error, refresh } = useProjectRead<FileList>("project_files", directory, folder)
  const noteStyle = { paddingInlineStart: `min(${12 + level * 14}px, 35%)` }

  return <>
    {error ? <div className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive" style={noteStyle}>
      <p role="alert" className="text-destructive">{error}</p>
      <Button variant="ghost" size="xs" onClick={refresh}>Try again</Button>
    </div> : data ? <>
      {data.entries.map((entry) => {
        const path = folder ? `${folder}/${entry.name}` : entry.name
        return <TreeNode key={path} nodeId={path} level={level}>
          <div className="group/file relative" data-upload-folder={entry.directory ? path : folder}>
            <TreeNodeTrigger className={cn(transfers && "group-hover/file:pr-14 group-focus-within/file:pr-14", "rounded-md data-[hidden]:[&:not(:hover,:focus-visible)]:text-[color-mix(in_srgb,var(--muted-foreground)_84%,var(--background))] data-[hidden]:[&:not(:hover,:focus-visible)>span]:text-inherit")} data-hidden={entry.ignored || (entry.directory && entry.name.startsWith(".")) || undefined} hasChildren={entry.directory}
              onClick={entry.directory ? undefined : () => openFile(path)}>
              <TreeExpander hasChildren={entry.directory} className="text-muted-foreground" />
              <TreeIcon hasChildren={entry.directory} className="text-muted-foreground" icon={entry.directory ? undefined : <FileTypeIcon path={path} />} />
              <TreeLabel>{entry.name}</TreeLabel>
            </TreeNodeTrigger>
            {transfers && <span className="absolute inset-y-0 right-1 flex items-center opacity-0 group-hover/file:opacity-100 group-focus-within/file:opacity-100">
              {entry.directory && <UploadButton transfers={transfers} folder={path} name={entry.name} />}
              <DownloadButton transfers={transfers} path={path} name={entry.name} />
            </span>}
          </div>
          {entry.directory && <TreeNodeContent hasChildren className={folderContentClass} data-expanded={expanded.has(path) || undefined}>
            <div className="min-h-0 overflow-hidden">
              <ProjectBranch directory={directory} folder={path} level={level + 1} openFile={openFile} expanded={expanded} transfers={transfers} />
            </div>
          </TreeNodeContent>}
        </TreeNode>
      })}
      {!data.entries.length && <p className={folder ? "px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive" : "px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive grid flex-1 place-content-center text-center"}
        style={folder ? noteStyle : undefined}>This folder is empty.</p>}
      {data.truncated && <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive" style={noteStyle}>Showing up to 500 entries.</p>}
    </> : <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive" style={noteStyle} role="status">Loading files…</p>}
  </>
}

export function ProjectFiles({ chatId, directory, roots, activeRoot, revealedFolder, accessFor, openFile, onRefresh, revision }: {
  chatId: string; directory: string; roots: FileRoot[]; activeRoot?: FileRoot; accessFor: (root: FileRoot) => WorkspaceAccess | undefined
  revealedFolder?: { root: FileRoot; path: string }
  openFile: (path: string, root?: FileRoot) => void; onRefresh: () => void; revision: number
}) {
  const inherited = useWorkspaceAccess()
  const project = useContext(ProjectRoots)
  const [query, setQuery] = useWorkbenchViewState(chatId + ":files-query", "")
  useEffect(() => { if (revealedFolder) setQuery("") }, [revealedFolder])
  const search = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = search.current
    function activate(event: Event) {
      const contents = (event as CustomEvent<boolean>).detail
      const input = node?.querySelector<HTMLInputElement>("[data-project-file-search]")
      if (!input) return
      const { term } = parseProjectSearch(input.value)
      setQuery(contents ? "/contents " + term : term)
      input.focus()
      requestAnimationFrame(() => input.setSelectionRange(contents ? "/contents ".length : 0, input.value.length))
    }
    node?.addEventListener("helios-project-search", activate)
    return () => node?.removeEventListener("helios-project-search", activate)
  }, [setQuery])
  const searching = Boolean(parseProjectSearch(query).term)
  const grouped = roots.length > 1
  return <div ref={search} data-project-search className="flex min-h-0 flex-[1_1_auto] flex-col" onKeyDown={event => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing || !searching ||
      !(event.target instanceof HTMLInputElement) || !event.target.hasAttribute("data-project-file-search")) return
    const result = search.current?.querySelector<HTMLButtonElement>("[data-project-search-result]")
    if (result) { event.preventDefault(); result.click() }
  }}>
    <div className="shrink-0 pb-[7px] pt-2">
      <ProjectSearchInput target="project files" query={query} setQuery={setQuery} />
    </div>
    <ScrollEdges fill label={searching ? "File search results" : "Project file tree"}>
      {(roots.length ? roots : [undefined]).map(root => {
        const key = root ? fileRootKey(root) : directory
        const access = root ? accessFor(root) : inherited
        const current = sameFileRoot(root, activeRoot)
        const location = root && project?.nameFor(root)
        return <WorkspaceAccessContext.Provider value={access ?? inherited} key={key}>
          {access ? <ProjectFileTree stateKey={JSON.stringify([chatId, key])} directory={root?.directory ?? directory}
            grouped={grouped} initiallyOpen={current} query={query} location={location}
            offline={Boolean(root && project?.offline(root))}
            reveal={sameFileRoot(root, revealedFolder?.root) ? revealedFolder : undefined}
            revisionKey={revision} openFile={path => openFile(path, root)} onRefresh={!root || current ? onRefresh : undefined} />
            : <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive" role="alert">{root && projectName(root.directory)}{location && ` · ${location}`} is unavailable.</p>}
        </WorkspaceAccessContext.Provider>
      })}
    </ScrollEdges>
  </div>
}

function readTreeState(key: string): { rootOpen: boolean; expanded: string[] } | undefined {
  try {
    const value = JSON.parse(localStorage.getItem("helios:tree:" + key) ?? "null")
    if (typeof value?.rootOpen === "boolean" && Array.isArray(value.expanded)) return value
  } catch { /* Start with the active root open when storage is unavailable. */ }
}

function ProjectFileTree({ stateKey, directory, grouped, initiallyOpen, query, location, offline, reveal, revisionKey, openFile, onRefresh }: {
  stateKey: string; directory: string; grouped: boolean; initiallyOpen: boolean; query: string; revisionKey: number
  location?: string; offline: boolean; reveal?: { path: string }
  openFile: (path: string) => void; onRefresh?: () => void
}) {
  const [saved] = useState(() => readTreeState(stateKey))
  const [revision, setRevision] = useState(0)
  const [expanded, setExpanded] = useState(() => new Set(saved?.expanded ?? []))
  const [rootOpen, setRootOpen] = useState(saved?.rootOpen ?? initiallyOpen)
  useEffect(() => {
    try { localStorage.setItem("helios:tree:" + stateKey, JSON.stringify({ rootOpen, expanded: [...expanded] })) }
    catch { /* Folder navigation remains available without storage. */ }
  }, [stateKey, expanded, rootOpen])
  const { term, scope } = parseProjectSearch(query)
  const searching = Boolean(term)
  const results = useProjectSearch(directory, term, scope, revision + revisionKey)
  const reduceMotion = useReducedMotion()

  useEffect(() => {
    if (!reveal) return
    const segments = reveal.path.split("/").filter(Boolean)
    setRootOpen(true)
    setExpanded(previous => new Set([...previous, ...segments.map((_, index) => segments.slice(0, index + 1).join("/"))]))
  }, [reveal])

  const access = useWorkspaceAccess()
  const transfers = useFileTransfers(offline ? undefined : access?.transfers, directory, () => { setRevision(value => value + 1); onRefresh?.() })
  const [dropFolder, setDropFolder] = useState<string>()
  const dropTarget = ({ target }: DragEvent<HTMLElement>) => {
    const element = target instanceof Element ? target : target instanceof Node ? target.parentElement : null
    return element?.closest<HTMLElement>("[data-upload-folder]")?.dataset.uploadFolder ?? ""
  }
  const showTree = !grouped || rootOpen
  return <section aria-label={location ? `${directory} on ${location}` : directory}
    className={dropFolder === undefined ? undefined : "rounded-md bg-accent/40 outline-1 -outline-offset-1 outline-ring"}
    onDragOver={transfers && !transfers.busy ? event => {
      if (!event.dataTransfer.types.includes("Files")) return
      event.preventDefault()
      event.dataTransfer.dropEffect = "copy"
      setDropFolder(dropTarget(event))
    } : undefined}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropFolder(undefined) }}
    onDrop={transfers && !transfers.busy ? event => {
      if (!event.dataTransfer.types.includes("Files")) return
      event.preventDefault()
      setDropFolder(undefined)
      void transfers.upload(dropTarget(event), event.dataTransfer)
    } : undefined}>
    <div className="mx-2 flex min-h-[30px] items-center rounded-md group/file-root hover:bg-accent focus-within:bg-accent">
      {grouped && !searching
        ? <button type="button" className="group-hover/file-root:bg-transparent group-hover/file-root:text-foreground group-focus-within/file-root:bg-transparent group-focus-within/file-root:text-foreground flex min-w-0 flex-1 items-center gap-1.5 self-stretch rounded-[inherit] px-[7px] text-start text-[12px] font-medium text-muted-foreground hover:text-foreground aria-expanded:[&>svg]:rotate-90" aria-expanded={rootOpen} title={directory} onClick={() => setRootOpen(!rootOpen)}>
            <Icon icon={ArrowRight01Icon} size={14} /><span className="truncate">{projectName(directory)}</span>
          </button>
        : <span className="flex-1 truncate px-2 text-xs" title={directory}>{projectName(directory)}</span>}
      {location && <small className="truncate text-muted-foreground" title={location}>{location}{offline && " · Offline"}</small>}
      {transfers && <UploadButton transfers={transfers} folder="" name={projectName(directory)} />}
      <IconButton label={`Refresh ${projectName(directory)}`} title="Refresh folder" size="icon-xs" onClick={() => {
        setRevision(value => value + 1)
        onRefresh?.()
      }}><Icon icon={ReloadIcon} /></IconButton>
    </div>
      {dropFolder !== undefined && <p role="status" className="px-3 py-1 text-xs text-muted-foreground">Drop to upload to {dropFolder || projectName(directory)}</p>}
      {transfers && <FileTransferStatus transfers={transfers} />}
      {searching ? <>
        {results.pending && <p role="status" className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive">Searching files…</p>}
        {results.error && <p role="alert" className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive">{results.error}</p>}
        {results.data && <>
          {results.data.entries.length ? <ul className="px-2 pt-0.5 pb-2">
            {results.data.entries.map(({ path, line, excerpt }) => <li key={path}>
              <Button variant="ghost" className="h-auto min-h-8 w-full min-w-0 justify-start gap-[7px] py-[5px] text-start font-normal focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring" size="sm" title={path} data-project-search-result onClick={() => openFile(path)}>
                <FileTypeIcon path={path} />
                <span className="grid min-w-0 grid-cols-1">
                  <span className="truncate">{path}{line === null ? "" : `:${line}`}</span>
                  {excerpt && <span className="truncate font-mono text-[length:11px]/[1.5] text-muted-foreground">{excerpt}</span>}
                </span>
              </Button>
            </li>)}
          </ul> : <p role="status" className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive">No matching files.</p>}
          {results.data.limited && <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive">Search was limited by project or file size. Try a more specific query or use Find in an open file.</p>}
        </>}
      </> : showTree && <>
        <TreeProvider className="flex flex-1 flex-col" showLines={false} indent={14} animateExpand={!reduceMotion}
          selectable={false} expandedIds={expanded} onExpandedChange={setExpanded}>
          <TreeView role="group" aria-label="Project files" className="flex flex-1 flex-col px-1.5 py-0.5">
            <ProjectBranch key={`${revision}:${revisionKey}`} directory={directory} openFile={openFile} expanded={expanded} transfers={transfers} />
          </TreeView>
        </TreeProvider>
      </>}
  </section>
}
