import { ArrowDownDoubleIcon, ArrowUpDoubleIcon } from "@hugeicons/core-free-icons"
import { invoke } from "@tauri-apps/api/core"
import { useReducedMotion } from "motion/react"
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import {
  TreeExpander, TreeIcon, TreeLabel, TreeNode, TreeNodeContent, TreeNodeTrigger,
  TreeProvider, TreeView,
} from "@/components/ui/file-tree"
import { FileTypeIcon, fileType } from "./file-types"
import { FileFind } from "./file-find"
import type { SourceMatch } from "./file-source"
import { IconButton } from "@/components/icon-button"
import { projectName } from "@/features/sessions"

const FileSource = lazy(() => import("./file-source").then(({ FileSource }) => ({ default: FileSource })))
const FileMarkdown = lazy(() => import("./file-source").then(({ FileMarkdown }) => ({ default: FileMarkdown })))

export type TextPreview = { text: string | null; truncated: boolean }
type FileList = { entries: { name: string; directory: boolean }[]; truncated: boolean }
type ReadResult<T> = { key: string; data: T } | { key: string; error: string }

export function useProjectRead<T>(command: string, directory: string | undefined, path = "", untracked = false) {
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision((value) => value + 1), [])
  const [result, setResult] = useState<ReadResult<T>>()
  const key = JSON.stringify([command, directory, path, untracked, revision])
  const current = result?.key === key ? result : undefined

  useEffect(() => {
    if (!directory) return
    let cancelled = false
    invoke<T>(command, { directory, path, untracked })
      .then((data) => { if (!cancelled) setResult({ key, data }) })
      .catch((error: unknown) => { if (!cancelled) setResult({ key, error: String(error) }) })
    return () => { cancelled = true }
  }, [command, directory, path, untracked, key])

  return {
    data: current && "data" in current ? current.data : undefined,
    error: current && "error" in current ? current.error : undefined,
    refresh,
    revision,
  }
}

export function FilePreview({ preview }: { preview: TextPreview }) {
  if (preview.text === null) return <p className="inspector-note">Text preview is unavailable for this file.</p>
  return <>
    <pre className="file-preview" tabIndex={0} aria-label="File contents">{preview.text || "Empty file"}</pre>
    {preview.truncated && <p className="inspector-note">Showing the first 128 KB.</p>}
  </>
}

export function ProjectFile({ directory, path }: { directory: string; path: string }) {
  const { data, error, refresh } = useProjectRead<TextPreview>("project_file", directory, path)
  const [wrap, setWrap] = useState(false)
  const [preview, setPreview] = useState(true)
  const [match, setMatch] = useState<SourceMatch>()
  const type = fileType(path)
  const markdown = type.grammar === "markdown"
  const showPreview = markdown && preview
  const loading = <p className="inspector-note" role="status">Opening file…</p>

  return <>
    <div className="inspector-toolbar file-toolbar">
      <FileTypeIcon path={path} /><span className="truncate" title={path}>{path}</span>
      <span className="file-language">{type.name}</span>
      {markdown && <Button type="button" variant="ghost" size="xs" aria-pressed={showPreview} onClick={() => setPreview(!preview)}>Preview</Button>}
      {!showPreview && <Button type="button" variant="ghost" size="xs" aria-pressed={wrap} disabled={!data?.text} onClick={() => setWrap(!wrap)}>Wrap</Button>}
      <FileFind text={data?.text ?? ""} showSource={() => setPreview(false)} onMatch={setMatch} />
      <Button type="button" variant="ghost" size="xs" onClick={refresh}>Refresh</Button>
    </div>
    {error ? <p role="alert" className="inspector-note">{error}</p>
      : !data ? loading
      : data.text === null ? <p className="inspector-note">Text preview is unavailable for this file.</p>
      : !data.text ? <p className="inspector-note">Empty file.</p>
      : <Suspense fallback={loading}>{showPreview
          ? <FileMarkdown text={data.text} />
          : <FileSource text={data.text} grammar={type.grammar} wrap={wrap} match={match} />}
        </Suspense>}
    {data?.truncated && <p className="inspector-note">Showing the first 128 KB.</p>}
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
          <TreeNodeTrigger className="project-tree-row" data-hidden={entry.directory && entry.name.startsWith(".") || undefined} hasChildren={entry.directory}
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
      {!data.entries.length && <p className="inspector-note" style={noteStyle}>This folder is empty.</p>}
      {data.truncated && <p className="inspector-note" style={noteStyle}>Showing up to 500 entries.</p>}
    </> : <p className="inspector-note" style={noteStyle} role="status">Loading files…</p>}
  </>
}

export function ProjectFiles({ directory, openFile }: { directory: string; openFile: (path: string) => void }) {
  const [revision, setRevision] = useState(0)
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [listings, setListings] = useState<ReadonlyMap<string, FileList>>(() => new Map())
  const [expanding, setExpanding] = useState(false)
  const [expandNote, setExpandNote] = useState("")
  const traversal = useRef<AbortController | null>(null)
  const reduceMotion = useReducedMotion()

  useEffect(() => () => traversal.current?.abort(), [directory])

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
        const listing = listings.get(path) ?? await invoke<FileList>("project_files", { directory, path })
        found.set(path, listing)
        entriesRead += listing.entries.length
        limited ||= listing.truncated
        for (const entry of listing.entries) {
          if (entry.directory) pending.push(path ? `${path}/${entry.name}` : entry.name)
        }
      } catch {
        failed = true
      }
    }
    if (controller.signal.aborted) return
    traversal.current = null
    setExpanding(false)
    setListings((current) => new Map([...current, ...found]))
    setExpanded((current) => new Set([...current, ...Array.from(found.keys()).filter(Boolean)]))
    if (failed || limited) setExpandNote("Some folders couldn’t be expanded in bulk. Open them individually.")
  }

  return <>
    <div className="inspector-toolbar" aria-busy={expanding}>
      <span className="flex-1 truncate" title={directory}>{projectName(directory)}</span>
      <IconButton label="Expand all folders" tooltip={false} size="icon-xs" disabled={expanding} onClick={() => void expandFolders()}>
        <Icon icon={ArrowDownDoubleIcon} />
      </IconButton>
      <IconButton label="Collapse all folders" tooltip={false} size="icon-xs" disabled={!expanded.size && !expanding}
        onClick={() => { cancelExpansion(); setExpanded(new Set()) }}>
        <Icon icon={ArrowUpDoubleIcon} />
      </IconButton>
      <Button variant="ghost" size="xs" onClick={() => {
        cancelExpansion()
        setListings(new Map())
        setRevision((value) => value + 1)
      }}>Refresh</Button>
    </div>
    {(expanding || expandNote) && <p role="status" className="inspector-note">{expanding ? "Expanding folders…" : expandNote}</p>}
    <TreeProvider showLines={false} indent={14} animateExpand={!reduceMotion} selectable={false} expandedIds={expanded} onExpandedChange={setExpanded}>
      <TreeView role="group" aria-label="Project files" className="px-1.5 py-0.5">
        <ProjectBranch key={revision} directory={directory} openFile={openFile} listings={listings} />
      </TreeView>
    </TreeProvider>
  </>
}
