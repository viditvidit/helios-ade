import "@xyflow/react/dist/style.css"
import { useCallback, useMemo, useRef, useState, type CSSProperties } from "react"
import {
  addEdge,
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeChangeset,
  type Node,
  type NodeChangeset,
  type NodeProps,
} from "@xyflow/react"
import { Add01Icon, ArrowLeft01Icon, Delete02Icon, GitForkIcon, SourceCodeIcon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Icon } from "@/components/ui/icon"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { CopyButton } from "@/components/CopyButton"
import { MermaidDiagram } from "@/components/MermaidDiagram"
import { usePreferences } from "@/shared/PreferencesProvider"
import {
  compileFlowToMermaid,
  scratchpadNodeShapes,
  inferBoardDirection,
  type ScratchpadBoard,
  type ScratchpadBoardEdge,
  type ScratchpadBoardNode,
  type ScratchpadDirection,
  type ScratchpadNodeShape,
} from "@/shared/scratchpads"
import { uid } from "@/features/Sessions"

// Interim editor for the board's shapes and the arrows between them. Phase 2 replaces it with the full board canvas.
type ScratchpadDiagramNode = { id: string; label: string; shape: ScratchpadNodeShape; x: number; y: number }
type ScratchpadDiagramEdge = { id: string; source: string; target: string; label?: string }
type ScratchpadDiagram = {
  id: string
  title: string
  direction: ScratchpadDirection
  nodes: ScratchpadDiagramNode[]
  edges: ScratchpadDiagramEdge[]
  mermaid: string
}

function boardToDiagram(board: ScratchpadBoard): ScratchpadDiagram {
  const nodes = board.nodes.flatMap(node => node.kind === "shape" ? [{ id: node.id, label: node.label, shape: node.shape, x: node.x, y: node.y }] : [])
  const ids = new Set(nodes.map(node => node.id))
  const edges = board.edges.filter(edge => ids.has(edge.source) && ids.has(edge.target))
  const direction = inferBoardDirection(board)
  return { id: "board", title: "Board", direction, nodes, edges, mermaid: compileFlowToMermaid({ direction, nodes, edges }) }
}

/** Replaces the board's shapes and shape-to-shape arrows, keeping every other element. */
function mergeDiagram(board: ScratchpadBoard, diagram: ScratchpadDiagram): ScratchpadBoard {
  const previous = new Map(board.nodes.map(node => [node.id, node]))
  const shapes: ScratchpadBoardNode[] = diagram.nodes.map(node => {
    const existing = previous.get(node.id)
    return {
      ...(existing?.kind === "shape" ? existing : {}),
      id: node.id, kind: "shape", shape: node.shape, label: node.label, x: node.x, y: node.y,
    }
  })
  const nodes = [...board.nodes.filter(node => node.kind !== "shape"), ...shapes]
  const kinds = new Map(nodes.map(node => [node.id, node.kind]))
  const kept = board.edges.filter(edge =>
    kinds.has(edge.source) && kinds.has(edge.target) && !(kinds.get(edge.source) === "shape" && kinds.get(edge.target) === "shape"))
  const edges: ScratchpadBoardEdge[] = [...kept, ...diagram.edges]
  return { ...board, nodes, edges }
}

type FlowNodeData = {
  label: string
  shape: ScratchpadNodeShape
  direction: ScratchpadDirection
}

type FlowNode = Node<FlowNodeData, "scratchpad">

const shapeLabels: Record<ScratchpadNodeShape, string> = {
  rect: "Box",
  rounded: "Rounded",
  diamond: "Decision",
  stadium: "Start / End",
  cylinder: "Database",
  circle: "Circle",
}

function shapeClass(shape: ScratchpadNodeShape) {
  switch (shape) {
    case "rounded": return "rounded-2xl"
    case "stadium": return "rounded-full px-4"
    case "diamond": return "rounded-sm border-dashed ring-1 ring-inset ring-border/40"
    case "cylinder": return "rounded-md border-t-4 border-t-primary/50"
    case "circle": return "min-w-[68px] rounded-full px-3 text-center"
    case "rect":
    default: return "rounded-md"
  }
}

function ScratchpadFlowNode({ data, selected }: NodeProps<FlowNode>) {
  const horizontal = data.direction === "LR"
  return <div className={`min-w-[110px] max-w-[220px] border bg-card px-3 py-2 text-xs text-foreground shadow-xs transition-colors ${shapeClass(data.shape)} ${selected ? "border-ring ring-2 ring-ring/30" : "border-border"}`}>
    <Handle type="target" position={horizontal ? Position.Left : Position.Top} className="size-2! border-background! bg-muted-foreground!" />
    <div className="flex items-center justify-center gap-1.5 text-center leading-snug wrap-anywhere">
      {data.shape === "diamond" && <span aria-hidden="true" className="text-[10px] text-muted-foreground">◆</span>}
      <span>{data.label || "Node"}</span>
    </div>
    <Handle type="source" position={horizontal ? Position.Right : Position.Bottom} className="size-2! border-background! bg-foreground!" />
  </div>
}

const nodeTypes = { scratchpad: ScratchpadFlowNode }

function toFlowNodes(nodes: ScratchpadDiagramNode[], direction: ScratchpadDirection): FlowNode[] {
  return nodes.map(node => ({
    id: node.id,
    type: "scratchpad",
    position: { x: node.x, y: node.y },
    data: { label: node.label, shape: node.shape, direction },
  }))
}

function toFlowEdges(edges: ScratchpadDiagramEdge[]): Edge[] {
  return edges.map(edge => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    label: edge.label,
    animated: false,
  }))
}

function toDiagramState(
  base: Pick<ScratchpadDiagram, "id" | "title" | "direction">,
  nodes: FlowNode[],
  edges: Edge[],
): ScratchpadDiagram {
  const cleanNodes: ScratchpadDiagramNode[] = nodes.map(node => ({
    id: node.id,
    label: node.data.label,
    shape: node.data.shape,
    x: Math.round(node.position.x * 100) / 100,
    y: Math.round(node.position.y * 100) / 100,
  }))
  const cleanEdges: ScratchpadDiagramEdge[] = edges.map(edge => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    ...(typeof edge.label === "string" && edge.label.trim() ? { label: edge.label.trim() } : {}),
  }))
  return {
    id: base.id,
    title: base.title,
    direction: base.direction,
    nodes: cleanNodes,
    edges: cleanEdges,
    mermaid: compileFlowToMermaid({ direction: base.direction, nodes: cleanNodes, edges: cleanEdges }),
  }
}

const flowThemeStyle: CSSProperties = {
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
} as CSSProperties

function CanvasInner({
  diagram,
  onChange,
  onBack,
  onInsertIntoNotes,
}: {
  diagram: ScratchpadDiagram
  onChange: (next: ScratchpadDiagram) => void
  onBack: () => void
  onInsertIntoNotes?: (mermaid: string) => void
}) {
  const { dark } = usePreferences()
  const { fitView } = useReactFlow()
  const [title, setTitle] = useState(diagram.title)
  const [direction, setDirection] = useState<ScratchpadDirection>(diagram.direction)
  const [nodes, setNodes] = useState<FlowNode[]>(() => toFlowNodes(diagram.nodes, diagram.direction))
  const [edges, setEdges] = useState<Edge[]>(() => toFlowEdges(diagram.edges))
  const [showMermaid, setShowMermaid] = useState(false)

  const titleRef = useRef(title)
  const directionRef = useRef(direction)
  const nodesRef = useRef(nodes)
  const edgesRef = useRef(edges)
  titleRef.current = title
  directionRef.current = direction
  nodesRef.current = nodes
  edgesRef.current = edges

  const emit = useCallback((nextTitle: string, nextDirection: ScratchpadDirection, nextNodes: FlowNode[], nextEdges: Edge[]) => {
    onChange(toDiagramState({ id: diagram.id, title: nextTitle, direction: nextDirection }, nextNodes, nextEdges))
  }, [diagram.id, onChange])

  const selectedNode = useMemo(() => nodes.find(node => node.selected), [nodes])
  const selectedEdge = useMemo(() => edges.find(edge => edge.selected), [edges])

  const commitNodes = useCallback((updater: (current: FlowNode[]) => FlowNode[]) => {
    const next = updater(nodesRef.current)
    nodesRef.current = next
    setNodes(next)
    emit(titleRef.current, directionRef.current, next, edgesRef.current)
  }, [emit])

  const commitEdges = useCallback((updater: (current: Edge[]) => Edge[]) => {
    const next = updater(edgesRef.current)
    edgesRef.current = next
    setEdges(next)
    emit(titleRef.current, directionRef.current, nodesRef.current, next)
  }, [emit])

  function addNode() {
    const offset = nodesRef.current.length
    const dir = directionRef.current
    const nextNode: FlowNode = {
      id: `node-${uid().slice(0, 8)}`,
      type: "scratchpad",
      position: dir === "LR"
        ? { x: 60 + offset * 140, y: 60 + (offset % 3) * 60 }
        : { x: 60 + (offset % 3) * 140, y: 60 + offset * 90 },
      data: { label: `Step ${offset + 1}`, shape: "rect", direction: dir },
      selected: true,
    }
    const nextNodes = [...nodesRef.current.map(node => ({ ...node, selected: false })), nextNode]
    nodesRef.current = nextNodes
    setNodes(nextNodes)
    emit(titleRef.current, dir, nextNodes, edgesRef.current)
  }

  function toggleDirection() {
    const nextDir: ScratchpadDirection = directionRef.current === "TD" ? "LR" : "TD"
    directionRef.current = nextDir
    setDirection(nextDir)
    const nextNodes = nodesRef.current.map(node => ({ ...node, data: { ...node.data, direction: nextDir } }))
    nodesRef.current = nextNodes
    setNodes(nextNodes)
    emit(titleRef.current, nextDir, nextNodes, edgesRef.current)
    requestAnimationFrame(() => void fitView({ padding: 0.2 }))
  }

  const onConnect = useCallback((connection: Connection) => {
    commitEdges(current => addEdge({ ...connection, id: `edge-${uid().slice(0, 8)}` }, current))
  }, [commitEdges])

  const handleNodesChange = useCallback((changes: NodeChangeset<FlowNode>) => {
    const next = changes.applyTo(nodesRef.current)
    nodesRef.current = next
    setNodes(next)
    const dropped = changes.getByType("position").some(change => !change.dragging)
    const removed = changes.getByType("remove").length > 0
    if (dropped || removed) emit(titleRef.current, directionRef.current, next, edgesRef.current)
  }, [emit])

  const handleEdgesChange = useCallback((changes: EdgeChangeset<Edge>) => {
    const next = changes.applyTo(edgesRef.current)
    edgesRef.current = next
    setEdges(next)
    if (changes.getByType("remove").length > 0) emit(titleRef.current, directionRef.current, nodesRef.current, next)
  }, [emit])

  const mermaid = useMemo(() => compileFlowToMermaid({
    direction,
    nodes: nodes.map(node => ({ id: node.id, label: node.data.label, shape: node.data.shape, x: node.position.x, y: node.position.y })),
    edges: edges.map(edge => ({ id: edge.id, source: edge.source, target: edge.target, label: typeof edge.label === "string" ? edge.label : undefined })),
  }), [direction, nodes, edges])

  return <div className="flex min-h-0 flex-1 flex-col">
    <div className="flex flex-wrap items-center gap-1.5 border-b border-border/30 px-2.5 py-1.5">
      <Button type="button" size="xs" variant="ghost" onClick={onBack} aria-label="Back to scratchpad notes">
        <Icon icon={ArrowLeft01Icon} />Notes
      </Button>
      <Input value={title} aria-label="Diagram title" className="h-7 min-w-[120px] flex-1 border-border/30 bg-transparent px-2 text-xs"
        onChange={event => {
          const nextTitle = event.currentTarget.value
          titleRef.current = nextTitle
          setTitle(nextTitle)
          emit(nextTitle, directionRef.current, nodesRef.current, edgesRef.current)
        }} />
      <Button type="button" size="xs" variant="outline" onClick={addNode}><Icon icon={Add01Icon} />Node</Button>
      <Button type="button" size="xs" variant="ghost" onClick={toggleDirection} title="Toggle layout direction">
        <Icon icon={GitForkIcon} />{direction}
      </Button>
      <Button type="button" size="xs" variant="ghost" onClick={() => void fitView({ padding: 0.2 })}>Fit</Button>
      <Button type="button" size="xs" variant={showMermaid ? "secondary" : "ghost"} onClick={() => setShowMermaid(open => !open)}>
        <Icon icon={SourceCodeIcon} />Mermaid
      </Button>
    </div>

    {(selectedNode || selectedEdge) && <div className="flex flex-wrap items-center gap-1.5 border-b border-border/30 bg-(--settings-surface) px-2.5 py-1.5">
      {selectedNode && <>
        <Input value={selectedNode.data.label} aria-label="Selected node label" placeholder="Node label"
          className="h-7 min-w-[110px] flex-1 bg-background px-2 text-xs"
          onChange={event => {
            const label = event.currentTarget.value
            commitNodes(current => current.map(node => node.id === selectedNode.id ? { ...node, data: { ...node.data, label } } : node))
          }} />
        <Select value={selectedNode.data.shape} onValueChange={shape => {
          commitNodes(current => current.map(node => node.id === selectedNode.id ? { ...node, data: { ...node.data, shape: shape as ScratchpadNodeShape } } : node))
        }}>
          <SelectTrigger size="sm" className="h-7 text-xs" aria-label="Node shape"><SelectValue /></SelectTrigger>
          <SelectContent position="popper"><SelectGroup>
            {scratchpadNodeShapes.map(shape => <SelectItem key={shape} value={shape}>{shapeLabels[shape]}</SelectItem>)}
          </SelectGroup></SelectContent>
        </Select>
        <Button type="button" size="xs" variant="ghost" className="text-destructive" aria-label="Delete selected node" onClick={() => {
          const id = selectedNode.id
          const nextNodes = nodesRef.current.filter(node => node.id !== id)
          const nextEdges = edgesRef.current.filter(edge => edge.source !== id && edge.target !== id)
          nodesRef.current = nextNodes
          edgesRef.current = nextEdges
          setNodes(nextNodes)
          setEdges(nextEdges)
          emit(titleRef.current, directionRef.current, nextNodes, nextEdges)
        }}><Icon icon={Delete02Icon} /></Button>
      </>}
      {!selectedNode && selectedEdge && <>
        <Input value={typeof selectedEdge.label === "string" ? selectedEdge.label : ""} aria-label="Selected edge label"
          placeholder="Edge label (optional)" className="h-7 min-w-[140px] flex-1 bg-background px-2 text-xs"
          onChange={event => {
            const label = event.currentTarget.value
            commitEdges(current => current.map(edge => edge.id === selectedEdge.id ? { ...edge, label } : edge))
          }} />
        <Button type="button" size="xs" variant="ghost" className="text-destructive" aria-label="Delete selected edge" onClick={() => {
          commitEdges(current => current.filter(edge => edge.id !== selectedEdge.id))
        }}><Icon icon={Delete02Icon} /></Button>
      </>}
    </div>}

    <div className="relative min-h-[260px] flex-1 bg-background">
      <ReactFlow
        className={dark ? "dark" : "light"}
        style={flowThemeStyle}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={handleNodesChange}
        onEdgesChange={handleEdgesChange}
        onConnect={onConnect}
        fitView
        deleteKeyCode={["Backspace", "Delete"]}
      >
        <Background gap={16} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>

    {showMermaid && <div className="max-h-[42%] overflow-auto border-t border-border/30 bg-(--settings-surface) p-2.5">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">Compiled Mermaid for agents</span>
        <div className="flex items-center gap-1">
          {onInsertIntoNotes && <Button type="button" size="xs" variant="outline" onClick={() => onInsertIntoNotes(mermaid)}>Insert in notes</Button>}
          <CopyButton text={mermaid} content="code" />
        </div>
      </div>
      <MermaidDiagram source={mermaid} fallback={<pre className="overflow-auto rounded-sm bg-muted p-2 text-[11px]">{mermaid}</pre>} />
      <pre className="mt-2 overflow-auto rounded-sm bg-muted p-2 font-mono text-[11px] text-muted-foreground">{mermaid}</pre>
    </div>}
  </div>
}

export default function ScratchpadFlowCanvas({ board, onChange, ...props }: {
  board: ScratchpadBoard
  onChange: (next: ScratchpadBoard) => void
  onBack: () => void
  onInsertIntoNotes?: (mermaid: string) => void
}) {
  const [diagram] = useState(() => boardToDiagram(board))
  const boardRef = useRef(board)
  boardRef.current = board
  const change = useCallback((next: ScratchpadDiagram) => onChange(mergeDiagram(boardRef.current, next)), [onChange])
  return <ReactFlowProvider><CanvasInner {...props} diagram={diagram} onChange={change} /></ReactFlowProvider>
}
