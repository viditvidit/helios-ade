import "@xyflow/react/dist/style.css"
import {
  createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState,
  type CSSProperties, type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent,
} from "react"
import {
  Background, ConnectionMode, Handle, MarkerType, NodeResizeControl, NodeResizer, Panel, Position, ReactFlow, ReactFlowProvider,
  SelectionMode, useKeyPress, useReactFlow, ViewportPortal,
  type Connection, type Edge, type EdgeChangeset, type Node, type NodeChangeset, type NodeProps, type Viewport,
} from "@xyflow/react"
import {
  ArrowLeft01Icon, Cursor01Icon, Delete02Icon, Eraser01Icon, FrameIcon, Hold01Icon, Image01Icon, MinusSignIcon, Note01Icon, Pen01Icon, PlusSignIcon, Redo02Icon,
  SourceCodeIcon, SquareIcon, StickyNote01Icon, Undo02Icon, ZoomInAreaIcon,
} from "@hugeicons/core-free-icons"
import { Markdown } from "@tanstack/markdown/react"
import { useReducedMotion } from "motion/react"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { CopyButton } from "@/components/CopyButton"
import { IconButton } from "@/components/IconButton"
import { MarkdownEditor } from "@/components/MarkdownEditor"
import { MarkdownSurface } from "@/components/MarkdownSurface"
import { ChatImage } from "@/features/Conversations"
import { uid } from "@/features/Sessions"
import { usePreferences } from "@/shared/PreferencesProvider"
import { ScratchpadDocument } from "./ScratchpadDocument"
import { boardImageDataUrl, readSnapshotTheme, renderBoardPng } from "./boardSnapshot"
import { round, stickyTokens, strokeExtent, strokePadding, strokePath } from "./boardStrokes"
import { editableTarget, useBoardClipboard } from "./useBoardClipboard"
import type { WorkspaceRunner } from "@/shared/runner"
import {
  scratchpadAgentDocument, scratchpadConnectableKinds, scratchpadHandleSides, scratchpadNodeShapes, scratchpadStickyColors,
  type ScratchpadBoard, type ScratchpadBoardEdge, type ScratchpadBoardNode, type ScratchpadBoardNodeKind,
  type ScratchpadHandleSide, type ScratchpadImage, type ScratchpadNodeShape,
  scratchpadBoardImageBytesLimit, scratchpadBoardImageLimit, scratchpadNodeLimit, scratchpadNodeTextLimit, scratchpadSnapshotLimit,
  validateScratchpadBoard, validateScratchpadImages,
} from "@/shared/scratchpads"
import noteStyles from "./boardNote.module.css"

export type BoardSnapshot = { frameId: string | null; hash: string; size: number }

type BoardNode = Node<{ element: ScratchpadBoardNode }, ScratchpadBoardNodeKind>
type BoardEdge = Edge
type Tool = "select" | "hand" | "shape" | "note" | "sticky" | "frame" | "draw" | "eraser"
type CreateTool = Exclude<Tool, "select" | "hand" | "draw" | "eraser">

const clipboardPrefix = "helios-board:"
const viewportStorageKey = "helios.scratchpadViewports.v1"
const historyLimit = 100
const strokePointLimit = 2000

const defaultSizes: Record<CreateTool | "image", { width: number; height: number }> = {
  shape: { width: 140, height: 56 },
  note: { width: 240, height: 140 },
  sticky: { width: 160, height: 120 },
  frame: { width: 520, height: 340 },
  image: { width: 240, height: 180 },
}

const shapeLabels: Record<ScratchpadNodeShape, string> = {
  rect: "Box", rounded: "Rounded", diamond: "Decision", stadium: "Start / End", cylinder: "Database", circle: "Circle",
}

const handlePositions: Record<ScratchpadHandleSide, Position> = {
  top: Position.Top, right: Position.Right, bottom: Position.Bottom, left: Position.Left,
}

const flowThemeStyle = {
  "--xy-background-color": "transparent",
  "--xy-background-pattern-dots-color": "var(--border)",
  "--xy-edge-stroke": "var(--muted-foreground)",
  "--xy-edge-stroke-selected": "var(--foreground)",
  "--xy-connectionline-stroke": "var(--foreground)",
  "--xy-controls-button-background-color": "var(--card)",
  "--xy-controls-button-background-color-hover": "var(--accent)",
  "--xy-controls-button-color": "var(--foreground)",
  "--xy-controls-button-color-hover": "var(--foreground)",
  "--xy-controls-button-border-color": "var(--border)",
  "--xy-edge-label-background-color": "var(--card)",
  "--xy-edge-label-color": "var(--foreground)",
  "--xy-selection-background-color": "color-mix(in srgb, var(--ring) 12%, transparent)",
  "--xy-selection-border": "1px dashed var(--ring)",
  "--xy-resize-line-color": "var(--ring)",
  "--xy-resize-background-color": "var(--ring)",
} as CSSProperties

// ---------- Board <-> React Flow ----------

function toFlowNode(element: ScratchpadBoardNode): BoardNode {
  return {
    id: element.id,
    type: element.kind,
    position: { x: element.x, y: element.y },
    data: { element },
    ...(element.parentId ? { parentId: element.parentId } : {}),
    ...(element.width ? { width: element.width } : {}),
    // Notes grow with their text, so nothing inside a note scrolls and wheel gestures always pan the board.
    ...(element.height && element.kind !== "note" ? { height: element.height } : {}),
    // Frames pass clicks through to the pane so selection boxes work inside them; only the title and resize handles react.
    ...(element.kind === "frame" ? { zIndex: -1, dragHandle: ".frame-handle", style: { pointerEvents: "none" } } : {}),
  }
}

const markerEnd = { type: MarkerType.ArrowClosed, width: 18, height: 18 }

function toFlowEdge(edge: ScratchpadBoardEdge): BoardEdge {
  return {
    id: edge.id,
    source: edge.source,
    target: edge.target,
    sourceHandle: edge.sourceHandle ?? null,
    targetHandle: edge.targetHandle ?? null,
    label: edge.label,
    markerEnd,
    data: { dashed: edge.dashed === true },
    ...(edge.dashed ? { style: { strokeDasharray: "6 4" } } : {}),
  }
}

function side(value: string | null | undefined): ScratchpadHandleSide | undefined {
  return scratchpadHandleSides.find(entry => entry === value)
}

function toBoard(nodes: BoardNode[], edges: BoardEdge[]): ScratchpadBoard {
  // React Flow needs parents before their children; frames are always top-level.
  const ordered = [...nodes.filter(node => node.type === "frame"), ...nodes.filter(node => node.type !== "frame")]
  const ids = new Set(ordered.map(node => node.id))
  const kinds = new Map(ordered.map(node => [node.id, node.data.element.kind]))
  const boardNodes = ordered.map(node => {
    const width = node.width ?? node.measured?.width
    const height = node.height ?? node.measured?.height
    const { parentId: _parent, width: _width, height: _height, ...element } = node.data.element
    return {
      ...element,
      x: round(node.position.x),
      y: round(node.position.y),
      ...(width ? { width: round(width) } : {}),
      ...(height ? { height: round(height) } : {}),
      ...(node.parentId && ids.has(node.parentId) ? { parentId: node.parentId } : {}),
    } as ScratchpadBoardNode
  })
  const boardEdges = edges.flatMap((edge): ScratchpadBoardEdge[] => {
    const sourceKind = kinds.get(edge.source)
    const targetKind = kinds.get(edge.target)
    if (!sourceKind || !targetKind || !scratchpadConnectableKinds.has(sourceKind) || !scratchpadConnectableKinds.has(targetKind)) return []
    const sourceHandle = side(edge.sourceHandle)
    const targetHandle = side(edge.targetHandle)
    const label = typeof edge.label === "string" ? edge.label.trim() : ""
    return [{
      id: edge.id,
      source: edge.source,
      target: edge.target,
      ...(sourceHandle ? { sourceHandle } : {}),
      ...(targetHandle ? { targetHandle } : {}),
      ...(label ? { label } : {}),
      ...((edge.data as { dashed?: boolean } | undefined)?.dashed ? { dashed: true as const } : {}),
    }]
  })
  return { version: 1, nodes: boardNodes, edges: boardEdges }
}

function readViewport(key: string): Viewport | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(viewportStorageKey) ?? "{}")?.[key]
    return value && Number.isFinite(value.x) && Number.isFinite(value.y) && Number.isFinite(value.zoom) ? value : undefined
  } catch {
    return undefined
  }
}

function writeViewport(key: string, viewport: Viewport) {
  try {
    const all = JSON.parse(localStorage.getItem(viewportStorageKey) ?? "{}") ?? {}
    all[key] = viewport
    localStorage.setItem(viewportStorageKey, JSON.stringify(all))
  } catch {
    // The viewport is a convenience; the board still opens fitted.
  }
}

function finishTextEditing(element: HTMLElement) {
  element.closest<HTMLElement>("[data-scratchpad-board]")?.focus({ preventScroll: true })
}

// ---------- Node context ----------

type BoardContextValue = {
  editingId?: string
  startEditing: (id: string) => void
  stopEditing: () => void
  updateElement: (id: string, patch: Partial<ScratchpadBoardNode>, record?: boolean) => void
  images: Map<string, ScratchpadImage>
  readAttachment?: WorkspaceRunner["readAttachment"]
  pasteImagesNear: (id: string, files: File[]) => void
}

const BoardContext = createContext<BoardContextValue | undefined>(undefined)

function useBoard() {
  const value = useContext(BoardContext)
  if (!value) throw new Error("Board nodes must render inside the scratchpad board.")
  return value
}

function SideHandles() {
  return <>
    {scratchpadHandleSides.map(entry => <Handle key={entry} id={entry} type="source" position={handlePositions[entry]}
      className="pointer-events-none! z-10 size-2.5! border-background! bg-muted-foreground! opacity-0 group-hover:pointer-events-auto! group-hover:opacity-100 group-data-selected:pointer-events-auto! group-data-selected:opacity-100"
      style={{ top: entry === "left" || entry === "right" ? "35%" : undefined, left: entry === "top" || entry === "bottom" ? "35%" : undefined }} />)}
  </>
}

function selectionRing(selected: boolean) {
  return selected ? "ring-2 ring-ring/40" : ""
}

function shapeClass(shape: ScratchpadNodeShape) {
  switch (shape) {
    case "rounded": return "rounded-2xl"
    case "stadium": return "rounded-full px-4"
    case "diamond": return "rounded-sm"
    case "cylinder": return "rounded-md border-t-4 border-t-primary/50"
    case "circle": return "rounded-full"
    default: return "rounded-md"
  }
}

function InlineText({ value, onChange, onDone, label, className = "" }: {
  value: string; onChange: (value: string) => void; onDone: () => void; label: string; className?: string
}) {
  return <textarea autoFocus aria-label={label} value={value} rows={1}
    className={`nodrag nowheel size-full resize-none bg-transparent text-center outline-none ${className}`}
    onChange={event => onChange(event.currentTarget.value)}
    onBlur={onDone}
    onKeyDown={event => {
      event.stopPropagation()
      if (event.key === "Escape" || (event.key === "Enter" && (event.metaKey || event.ctrlKey))) finishTextEditing(event.currentTarget)
    }} />
}

function ShapeNode({ id, data, selected }: NodeProps<BoardNode>) {
  const board = useBoard()
  const element = data.element as Extract<ScratchpadBoardNode, { kind: "shape" }>
  const editing = board.editingId === id
  return <div data-selected={selected || undefined} className="group size-full">
    <NodeResizer isVisible={selected} minWidth={48} minHeight={32} />
    <div className={`flex size-full items-center justify-center border bg-card px-3 py-2 text-xs text-foreground shadow-xs ${shapeClass(element.shape)} ${element.shape === "diamond" ? "border-dashed" : ""} ${selected ? "border-ring" : "border-border"}`}>
      {editing
        ? <InlineText label="Shape label" value={element.label} onChange={label => board.updateElement(id, { label })} onDone={board.stopEditing} />
        : <span className="text-center leading-snug wrap-anywhere">{element.label || <span className="text-muted-foreground">Double-click to label</span>}</span>}
    </div>
    <SideHandles />
  </div>
}

const BoardNoteMarkdown = memo(function BoardNoteMarkdown({ markdown }: { markdown: string }) {
  return <MarkdownSurface className={noteStyles.preview}>
    {markdown.trim() ? <Markdown>{markdown}</Markdown> : <p className="text-muted-foreground">Double-click to write</p>}
  </MarkdownSurface>
})

function NoteNode({ id, data, selected }: NodeProps<BoardNode>) {
  const board = useBoard()
  const element = data.element as Extract<ScratchpadBoardNode, { kind: "note" }>
  const editing = board.editingId === id
  return <div data-selected={selected || undefined} className="group w-full">
    {selected && !editing && (["left", "right"] as const).map(side => <NodeResizeControl key={side} position={side}
      className="z-10 size-2.5! rounded-full! border-background!" resizeDirection="horizontal" minWidth={120} />)}
    <div className={`${noteStyles.note} min-h-12 w-full rounded-md border ${selected || editing ? "border-ring/60" : "border-transparent group-hover:border-border/40"}`}>
      {editing
        ? <MarkdownEditor aria-label="Note markdown" placeholder="Write Markdown…" autoFocus value={element.markdown}
            change={markdown => board.updateElement(id, { markdown })}
            onBlur={board.stopEditing}
            onKeyDown={event => { event.stopPropagation(); if (event.key === "Escape") finishTextEditing(event.currentTarget) }}
            onPasteFiles={files => board.pasteImagesNear(id, files)}
            className={`${noteStyles.editor} nodrag block w-full whitespace-pre-wrap wrap-anywhere focus:outline-none data-empty:before:pointer-events-none data-empty:before:text-muted-foreground data-empty:before:content-[attr(data-placeholder)]`} />
        : <BoardNoteMarkdown markdown={element.markdown} />}
    </div>
    <SideHandles />
  </div>
}

function StickyNode({ id, data, selected }: NodeProps<BoardNode>) {
  const board = useBoard()
  const element = data.element as Extract<ScratchpadBoardNode, { kind: "sticky" }>
  const editing = board.editingId === id
  const token = `var(${stickyTokens[element.color]})`
  return <div data-selected={selected || undefined} className="group size-full">
    <NodeResizer isVisible={selected} minWidth={80} minHeight={60} />
    <div className={`size-full rounded-sm border p-2.5 text-[length:13px] leading-snug text-foreground shadow-xs ${selectionRing(selected)}`}
      style={{ background: `color-mix(in srgb, ${token} 18%, var(--card))`, borderColor: `color-mix(in srgb, ${token} 45%, var(--card))` }}>
      {editing
        ? <InlineText label="Sticky text" className="text-left" value={element.text} onChange={text => board.updateElement(id, { text })} onDone={board.stopEditing} />
        : <p className="size-full overflow-hidden whitespace-pre-wrap wrap-anywhere">{element.text || <span className="text-muted-foreground">Double-click to write</span>}</p>}
    </div>
    <SideHandles />
  </div>
}

function ImageNode({ data, selected }: NodeProps<BoardNode>) {
  const board = useBoard()
  const element = data.element as Extract<ScratchpadBoardNode, { kind: "image" }>
  const image = board.images.get(element.hash)
  return <div data-selected={selected || undefined} className="group size-full">
    <NodeResizer isVisible={selected} minWidth={48} minHeight={48} keepAspectRatio />
    <div className={`grid size-full place-items-center overflow-hidden rounded-md bg-muted/40 ${selectionRing(selected)}`}>
      {image
        ? <ChatImage source={image.hash} alt={image.name} attachment={image.mimeType} readAttachment={board.readAttachment} thumbnail original />
        : <span className="text-xs text-muted-foreground">Image unavailable</span>}
    </div>
    <SideHandles />
  </div>
}

function FrameNode({ id, data, selected }: NodeProps<BoardNode>) {
  const board = useBoard()
  const element = data.element as Extract<ScratchpadBoardNode, { kind: "frame" }>
  const editing = board.editingId === id
  return <div className="size-full">
    <NodeResizer isVisible={selected} minWidth={160} minHeight={120} handleClassName="pointer-events-auto" lineClassName="pointer-events-auto" />
    <div className={`frame-handle pointer-events-auto absolute -top-6 left-0 flex h-6 max-w-full cursor-grab items-center text-xs font-medium ${selected ? "text-foreground" : "text-muted-foreground"}`}>
      {editing
        ? <Input autoFocus aria-label="Frame title" value={element.title} className="nodrag h-6 px-1.5 text-xs"
            onChange={event => board.updateElement(id, { title: event.currentTarget.value })}
            onBlur={board.stopEditing}
            onKeyDown={event => { event.stopPropagation(); if (event.key === "Enter" || event.key === "Escape") finishTextEditing(event.currentTarget) }} />
        : <span className="truncate">{element.title || "Untitled frame"}</span>}
    </div>
    <div className={`size-full rounded-xl border border-dashed bg-muted/20 ${selected ? "border-ring" : "border-border"}`} />
  </div>
}

function StrokeNode({ data, selected }: NodeProps<BoardNode>) {
  const element = data.element as Extract<ScratchpadBoardNode, { kind: "stroke" }>
  const extent = useMemo(() => strokeExtent(element.points), [element.points])
  const path = useMemo(() => strokePath(element.points), [element.points])
  return <div className={`size-full ${selected ? "rounded-sm outline outline-1 outline-dashed outline-ring" : ""}`}>
    <NodeResizer isVisible={selected} minWidth={8} minHeight={8} />
    <svg className="size-full overflow-visible text-foreground" viewBox={`0 0 ${extent.width} ${extent.height}`} preserveAspectRatio="none" aria-hidden="true">
      <path d={path} fill="currentColor" />
    </svg>
  </div>
}

const nodeTypes = { shape: ShapeNode, note: NoteNode, sticky: StickyNode, image: ImageNode, frame: FrameNode, stroke: StrokeNode }

// ---------- Canvas ----------

type CanvasProps = {
  board: ScratchpadBoard
  images: ScratchpadImage[]
  /** The Notes tab's Markdown, shown with the board in the agent view. */
  notes: string
  viewportKey: string
  readAttachment?: WorkspaceRunner["readAttachment"]
  uploadImages?: (files: File[], pasted: boolean) => Promise<ScratchpadImage[]>
  onChange: (board: ScratchpadBoard, addedImages?: ScratchpadImage[]) => void
  onBack?: () => void
  /** Uploads a rendered PNG; snapshots are only taken when this and `onSnapshots` are set. */
  uploadSnapshot?: (png: Blob, name: string) => Promise<{ hash: string; size: number }>
  /** Receives PNGs of the whole board and each frame for exactly `board`. */
  onSnapshots?: (board: ScratchpadBoard, snapshots: BoardSnapshot[]) => void
  /** False when the saved snapshots no longer match, so opening the board renders new ones. */
  snapshotsCurrent?: boolean
}

const tools: { tool: Tool; label: string; key: string; icon: typeof Cursor01Icon }[] = [
  { tool: "select", label: "Select", key: "V", icon: Cursor01Icon },
  { tool: "hand", label: "Pan", key: "H", icon: Hold01Icon },
  { tool: "shape", label: "Shape", key: "R", icon: SquareIcon },
  { tool: "note", label: "Note", key: "N", icon: Note01Icon },
  { tool: "sticky", label: "Sticky", key: "S", icon: StickyNote01Icon },
  { tool: "frame", label: "Frame", key: "F", icon: FrameIcon },
  { tool: "draw", label: "Draw", key: "P", icon: Pen01Icon },
  { tool: "eraser", label: "Eraser", key: "E", icon: Eraser01Icon },
]

const snapshotDelay = 1500
const panKeys = [1, 2]

function CanvasInner({ board, images, notes, viewportKey, readAttachment, uploadImages, onChange, onBack, uploadSnapshot, onSnapshots, snapshotsCurrent }: CanvasProps) {
  const { dark } = usePreferences()
  const reduceMotion = useReducedMotion()
  const spacePressed = useKeyPress("Space", { preventDefault: false })
  const flow = useReactFlow<BoardNode, BoardEdge>()
  const [nodes, setNodes] = useState<BoardNode[]>(() => board.nodes.map(toFlowNode))
  const [edges, setEdges] = useState<BoardEdge[]>(() => board.edges.map(toFlowEdge))
  const [tool, setTool] = useState<Tool>("select")
  const [editingId, setEditingId] = useState<string>()
  const pendingTextEdit = useRef<string>(undefined)
  const [showMermaid, setShowMermaid] = useState(false)
  const [error, setError] = useState("")
  const [history, setHistory] = useState<{ past: ScratchpadBoard[]; future: ScratchpadBoard[] }>({ past: [], future: [] })
  const historyRef = useRef(history)
  historyRef.current = history
  const nodesRef = useRef(nodes)
  const edgesRef = useRef(edges)
  const committed = useRef(board)
  const pointer = useRef<{ x: number; y: number }>(undefined)
  const wrapper = useRef<HTMLDivElement>(null)
  const imagePicker = useRef<HTMLInputElement>(null)
  const [initialViewport] = useState(() => readViewport(viewportKey))
  // Bumped on every change so snapshots render once edits settle; starts at 1 when the saved snapshots are stale.
  const [changes, setChanges] = useState(snapshotsCurrent === false ? 1 : 0)
  nodesRef.current = nodes
  edgesRef.current = edges

  const imageMap = useMemo(() => new Map(images.map(image => [image.hash, image])), [images])
  const agentDocument = useMemo(() => showMermaid
    ? scratchpadAgentDocument({ title: "", markdown: notes, board, images, snapshots: [], revision: 0, updatedAt: 0 }, { snapshotNote: false })
    : "", [showMermaid, notes, board, images])

  /** Apply a new state, send it to the pane, and optionally record the previous committed state for undo. */
  const commit = useCallback((nextNodes: BoardNode[], nextEdges: BoardEdge[], { record = true, addedImages }: { record?: boolean; addedImages?: ScratchpadImage[] } = {}) => {
    nodesRef.current = nextNodes
    edgesRef.current = nextEdges
    setNodes(nextNodes)
    setEdges(nextEdges)
    const next = toBoard(nextNodes, nextEdges)
    if (record) {
      const previous = committed.current
      const nextHistory = { past: [...historyRef.current.past, previous].slice(-historyLimit), future: [] }
      historyRef.current = nextHistory
      setHistory(nextHistory)
    }
    committed.current = next
    setChanges(count => count + 1)
    onChange(next, addedImages)
  }, [onChange])

  const restore = useCallback((target: ScratchpadBoard) => {
    const nextNodes = target.nodes.map(toFlowNode)
    const nextEdges = target.edges.map(toFlowEdge)
    nodesRef.current = nextNodes
    edgesRef.current = nextEdges
    setNodes(nextNodes)
    setEdges(nextEdges)
    committed.current = target
    pendingTextEdit.current = undefined
    setEditingId(undefined)
    setChanges(count => count + 1)
    onChange(target)
  }, [onChange])

  const undo = useCallback(() => {
    const current = historyRef.current
    const previous = current.past.at(-1)
    if (!previous) return
    const present = committed.current
    const nextHistory = { past: current.past.slice(0, -1), future: [present, ...current.future] }
    historyRef.current = nextHistory
    setHistory(nextHistory)
    restore(previous)
  }, [restore])

  const redo = useCallback(() => {
    const current = historyRef.current
    const next = current.future[0]
    if (!next) return
    const present = committed.current
    const nextHistory = { past: [...current.past, present], future: current.future.slice(1) }
    historyRef.current = nextHistory
    setHistory(nextHistory)
    restore(next)
  }, [restore])

  const recordTextEdit = useCallback((id: string) => {
    if (pendingTextEdit.current !== id) return false
    pendingTextEdit.current = undefined
    return true
  }, [])

  const updateElement = useCallback((id: string, patch: Partial<ScratchpadBoardNode>, record = false) => {
    const nextNodes = nodesRef.current.map(node => node.id === id
      ? { ...node, data: { element: { ...node.data.element, ...patch } as ScratchpadBoardNode } }
      : node)
    commit(nextNodes, edgesRef.current, { record: record || recordTextEdit(id) })
  }, [commit, recordTextEdit])

  const startEditing = useCallback((id: string) => {
    pendingTextEdit.current = id
    setEditingId(id)
  }, [])

  const stopEditing = useCallback(() => {
    pendingTextEdit.current = undefined
    setEditingId(undefined)
  }, [])

  /** The top-level frame containing a flow point, smallest first. */
  const frameAt = useCallback((point: { x: number; y: number }) => {
    return nodesRef.current
      .filter(node => node.type === "frame")
      .map(node => ({ node, width: node.width ?? node.measured?.width ?? 0, height: node.height ?? node.measured?.height ?? 0 }))
      .filter(({ node, width, height }) => point.x >= node.position.x && point.x <= node.position.x + width && point.y >= node.position.y && point.y <= node.position.y + height)
      .sort((a, b) => a.width * a.height - b.width * b.height)[0]?.node
  }, [])

  const place = useCallback((element: ScratchpadBoardNode): ScratchpadBoardNode => {
    if (element.kind === "frame") return element
    const center = { x: element.x + (element.width ?? 0) / 2, y: element.y + (element.height ?? 0) / 2 }
    const frame = frameAt(center)
    return frame ? { ...element, parentId: frame.id, x: element.x - frame.position.x, y: element.y - frame.position.y } : element
  }, [frameAt])

  const addElements = useCallback((elements: ScratchpadBoardNode[], { select = true, edit = false, addedImages }: { select?: boolean; edit?: boolean; addedImages?: ScratchpadImage[] } = {}) => {
    const added = elements.map(place).map(toFlowNode).map(node => ({ ...node, selected: select }))
    const base = select ? nodesRef.current.map(node => node.selected ? { ...node, selected: false } : node) : nodesRef.current
    commit([...base, ...added], edgesRef.current, { addedImages })
    if (edit && added.length === 1) setEditingId(added[0].id)
  }, [commit, place])

  const viewportCenter = useCallback(() => {
    const rect = wrapper.current?.getBoundingClientRect()
    const screen = pointer.current ?? (rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : { x: 0, y: 0 })
    return flow.screenToFlowPosition(screen)
  }, [flow])

  const createAt = useCallback((kind: CreateTool, point: { x: number; y: number }) => {
    const size = defaultSizes[kind]
    const base = { id: `${kind}-${uid().slice(0, 8)}`, x: round(point.x - size.width / 2), y: round(point.y - size.height / 2), ...size }
    const element: ScratchpadBoardNode =
      kind === "shape" ? { ...base, kind, shape: "rect", label: "" }
        : kind === "note" ? { ...base, kind, markdown: "" }
          : kind === "sticky" ? { ...base, kind, text: "", color: 1 }
            : { ...base, kind, title: "Frame" }
    addElements([element], { edit: kind !== "frame" })
    setTool("select")
  }, [addElements])

  const addImagesAt = useCallback(async (files: File[], point: { x: number; y: number }, pasted: boolean) => {
    if (!uploadImages || !files.length) {
      if (files.length) setError("Connect to the hub to add images.")
      return
    }
    setError("")
    try {
      const uploaded = await uploadImages(files, pasted)
      const size = defaultSizes.image
      addElements(uploaded.map((image, index) => ({
        id: `image-${uid().slice(0, 8)}`, kind: "image", hash: image.hash,
        x: round(point.x - size.width / 2 + index * 24), y: round(point.y - size.height / 2 + index * 24), ...size,
      })), { addedImages: uploaded })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    }
  }, [addElements, uploadImages])

  const pasteImagesNear = useCallback((id: string, files: File[]) => {
    const node = flow.getInternalNode(id)
    const origin = node?.internals.positionAbsolute ?? viewportCenter()
    const width = node?.measured.width ?? 0
    void addImagesAt(files, { x: origin.x + width + defaultSizes.image.width / 2 + 24, y: origin.y + defaultSizes.image.height / 2 }, true)
  }, [addImagesAt, flow, viewportCenter])

  // ---------- React Flow events ----------

  const handleNodesChange = useCallback((changes: NodeChangeset<BoardNode>) => {
    const current = nodesRef.current
    const next = changes.applyTo(current)
    const removed = changes.getByType("remove").length > 0
    const dimensions = changes.getByType("dimensions")
    const resized = dimensions.some(change => change.resizing === false &&
      current.some(node => node.id === change.id && node.resizing))
    // XYFlow emits dragging:false both for a keyboard nudge and for the last frame of a drag.
    const nudged = !dimensions.length && changes.getByType("position").some(change =>
      change.dragging === false && !current.some(node => node.id === change.id && node.dragging))
    if (removed || resized || nudged) commit(next, edgesRef.current)
    else {
      nodesRef.current = next
      setNodes(next)
    }
  }, [commit])

  const handleEdgesChange = useCallback((changes: EdgeChangeset<BoardEdge>) => {
    const next = changes.applyTo(edgesRef.current)
    if (changes.getByType("remove").length > 0) commit(nodesRef.current, next)
    else {
      edgesRef.current = next
      setEdges(next)
    }
  }, [commit])

  /** Drag end: move dragged elements in or out of frames, then record the move. */
  const handleDragStop = useCallback((_event: unknown, _node: BoardNode | undefined, dragged: BoardNode[]) => {
    const positions = new Map(dragged.map(node => [node.id, node.position]))
    const before = new Map(committed.current.nodes.map(node => [node.id, node]))
    const moved = new Set(dragged.filter(node => {
      const previous = before.get(node.id)
      return previous && (previous.x !== round(node.position.x) || previous.y !== round(node.position.y))
    }).map(node => node.id))
    if (!moved.size) return
    const byId = new Map(nodesRef.current.map(node => [node.id, node]))
    const next = nodesRef.current.map(node => {
      if (!moved.has(node.id)) return node
      const dropped = positions.get(node.id) ?? node.position
      if (node.type === "frame") return { ...node, position: dropped }
      const parent = node.parentId ? positions.get(node.parentId) ?? byId.get(node.parentId)?.position : undefined
      if (node.parentId && moved.has(node.parentId)) return node
      const absolute = parent ? { x: dropped.x + parent.x, y: dropped.y + parent.y } : dropped
      const width = node.width ?? node.measured?.width ?? 0
      const height = node.height ?? node.measured?.height ?? 0
      const frame = frameAt({ x: absolute.x + width / 2, y: absolute.y + height / 2 })
      if (frame?.id === node.parentId) return { ...node, position: dropped }
      const position = frame ? { x: absolute.x - frame.position.x, y: absolute.y - frame.position.y } : absolute
      const { parentId: _parent, ...rest } = node
      return frame ? { ...rest, parentId: frame.id, position } : { ...rest, position }
    })
    commit(next, edgesRef.current)
  }, [commit, frameAt])

  const handleConnect = useCallback((connection: Connection) => {
    if (!connection.source || !connection.target || connection.source === connection.target) return
    const edge: BoardEdge = toFlowEdge({
      id: `edge-${uid().slice(0, 8)}`,
      source: connection.source,
      target: connection.target,
      sourceHandle: side(connection.sourceHandle),
      targetHandle: side(connection.targetHandle),
    })
    commit(nodesRef.current, [...edgesRef.current, edge])
  }, [commit])

  const handlePaneClick = useCallback((event: ReactMouseEvent) => {
    stopEditing()
    if (spacePressed || tool === "select" || tool === "hand" || tool === "draw" || tool === "eraser") return
    createAt(tool, flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }))
  }, [createAt, flow, spacePressed, stopEditing, tool])

  // ---------- Keyboard, clipboard and drop ----------

  const clipboardSelection = useCallback(() => {
    const selected = new Set(nodesRef.current.filter(node => node.selected).map(node => node.id))
    for (const node of nodesRef.current) if (node.parentId && selected.has(node.parentId)) selected.add(node.id)
    if (!selected.size) return
    const subset = toBoard(nodesRef.current.filter(node => selected.has(node.id)), edgesRef.current.filter(edge => selected.has(edge.source) && selected.has(edge.target)))
    const byId = new Map(nodesRef.current.map(node => [node.id, node]))
    // Detach copied elements whose frame stays behind.
    subset.nodes = subset.nodes.map(element => {
      if (!element.parentId || selected.has(element.parentId)) return element
      const parent = byId.get(element.parentId)
      const { parentId: _parent, ...rest } = element
      return { ...rest, x: rest.x + (parent?.position.x ?? 0), y: rest.y + (parent?.position.y ?? 0) } as ScratchpadBoardNode
    })
    const usedImages = images.filter(image => subset.nodes.some(node => node.kind === "image" && node.hash === image.hash))
    return { selected, text: clipboardPrefix + JSON.stringify({ board: subset, images: usedImages }) }
  }, [images])

  const pasteBoard = useCallback((payload: { board: unknown; images: unknown }) => {
    const sourceImages = validateScratchpadImages(payload.images, scratchpadBoardImageLimit, scratchpadBoardImageBytesLimit)
    const source = validateScratchpadBoard(payload.board, sourceImages)
    if (!source.nodes.length) return
    const ids = new Map(source.nodes.map(node => [node.id, `${node.kind}-${uid().slice(0, 8)}`]))
    const topLevel = source.nodes.filter(node => !node.parentId)
    const minX = Math.min(...topLevel.map(node => node.x))
    const minY = Math.min(...topLevel.map(node => node.y))
    const target = viewportCenter()
    const pasted = source.nodes.map(node => ({
      ...node,
      id: ids.get(node.id)!,
      ...(node.parentId ? { parentId: ids.get(node.parentId) } : { x: round(node.x - minX + target.x), y: round(node.y - minY + target.y) }),
    }) as ScratchpadBoardNode)
    const pastedEdges = source.edges.map(edge =>
      toFlowEdge({ ...edge, id: `edge-${uid().slice(0, 8)}`, source: ids.get(edge.source)!, target: ids.get(edge.target)! }))
    const knownImages = new Set(images.map(image => image.hash))
    const addedImages = sourceImages.filter(image => !knownImages.has(image.hash))
    const flowNodes = pasted.map(toFlowNode).map(node => ({ ...node, selected: !node.parentId }))
    const nextNodes = [...nodesRef.current.map(node => node.selected ? { ...node, selected: false } : node), ...flowNodes]
    const nextEdges = [...edgesRef.current.map(edge => edge.selected ? { ...edge, selected: false } : edge), ...pastedEdges]
    const nextImages = validateScratchpadImages([...images, ...addedImages], scratchpadBoardImageLimit, scratchpadBoardImageBytesLimit)
    validateScratchpadBoard(toBoard(nextNodes, nextEdges), nextImages)
    commit(nextNodes, nextEdges, { addedImages })
  }, [commit, images, viewportCenter])

  const pasteClipboard = useCallback((text: string, files: File[]) => {
    if (!files.length && !text.trim()) return
    setError("")
    if (nodesRef.current.length + Math.max(files.length, 1) > scratchpadNodeLimit) {
      setError(`A board can have up to ${scratchpadNodeLimit} elements.`)
      return
    }
    if (files.length) {
      void addImagesAt(files, viewportCenter(), true)
      return
    }
    if (text.startsWith(clipboardPrefix)) {
      try {
        pasteBoard(JSON.parse(text.slice(clipboardPrefix.length)))
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Unable to paste board elements.")
      }
      return
    }
    const point = viewportCenter()
    const size = defaultSizes.note
    addElements([{ id: `note-${uid().slice(0, 8)}`, kind: "note", markdown: text.slice(0, scratchpadNodeTextLimit), x: round(point.x - size.width / 2), y: round(point.y - size.height / 2), ...size }])
  }, [addElements, addImagesAt, pasteBoard, viewportCenter])

  const cutSelection = useCallback((selected: Set<string>) => {
    commit(nodesRef.current.filter(node => !selected.has(node.id)),
      edgesRef.current.filter(edge => !selected.has(edge.source) && !selected.has(edge.target)))
  }, [commit])
  useBoardClipboard(wrapper, viewportKey, clipboardSelection, cutSelection, pasteClipboard)

  const selectAll = useCallback(() => {
    flow.setNodes(current => current.map(node => node.selected ? node : { ...node, selected: true }))
    flow.setEdges(current => current.map(edge => edge.selected ? edge : { ...edge, selected: true }))
  }, [flow])

  // On macOS the Edit menu's Select All can run without a DOM keydown, but WebKit still fires a
  // cancelable selectstart on the document root. Keep it on the board while the board has focus.
  useEffect(() => {
    const onSelectStart = (event: Event) => {
      const board = wrapper.current
      const active = document.activeElement
      if (!board || !active || !board.contains(active) || editableTarget(active)) return
      if (event.target instanceof Node && board.contains(event.target)) return
      event.preventDefault()
      selectAll()
    }
    document.addEventListener("selectstart", onSelectStart, true)
    return () => document.removeEventListener("selectstart", onSelectStart, true)
  }, [selectAll])

  const handleKeyDown = useCallback((event: ReactKeyboardEvent) => {
    if (event.defaultPrevented || editableTarget(event.target)) return
    const mod = event.metaKey || event.ctrlKey
    if (mod && event.key.toLowerCase() === "z") {
      event.preventDefault()
      if (event.shiftKey) redo()
      else undo()
      return
    }
    if (mod && event.key.toLowerCase() === "a") {
      event.preventDefault()
      selectAll()
      return
    }
    if (mod && event.key.toLowerCase() === "y") {
      event.preventDefault()
      redo()
      return
    }
    if (mod || event.altKey) return
    if (event.key === "Escape") {
      setTool("select")
      stopEditing()
      return
    }
    if (event.key === "Enter") {
      if (event.target instanceof Element && event.target.closest('button, a[href], [role="combobox"]')) return
      const selected = nodesRef.current.filter(node => node.selected)
      if (selected.length === 1 && selected[0].type !== "image" && selected[0].type !== "stroke") {
        event.preventDefault()
        startEditing(selected[0].id)
      }
      return
    }
    if (event.key.toLowerCase() === "i") {
      imagePicker.current?.click()
      return
    }
    const match = tools.find(entry => entry.key === event.key.toUpperCase())
    if (match) {
      event.preventDefault()
      setTool(match.tool)
    }
  }, [redo, selectAll, startEditing, stopEditing, undo])

  const handleDrop = useCallback((event: ReactDragEvent) => {
    const files = Array.from(event.dataTransfer.files)
    if (!files.length) return
    event.preventDefault()
    void addImagesAt(files, flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }), false)
  }, [addImagesAt, flow])

  useEffect(() => {
    if (!initialViewport) requestAnimationFrame(() => void flow.fitView({ padding: 0.2, maxZoom: 1 }))
  }, [flow, initialViewport])

  // ---------- Snapshots ----------

  // Image bytes as data URLs, so the rasterized SVG can embed them without tainting the canvas.
  const imageData = useRef(new Map<string, string>())

  useEffect(() => {
    if (!changes || !uploadSnapshot || !onSnapshots) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      const target = committed.current
      if (!target.nodes.length) return
      void (async () => {
        const activeHashes = new Set(target.nodes.flatMap(node => node.kind === "image" ? [node.hash] : []))
        for (const hash of imageData.current.keys()) {
          if (!activeHashes.has(hash)) imageData.current.delete(hash)
        }
        for (const node of target.nodes) {
          if (node.kind !== "image" || imageData.current.has(node.hash) || !readAttachment) continue
          const blob = await readAttachment(node.hash).catch(() => undefined)
          if (!blob) continue
          const url = await boardImageDataUrl(blob, imageMap.get(node.hash)?.mimeType)
          imageData.current.set(node.hash, url)
        }
        const theme = readSnapshotTheme()
        const frames = target.nodes.filter(node => node.kind === "frame").slice(0, scratchpadSnapshotLimit - 1)
        const snapshots: BoardSnapshot[] = []
        for (const frameId of [null, ...frames.map(frame => frame.id)]) {
          if (cancelled || committed.current !== target) return
          const png = await renderBoardPng(target, frameId, theme, imageData.current)
          if (!png || cancelled || committed.current !== target) return
          const uploaded = await uploadSnapshot(png, `${frameId ?? "board"}.png`)
          snapshots.push({ frameId, hash: uploaded.hash, size: uploaded.size })
        }
        if (!cancelled && committed.current === target) onSnapshots(target, snapshots)
      })().catch(() => {
        // A failed render leaves the previous snapshots marked stale; agents still read the board as text.
      })
    }, snapshotDelay)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [changes, imageMap, onSnapshots, readAttachment, uploadSnapshot])

  // ---------- Freehand ----------

  const [liveStroke, setLiveStroke] = useState<number[][]>()
  const drawing = useRef<{ mode: "draw" | "eraser"; points: number[][]; erased: Set<string> }>(undefined)
  const strokeFrame = useRef<number>(undefined)
  const previewStroke = useCallback(() => {
    if (strokeFrame.current !== undefined) return
    strokeFrame.current = requestAnimationFrame(() => {
      strokeFrame.current = undefined
      const points = drawing.current?.points
      if (points) setLiveStroke([...points])
    })
  }, [])
  useEffect(() => () => {
    if (strokeFrame.current !== undefined) cancelAnimationFrame(strokeFrame.current)
  }, [])

  const flowPoint = useCallback((event: ReactPointerEvent) => {
    const point = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
    return event.pointerType === "pen" ? [round(point.x), round(point.y), round(event.pressure || 0.5)] : [round(point.x), round(point.y)]
  }, [flow])

  /** Hide every stroke near a flow point; the deletion is recorded when the pointer lifts. */
  const eraseAt = useCallback((point: number[]) => {
    const reach = 8 / flow.getZoom()
    const erased = drawing.current?.erased
    if (!erased) return
    let changed = false
    for (const node of nodesRef.current) {
      if (node.type !== "stroke" || erased.has(node.id)) continue
      const element = node.data.element as Extract<ScratchpadBoardNode, { kind: "stroke" }>
      const origin = flow.getInternalNode(node.id)?.internals.positionAbsolute ?? node.position
      const extent = strokeExtent(element.points)
      const scaleX = (node.width ?? extent.width) / extent.width
      const scaleY = (node.height ?? extent.height) / extent.height
      if (element.points.some(([x, y]) => Math.hypot(origin.x + x * scaleX - point[0], origin.y + y * scaleY - point[1]) <= reach)) {
        erased.add(node.id)
        changed = true
      }
    }
    if (changed) {
      const next = nodesRef.current.filter(node => !erased.has(node.id))
      nodesRef.current = next
      setNodes(next)
    }
  }, [flow])

  const finishStroke = useCallback(() => {
    const current = drawing.current
    drawing.current = undefined
    if (strokeFrame.current !== undefined) cancelAnimationFrame(strokeFrame.current)
    strokeFrame.current = undefined
    setLiveStroke(undefined)
    if (!current) return
    if (current.mode === "eraser") {
      if (current.erased.size) commit(nodesRef.current, edgesRef.current.filter(edge => !current.erased.has(edge.source) && !current.erased.has(edge.target)))
      return
    }
    const points = current.points
    if (!points.length) return
    const minX = Math.min(...points.map(point => point[0])) - strokePadding
    const minY = Math.min(...points.map(point => point[1])) - strokePadding
    const relative = points.map(([x, y, ...pressure]) => [round(x - minX), round(y - minY), ...pressure])
    addElements([{ id: `stroke-${uid().slice(0, 8)}`, kind: "stroke", points: relative, x: round(minX), y: round(minY), ...strokeExtent(relative) }], { select: false })
  }, [addElements, commit])

  // ---------- Inspector ----------

  const selectedNodes = useMemo(() => nodes.filter(node => node.selected), [nodes])
  const selectedEdges = useMemo(() => edges.filter(edge => edge.selected), [edges])
  const selectedNode = selectedNodes.length === 1 && !selectedEdges.length ? selectedNodes[0] : undefined
  const selectedEdge = selectedEdges.length === 1 && !selectedNodes.length ? selectedEdges[0] : undefined

  function updateEdge(id: string, patch: { label?: string; dashed?: boolean }) {
    commit(nodesRef.current, edgesRef.current.map(edge => {
      if (edge.id !== id) return edge
      const dashed = patch.dashed ?? (edge.data as { dashed?: boolean } | undefined)?.dashed ?? false
      return { ...edge, ...(patch.label !== undefined ? { label: patch.label } : {}), data: { dashed }, style: dashed ? { strokeDasharray: "6 4" } : undefined }
    }), { record: patch.label === undefined || recordTextEdit(id) })
  }

  function deleteSelection() {
    void flow.deleteElements({ nodes: selectedNodes.map(node => ({ id: node.id })), edges: selectedEdges.map(edge => ({ id: edge.id })) })
  }

  const context = useMemo<BoardContextValue>(() => ({
    editingId, startEditing, stopEditing, updateElement, images: imageMap, readAttachment, pasteImagesNear,
  }), [editingId, imageMap, pasteImagesNear, readAttachment, startEditing, stopEditing, updateElement])

  const creating = tool !== "select" && tool !== "hand" && tool !== "draw" && tool !== "eraser"
  const panning = tool === "hand" || spacePressed
  const drawOverlay = tool === "draw" || tool === "eraser"
  const zoomDuration = reduceMotion ? 0 : 150

  return <BoardContext.Provider value={context}>
    <div ref={wrapper} data-scratchpad-board tabIndex={-1} className="relative flex min-h-0 flex-1 flex-col outline-none focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-ring"
      onKeyDown={handleKeyDown}
      onPointerMove={event => { pointer.current = { x: event.clientX, y: event.clientY } }}
      onPointerLeave={() => { pointer.current = undefined }}
      // Capture phase: React Flow's pan handler stops pointer events before they bubble, which would leave focus (and ⌘Z, ⌘W) in the composer.
      onPointerDownCapture={event => {
        if (event.target instanceof Element && !editableTarget(event.target) &&
            !event.target.closest('button, a[href], [role="combobox"], [data-board-agent-view]')) {
          wrapper.current?.focus({ preventScroll: true })
        }
      }}
      onDragOver={event => { if (event.dataTransfer.types.includes("Files")) event.preventDefault() }}
      onDrop={handleDrop}>
      <input ref={imagePicker} type="file" hidden multiple accept=".png,.jpg,.jpeg,.gif,.webp" aria-label="Add images to board"
        onChange={event => {
          void addImagesAt(Array.from(event.currentTarget.files ?? []), viewportCenter(), false)
          event.currentTarget.value = ""
        }} />
      {/* WebKit gives transitions and animations their own layers, rasterized at 1x and stretched when the board is zoomed, so nothing inside the zoomed viewport animates. */}
      <div className={`relative isolate min-h-0 flex-1 [&_.react-flow\_\_viewport_*]:transition-none! [&_.react-flow\_\_viewport_*]:animate-none! ${panning && !editingId ? "[&_:is(.react-flow__node,.frame-handle,.react-flow__handle,.react-flow__resize-control,.react-flow__nodesselection-rect)]:pointer-events-none!" : ""} ${creating && !panning ? "[&_.react-flow__pane]:cursor-crosshair" : ""}`}>
        <ReactFlow<BoardNode, BoardEdge>
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={handleNodesChange}
          onEdgesChange={handleEdgesChange}
          onConnect={handleConnect}
          onNodeDragStop={handleDragStop}
          onSelectionDragStop={(event, selected) => handleDragStop(event, selected[0], selected)}
          onNodeDoubleClick={(_event, node) => { if (tool === "select" && node.type !== "image" && node.type !== "stroke") startEditing(node.id) }}
          onEdgeDoubleClick={(_event, edge) => flow.setEdges(current => current.map(entry => ({ ...entry, selected: entry.id === edge.id })))}
          onPaneClick={handlePaneClick}
          onMoveEnd={(_event, viewport) => writeViewport(viewportKey, viewport)}
          defaultViewport={initialViewport}
          connectionMode={ConnectionMode.Loose}
          defaultEdgeOptions={{ markerEnd }}
          deleteKeyCode={editingId ? null : ["Backspace", "Delete"]}
          multiSelectionKeyCode={["Meta", "Shift"]}
          panOnDrag={panning ? true : panKeys}
          nodesDraggable={tool === "select" && !panning}
          elementsSelectable={tool === "select" && !panning}
          nodesConnectable={tool === "select" && !panning}
          nodeDragThreshold={3}
          paneDragThreshold={3}
          selectionOnDrag={tool === "select" && !panning}
          selectionMode={SelectionMode.Partial}
          panOnScroll
          panOnScrollSpeed={1}
          snapToGrid={false}
          zoomOnDoubleClick={false}
          minZoom={0.2}
          maxZoom={3}
          className={dark ? "dark" : "light"}
          style={flowThemeStyle}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={16} size={1} />
          <Panel position="top-left" className="pointer-events-none! top-(--board-top-inset,0.5rem)! bottom-2! left-2! z-[7]! m-0! flex min-h-0 flex-col items-start gap-2">
            <div className="nowheel pointer-events-auto my-auto flex min-h-0 flex-col items-center gap-0.5 overflow-y-auto overscroll-contain rounded-xl border border-border/30 bg-card p-1 shadow-xs [scrollbar-width:thin] [&>button]:shrink-0"
              role="toolbar" aria-label="Board tools" aria-orientation="vertical">
              {onBack && <IconButton size="icon-sm" label="Back to notes" title="Back to notes" onClick={onBack}><Icon icon={ArrowLeft01Icon} size={17} /></IconButton>}
              {tools.map(entry => <IconButton key={entry.tool} size="icon-sm" variant={tool === entry.tool ? "secondary" : "ghost"}
                aria-pressed={tool === entry.tool} label={entry.label} title={`${entry.label} (${entry.key})`} onClick={() => setTool(entry.tool)}>
                <Icon icon={entry.icon} size={17} />
              </IconButton>)}
              <IconButton size="icon-sm" label="Add image" title="Add image (I)" disabled={!uploadImages} onClick={() => imagePicker.current?.click()}>
                <Icon icon={Image01Icon} size={17} />
              </IconButton>
              <span className="my-0.5 h-px w-5 bg-border/60" aria-hidden="true" />
              <IconButton size="icon-sm" label="Undo" title="Undo (⌘Z)" disabled={!history.past.length} onClick={undo}><Icon icon={Undo02Icon} size={17} /></IconButton>
              <IconButton size="icon-sm" label="Redo" title="Redo (⇧⌘Z)" disabled={!history.future.length} onClick={redo}><Icon icon={Redo02Icon} size={17} /></IconButton>
              <IconButton size="icon-sm" variant={showMermaid ? "secondary" : "ghost"} aria-pressed={showMermaid} label="Show what agents read" title="Show what agents read"
                onClick={() => setShowMermaid(open => !open)}><Icon icon={SourceCodeIcon} size={17} /></IconButton>
            </div>
            <div className="pointer-events-auto flex shrink-0 flex-col items-center gap-0.5 rounded-xl border border-border/30 bg-card p-1 shadow-xs" role="toolbar" aria-label="Zoom" aria-orientation="vertical">
              <IconButton size="icon-sm" label="Zoom in" title="Zoom in" onClick={() => void flow.zoomIn({ duration: zoomDuration })}><Icon icon={PlusSignIcon} size={17} /></IconButton>
              <IconButton size="icon-sm" label="Zoom out" title="Zoom out" onClick={() => void flow.zoomOut({ duration: zoomDuration })}><Icon icon={MinusSignIcon} size={17} /></IconButton>
              <IconButton size="icon-sm" label="Fit board" title="Fit board" onClick={() => void flow.fitView({ padding: 0.2, maxZoom: 1, duration: zoomDuration })}><Icon icon={ZoomInAreaIcon} size={17} /></IconButton>
            </div>
          </Panel>

          {(selectedNode || selectedEdge || selectedNodes.length + selectedEdges.length > 1) && (!editingId || editingId === selectedEdge?.id) &&
            <Panel position="bottom-right" className="z-[7]! mb-2! mr-2! flex max-w-[calc(100%-3.75rem)] flex-wrap items-center gap-1 rounded-lg border border-border/30 bg-card p-1 shadow-xs" aria-label="Selection">
              {selectedNode?.type === "shape" && <Select value={(selectedNode.data.element as Extract<ScratchpadBoardNode, { kind: "shape" }>).shape}
                onValueChange={shape => updateElement(selectedNode.id, { shape: shape as ScratchpadNodeShape }, true)}>
                <SelectTrigger size="sm" className="h-6 text-xs" aria-label="Shape"><SelectValue /></SelectTrigger>
                <SelectContent position="popper"><SelectGroup>
                  {scratchpadNodeShapes.map(shape => <SelectItem key={shape} value={shape}>{shapeLabels[shape]}</SelectItem>)}
                </SelectGroup></SelectContent>
              </Select>}
              {selectedNode?.type === "sticky" && <div className="flex items-center gap-0.5" role="radiogroup" aria-label="Sticky color">
                {scratchpadStickyColors.map(color => {
                  const active = (selectedNode.data.element as Extract<ScratchpadBoardNode, { kind: "sticky" }>).color === color
                  return <button key={color} type="button" role="radio" aria-checked={active} aria-label={stickyTokens[color].replace("--chart-", "")}
                    className={`size-5 rounded-full border ${active ? "border-foreground" : "border-transparent"}`}
                    style={{ background: `color-mix(in srgb, var(${stickyTokens[color]}) 45%, var(--card))` }}
                    onClick={() => updateElement(selectedNode.id, { color }, true)} />
                })}
              </div>}
              {selectedNode && selectedNode.type !== "image" && selectedNode.type !== "stroke" && <Button type="button" size="xs" variant="ghost" onClick={() => startEditing(selectedNode.id)}>Edit</Button>}
              {selectedEdge && <>
                <Input aria-label="Arrow label" placeholder="Arrow label" className="h-6 w-36 px-1.5 text-xs"
                  value={typeof selectedEdge.label === "string" ? selectedEdge.label : ""}
                  onFocus={() => startEditing(selectedEdge.id)}
                  onBlur={stopEditing}
                  onKeyDown={event => { event.stopPropagation(); if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur() }}
                  onChange={event => updateEdge(selectedEdge.id, { label: event.currentTarget.value })} />
                <Button type="button" size="xs" variant={(selectedEdge.data as { dashed?: boolean } | undefined)?.dashed ? "secondary" : "ghost"}
                  aria-pressed={Boolean((selectedEdge.data as { dashed?: boolean } | undefined)?.dashed)}
                  onClick={() => updateEdge(selectedEdge.id, { dashed: !(selectedEdge.data as { dashed?: boolean } | undefined)?.dashed })}>Dashed</Button>
              </>}
              {!selectedNode && !selectedEdge && <span className="px-1.5 text-xs text-muted-foreground">{selectedNodes.length + selectedEdges.length} selected</span>}
              <IconButton size="icon-xs" label="Delete selection" title="Delete" className="text-muted-foreground hover:text-destructive" onClick={deleteSelection}>
                <Icon icon={Delete02Icon} size={13} />
              </IconButton>
            </Panel>}

          {!nodes.length && <Panel position="top-center" className="pointer-events-none mt-14! text-center text-xs text-muted-foreground">
            Pick a tool and click to place it, or paste and drop images and text.
          </Panel>}
          {liveStroke && <ViewportPortal>
            <svg className="pointer-events-none absolute top-0 left-0 overflow-visible text-foreground" width={1} height={1} aria-hidden="true">
              <path d={strokePath(liveStroke)} fill="currentColor" />
            </svg>
          </ViewportPortal>}
        </ReactFlow>
        {drawOverlay && <div aria-hidden="true"
          className={`absolute inset-0 z-[5] touch-none ${panning ? "pointer-events-none" : tool === "draw" ? "cursor-crosshair" : "cursor-cell"}`}
          onPointerDown={event => {
            if (event.button !== 0 || panning) return
            event.currentTarget.setPointerCapture(event.pointerId)
            const point = flowPoint(event)
            const mode = tool === "eraser" ? "eraser" : "draw"
            drawing.current = { mode, points: mode === "draw" ? [point] : [], erased: new Set() }
            if (mode === "draw") previewStroke()
            else eraseAt(point)
          }}
          onPointerMove={event => {
            const current = drawing.current
            if (!current) return
            const point = flowPoint(event)
            if (current.mode === "eraser") {
              eraseAt(point)
              return
            }
            const last = current.points.at(-1)
            if (!last) return
            if (current.points.length >= strokePointLimit || Math.hypot(point[0] - last[0], point[1] - last[1]) < 1 / flow.getZoom()) return
            current.points.push(point)
            previewStroke()
          }}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke} />}
      </div>

      {error && <p role="alert" className="border-t border-border/30 px-3 py-1.5 text-xs text-destructive">{error}</p>}

      {showMermaid && <div data-board-agent-view className="max-h-[45%] overflow-auto overscroll-contain border-t border-border/30 bg-(--settings-surface) p-3">
        <div className="mb-2 flex items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">What agents read</span>
          <CopyButton text={agentDocument} content="code" />
        </div>
        <ScratchpadDocument markdown={agentDocument} images={images} readAttachment={readAttachment} label="What agents read" className="text-[length:13px]" />
      </div>}
    </div>
  </BoardContext.Provider>
}

export default function ScratchpadBoardCanvas(props: CanvasProps) {
  return <ReactFlowProvider><CanvasInner {...props} /></ReactFlowProvider>
}
