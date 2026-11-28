import { attachmentMimeTypes, type ChatAttachment } from "./chatAttachments.ts"

export const scratchpadNodeShapes = ["rect", "rounded", "diamond", "stadium", "cylinder", "circle"] as const
export type ScratchpadNodeShape = typeof scratchpadNodeShapes[number]

export const scratchpadDirections = ["TD", "LR"] as const
export type ScratchpadDirection = typeof scratchpadDirections[number]

/** Sticky colors index the categorical chart tokens: indigo, pink, cyan, violet, teal. */
export const scratchpadStickyColors = [1, 2, 3, 4, 5] as const
export type ScratchpadStickyColor = typeof scratchpadStickyColors[number]

export const scratchpadBoardNodeKinds = ["shape", "note", "sticky", "image", "frame", "stroke"] as const
export type ScratchpadBoardNodeKind = typeof scratchpadBoardNodeKinds[number]

/**
 * Positions follow React Flow: `x`/`y` are relative to `parentId` when set, otherwise absolute.
 * A parent is always a frame listed earlier in `nodes`.
 */
type BoardNodeBase = {
  id: string
  x: number
  y: number
  width?: number
  height?: number
  parentId?: string
}

export type ScratchpadBoardNode = BoardNodeBase & (
  | { kind: "shape"; shape: ScratchpadNodeShape; label: string }
  | { kind: "note"; markdown: string }
  | { kind: "sticky"; text: string; color: ScratchpadStickyColor }
  | { kind: "image"; hash: string }
  | { kind: "frame"; title: string }
  /** Freehand points relative to the node origin, as `[x, y]` or `[x, y, pressure]`. */
  | { kind: "stroke"; points: number[][] }
)

export const scratchpadHandleSides = ["top", "right", "bottom", "left"] as const
export type ScratchpadHandleSide = typeof scratchpadHandleSides[number]

export type ScratchpadBoardEdge = {
  id: string
  source: string
  target: string
  sourceHandle?: ScratchpadHandleSide
  targetHandle?: ScratchpadHandleSide
  label?: string
  dashed?: true
}

export type ScratchpadBoard = {
  version: 1
  nodes: ScratchpadBoardNode[]
  edges: ScratchpadBoardEdge[]
  viewport?: { x: number; y: number; zoom: number }
}

/** A PNG of one frame (`frameId`) or the whole board (`null`), current only while `revision` matches the pad. */
export type ScratchpadSnapshot = {
  frameId: string | null
  hash: string
  size: number
  revision: number
}

export const scratchpadImageMimeTypes = attachmentMimeTypes.filter(
  (mime): mime is Exclude<ChatAttachment["mimeType"], "text/plain"> => mime !== "text/plain",
)

export type ScratchpadImage = ChatAttachment & {
  mimeType: Exclude<ChatAttachment["mimeType"], "text/plain">
}

export type Scratchpad = {
  id: string
  projectId: string
  title: string
  markdown: string
  board: ScratchpadBoard
  images: ScratchpadImage[]
  snapshots: ScratchpadSnapshot[]
  revision: number
  createdAt: number
  updatedAt: number
}

export type ScratchpadMention = {
  id: string
  title: string
  updatedAt: number
}

export type SaveScratchpadInput = {
  id?: string
  projectId: string
  title: string
  markdown: string
  board: ScratchpadBoard
  images: ScratchpadImage[]
  /** Omit to keep the stored snapshots, which then become stale for the new revision. */
  snapshots?: { frameId: string | null; hash: string; size: number }[]
  expectedRevision?: number
}

export const scratchpadTitleLimit = 120
export const scratchpadMarkdownLimit = 512 * 1024
export const scratchpadNodeLimit = 500
export const scratchpadEdgeLimit = 1000
export const scratchpadStrokePointLimit = 50_000
export const scratchpadNodeTextLimit = 20_000
/** Images a board can hold. */
export const scratchpadBoardImageLimit = 20
export const scratchpadBoardImageBytesLimit = 32 * 1024 * 1024
/** Images one agent turn receives, matching chat attachment limits. */
export const scratchpadImageLimit = 4
export const scratchpadImageBytesLimit = 8 * 1024 * 1024
export const scratchpadSnapshotLimit = 9
export const scratchpadSnapshotBytesLimit = 16 * 1024 * 1024
export const scratchpadInlineContextBudget = 16_000
export const scratchpadInlinePerPadBudget = 8_000

const idPattern = /^[a-zA-Z0-9_-]{1,120}$/
const hashPattern = /^[a-f0-9]{64}$/

export function emptyScratchpadBoard(): ScratchpadBoard {
  return { version: 1, nodes: [], edges: [] }
}

// ---------- Mermaid ----------

function escapeMermaidText(value: string) {
  return value
    .replaceAll("\r\n", "\n")
    .replaceAll("\r", "\n")
    .trim()
    .replaceAll('"', "#quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\n", "<br/>")
}

function escapeMermaidEdgeLabel(value: string) {
  return escapeMermaidText(value).replaceAll("|", "#124;").replaceAll("<br/>", " ")
}

function nodeDeclaration(mermaidId: string, label: string, shape: ScratchpadNodeShape) {
  const safe = escapeMermaidText(label) || "Node"
  switch (shape) {
    case "rounded": return `${mermaidId}("${safe}")`
    case "diamond": return `${mermaidId}{"${safe}"}`
    case "stadium": return `${mermaidId}(["${safe}"])`
    case "cylinder": return `${mermaidId}[("${safe}")]`
    case "circle": return `${mermaidId}(("${safe}"))`
    case "rect":
    default:
      return `${mermaidId}["${safe}"]`
  }
}

export type MermaidFlowNode = { id: string; label: string; shape: ScratchpadNodeShape; group?: string }
export type MermaidFlowGroup = { id: string; title: string; parent?: string }

/** Deterministically compiles a flowchart into Mermaid. Groups become (nested) subgraphs. */
export function compileFlowToMermaid(flow: {
  direction: ScratchpadDirection
  nodes: MermaidFlowNode[]
  edges: Pick<ScratchpadBoardEdge, "source" | "target" | "label" | "dashed">[]
  groups?: MermaidFlowGroup[]
}): string {
  const direction: ScratchpadDirection = flow.direction === "LR" ? "LR" : "TD"
  const lines = [`flowchart ${direction}`]
  if (!flow.nodes.length) return lines[0]

  const idMap = new Map(flow.nodes.map((node, index) => [node.id, `n${index}`]))
  const groups = flow.groups ?? []
  const groupIds = new Map(groups.map((group, index) => [group.id, `g${index}`]))

  const emit = (group: string | undefined, depth: number) => {
    const indent = "  ".repeat(depth)
    for (const node of flow.nodes) {
      if (node.group === group) lines.push(`${indent}${nodeDeclaration(idMap.get(node.id)!, node.label, node.shape)}`)
    }
    for (const child of groups) {
      if (child.parent !== group) continue
      lines.push(`${indent}subgraph ${groupIds.get(child.id)}["${escapeMermaidText(child.title) || "Frame"}"]`)
      emit(child.id, depth + 1)
      lines.push(`${indent}end`)
    }
  }
  emit(undefined, 1)

  for (const edge of flow.edges) {
    const source = idMap.get(edge.source)
    const target = idMap.get(edge.target)
    if (!source || !target) continue
    const arrow = edge.dashed ? "-.->" : "-->"
    const label = edge.label ? escapeMermaidEdgeLabel(edge.label) : ""
    lines.push(label ? `  ${source} ${arrow}|"${label}"| ${target}` : `  ${source} ${arrow} ${target}`)
  }

  return lines.join("\n")
}

// ---------- Board geometry ----------

type Placed = { node: ScratchpadBoardNode; x: number; y: number; frame?: string }

/** Absolute positions and the nearest enclosing frame for every node. */
function placeNodes(board: ScratchpadBoard) {
  const placed = new Map<string, Placed>()
  for (const node of board.nodes) {
    const parent = node.parentId ? placed.get(node.parentId) : undefined
    placed.set(node.id, {
      node,
      x: node.x + (parent?.x ?? 0),
      y: node.y + (parent?.y ?? 0),
      frame: parent ? parent.node.id : undefined,
    })
  }
  return placed
}

function center(entry: Placed) {
  return { x: entry.x + (entry.node.width ?? 0) / 2, y: entry.y + (entry.node.height ?? 0) / 2 }
}

/** Mostly horizontal arrows read as left-to-right; everything else as top-down. */
export function inferBoardDirection(board: ScratchpadBoard): ScratchpadDirection {
  const placed = placeNodes(board)
  let horizontal = 0
  let vertical = 0
  for (const edge of board.edges) {
    const source = placed.get(edge.source)
    const target = placed.get(edge.target)
    if (!source || !target) continue
    const a = center(source)
    const b = center(target)
    if (Math.abs(b.x - a.x) > Math.abs(b.y - a.y)) horizontal++
    else vertical++
  }
  return horizontal > vertical ? "LR" : "TD"
}

const readingRow = 80

function readingOrder(a: Placed, b: Placed) {
  return Math.floor(a.y / readingRow) - Math.floor(b.y / readingRow) || a.x - b.x
}

function firstLine(value: string, limit = 80) {
  const line = value.split(/\r?\n/).map(entry => entry.replace(/^#+\s*/, "").trim()).find(Boolean) ?? ""
  return line.length > limit ? `${line.slice(0, limit - 1)}…` : line
}

function graphLabel(node: ScratchpadBoardNode, images: Map<string, ScratchpadImage>) {
  switch (node.kind) {
    case "shape": return node.label
    case "note": return firstLine(node.markdown) || "Note"
    case "sticky": return firstLine(node.text) || "Sticky"
    case "image": return `Image: ${images.get(node.hash)?.name ?? "image"}`
    default: return ""
  }
}

/** Element kinds an arrow can connect. */
export const scratchpadConnectableKinds: ReadonlySet<ScratchpadBoardNodeKind> = new Set(["shape", "note", "sticky", "image"])
const graphKinds = scratchpadConnectableKinds

/** Every shape plus any note, sticky or image joined by an arrow, in reading order (the Mermaid `n0`, `n1`… order). */
function graphMembers(board: ScratchpadBoard, placed = placeNodes(board)) {
  const connected = new Set(board.edges.flatMap(edge => [edge.source, edge.target]))
  return [...placed.values()]
    .filter(entry => graphKinds.has(entry.node.kind) && (entry.node.kind === "shape" || connected.has(entry.node.id)))
    .sort(readingOrder)
}

/** Mermaid for the board's graph with frames as subgraphs. Notes and stickies are labeled by their first line. */
export function compileBoardToMermaid(board: ScratchpadBoard, images: ScratchpadImage[] = []) {
  const placed = placeNodes(board)
  const imageMap = new Map(images.map(image => [image.hash, image]))
  const members = graphMembers(board, placed)
  if (!members.length) return ""

  const usedFrames = new Set<string>()
  for (const entry of members) {
    let frame = entry.frame
    while (frame && !usedFrames.has(frame)) {
      usedFrames.add(frame)
      frame = placed.get(frame)?.frame
    }
  }
  const groups = board.nodes
    .filter((node): node is Extract<ScratchpadBoardNode, { kind: "frame" }> => node.kind === "frame" && usedFrames.has(node.id))
    .map(node => ({ id: node.id, title: node.title, parent: placed.get(node.id)?.frame }))

  const memberIds = new Set(members.map(entry => entry.node.id))
  return compileFlowToMermaid({
    direction: inferBoardDirection(board),
    nodes: members.map(entry => ({
      id: entry.node.id,
      label: graphLabel(entry.node, imageMap),
      shape: entry.node.kind === "shape" ? entry.node.shape : entry.node.kind === "note" ? "rounded" : "rect",
      group: entry.frame,
    })),
    edges: board.edges.filter(edge => memberIds.has(edge.source) && memberIds.has(edge.target)),
    groups,
  })
}

// ---------- Agent document ----------

export function deriveScratchpadTitle(title: string, markdown: string) {
  const trimmed = title.trim()
  if (trimmed) return trimmed.slice(0, scratchpadTitleLimit)
  const heading = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim()
  if (heading) return heading.slice(0, scratchpadTitleLimit)
  const firstLine = markdown.split(/\r?\n/).map(line => line.trim()).find(Boolean)
  if (firstLine) return firstLine.slice(0, scratchpadTitleLimit)
  return "Untitled scratchpad"
}

function quoteBlock(value: string) {
  return value.trim().split(/\r?\n/).map(line => line ? `> ${line}` : ">").join("\n")
}

/** Snapshots that still describe the saved revision. */
export function currentScratchpadSnapshots(pad: Pick<Scratchpad, "snapshots" | "revision">) {
  return pad.snapshots.filter(snapshot => snapshot.revision === pad.revision)
}

/**
 * The agent-readable text for a pad: the Notes panel, a Mermaid flowchart of the board's graph, then
 * every note, sticky, image and hand-drawn mark by frame in reading order. Notes and stickies always
 * appear in full here, tagged with their diagram node when the flowchart includes them, because the
 * flowchart shows only their first line.
 */
export function scratchpadAgentDocument(
  pad: Pick<Scratchpad, "title" | "markdown" | "board" | "images" | "snapshots" | "revision" | "updatedAt">,
  { snapshotNote = true }: { snapshotNote?: boolean } = {},
) {
  const sections: string[] = []
  const notes = pad.markdown.trim()
  if (notes) sections.push(`## Notes\n\n${notes}`)

  const mermaid = compileBoardToMermaid(pad.board, pad.images)
  if (mermaid && !notes.includes(mermaid)) sections.push(`## Board diagram\n\n\`\`\`mermaid\n${mermaid}\n\`\`\``)

  const placed = placeNodes(pad.board)
  const graphIds = new Map(graphMembers(pad.board, placed).map((entry, index) => [entry.node.id, `n${index}`]))
  const imageMap = new Map(pad.images.map(image => [image.hash, image]))
  const placedImages = new Set<string>()
  const byFrame = new Map<string | undefined, Placed[]>()
  for (const entry of placed.values()) {
    if (entry.node.kind === "image") placedImages.add(entry.node.hash)
    // Shapes are fully described by the flowchart; everything else is listed.
    if (entry.node.kind === "shape" || entry.node.kind === "frame") continue
    byFrame.set(entry.frame, [...byFrame.get(entry.frame) ?? [], entry])
  }

  const frames = [undefined, ...pad.board.nodes.filter(node => node.kind === "frame").map(node => node.id)]
  for (const frameId of frames) {
    const entries = byFrame.get(frameId)
    if (!entries?.length) continue
    const frame = frameId ? placed.get(frameId)?.node : undefined
    const heading = frame?.kind === "frame" ? `## Frame: ${frame.title.trim() || "Untitled frame"}` : "## Board"
    const lines: string[] = []
    let strokes = 0
    for (const entry of entries.sort(readingOrder)) {
      const node = entry.node
      const tag = graphIds.has(node.id) ? ` (diagram node ${graphIds.get(node.id)})` : ""
      if (node.kind === "note" && node.markdown.trim()) lines.push(`Note${tag}:\n${quoteBlock(node.markdown)}`)
      else if (node.kind === "sticky" && node.text.trim()) lines.push(`Sticky${tag}:\n${quoteBlock(node.text)}`)
      else if (node.kind === "image") lines.push(`Image${tag}: ${imageMap.get(node.hash)?.name ?? "image"}`)
      else if (node.kind === "stroke") strokes++
    }
    if (strokes) lines.push(`- ${strokes} hand-drawn mark${strokes === 1 ? "" : "s"}; see the snapshot image if one is attached.`)
    if (lines.length) sections.push(`${heading}\n\n${lines.join("\n\n")}`)
  }

  const unplaced = pad.images.filter(image => !placedImages.has(image.hash))
  if (unplaced.length) sections.push(`Attached images (${unplaced.length}): ${unplaced.map(image => image.name).join(", ")}`)

  const snapshots = currentScratchpadSnapshots(pad).length
  if (snapshotNote && pad.board.nodes.length && !snapshots) sections.push("[No current board snapshot; the board changed after its last render.]")

  return sections.join("\n\n") || "(Empty scratchpad)"
}

// ---------- Validation ----------

function asObject(value: unknown, message: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(message)
  return value as Record<string, unknown>
}

function finite(value: unknown) {
  return typeof value === "number" && Number.isFinite(value)
}

function round(value: number) {
  return Math.round(value * 100) / 100
}

/** Validates image metadata against a count and byte budget (a turn's by default). */
export function validateScratchpadImages(
  value: unknown,
  limit = scratchpadImageLimit,
  bytesLimit = scratchpadImageBytesLimit,
): ScratchpadImage[] {
  if (!Array.isArray(value) || value.length > limit) {
    throw new Error(`Scratchpads can have up to ${limit} images.`)
  }
  let total = 0
  const seen = new Set<string>()
  const images: ScratchpadImage[] = []
  for (const entry of value) {
    const item = asObject(entry, "Invalid scratchpad image.")
    if (typeof item.hash !== "string" || !hashPattern.test(item.hash) ||
        typeof item.name !== "string" || !item.name.trim() || item.name.length > 255 || /[\x00-\x1f\x7f/\\]/.test(item.name) ||
        !scratchpadImageMimeTypes.includes(item.mimeType as ScratchpadImage["mimeType"]) ||
        !Number.isSafeInteger(item.size) || Number(item.size) < 0) {
      throw new Error("Invalid scratchpad image.")
    }
    if (seen.has(item.hash)) continue
    seen.add(item.hash)
    total += Number(item.size)
    images.push({
      hash: item.hash,
      name: item.name,
      mimeType: item.mimeType as ScratchpadImage["mimeType"],
      size: Number(item.size),
    })
  }
  if (total > bytesLimit) {
    throw new Error(`Scratchpad images can total up to ${Math.round(bytesLimit / 1024 / 1024)} MiB.`)
  }
  return images
}

function text(value: unknown, limit: number, message: string) {
  if (typeof value !== "string" || value.length > limit) throw new Error(message)
  return value
}

export function validateScratchpadBoard(value: unknown, images: ScratchpadImage[]): ScratchpadBoard {
  const raw = asObject(value ?? emptyScratchpadBoard(), "Invalid scratchpad board.")
  if (raw.version !== 1) throw new Error("Unsupported scratchpad board version.")
  if (!Array.isArray(raw.nodes) || raw.nodes.length > scratchpadNodeLimit) {
    throw new Error(`A board can have up to ${scratchpadNodeLimit} elements.`)
  }
  if (!Array.isArray(raw.edges) || raw.edges.length > scratchpadEdgeLimit) {
    throw new Error(`A board can have up to ${scratchpadEdgeLimit} arrows.`)
  }
  const imageHashes = new Set(images.map(image => image.hash))
  const kinds = new Map<string, ScratchpadBoardNodeKind>()
  let strokePoints = 0

  const nodes: ScratchpadBoardNode[] = raw.nodes.map(rawNode => {
    const node = asObject(rawNode, "Invalid board element.")
    if (typeof node.id !== "string" || !idPattern.test(node.id) || kinds.has(node.id)) {
      throw new Error("Invalid or duplicate board element.")
    }
    if (!scratchpadBoardNodeKinds.includes(node.kind as ScratchpadBoardNodeKind)) throw new Error("Invalid board element kind.")
    if (!finite(node.x) || !finite(node.y)) throw new Error("Invalid board element position.")
    for (const size of [node.width, node.height]) {
      if (size !== undefined && (!finite(size) || Number(size) <= 0 || Number(size) > 100_000)) throw new Error("Invalid board element size.")
    }
    if (node.parentId !== undefined && (typeof node.parentId !== "string" || kinds.get(node.parentId) !== "frame")) {
      throw new Error("A board element's parent must be a frame listed before it.")
    }
    const base: BoardNodeBase = {
      id: node.id,
      x: round(Number(node.x)),
      y: round(Number(node.y)),
      ...(node.width !== undefined ? { width: round(Number(node.width)) } : {}),
      ...(node.height !== undefined ? { height: round(Number(node.height)) } : {}),
      ...(node.parentId !== undefined ? { parentId: node.parentId as string } : {}),
    }
    const kind = node.kind as ScratchpadBoardNodeKind
    kinds.set(node.id, kind)
    switch (kind) {
      case "shape":
        if (!scratchpadNodeShapes.includes(node.shape as ScratchpadNodeShape)) throw new Error("Invalid board shape.")
        return { ...base, kind, shape: node.shape as ScratchpadNodeShape, label: text(node.label, 500, "Invalid shape label.") }
      case "note":
        return { ...base, kind, markdown: text(node.markdown, scratchpadNodeTextLimit, "Board note is too long.") }
      case "sticky":
        if (!scratchpadStickyColors.includes(node.color as ScratchpadStickyColor)) throw new Error("Invalid sticky color.")
        return { ...base, kind, text: text(node.text, scratchpadNodeTextLimit, "Sticky note is too long."), color: node.color as ScratchpadStickyColor }
      case "image":
        if (typeof node.hash !== "string" || !imageHashes.has(node.hash)) throw new Error("A board image must be one of the scratchpad's images.")
        return { ...base, kind, hash: node.hash }
      case "frame":
        return { ...base, kind, title: text(node.title, scratchpadTitleLimit, "Invalid frame title.") }
      case "stroke": {
        if (!Array.isArray(node.points) || node.points.length < 1) throw new Error("Invalid stroke.")
        strokePoints += node.points.length
        if (strokePoints > scratchpadStrokePointLimit) throw new Error("This board has too many drawn points.")
        const points = node.points.map(point => {
          if (!Array.isArray(point) || point.length < 2 || point.length > 3 || !point.every(finite)) throw new Error("Invalid stroke point.")
          return point.map(entry => round(Number(entry)))
        })
        return { ...base, kind, points }
      }
    }
  })

  const seenEdges = new Set<string>()
  const edges: ScratchpadBoardEdge[] = raw.edges.map(rawEdge => {
    const edge = asObject(rawEdge, "Invalid board arrow.")
    if (typeof edge.id !== "string" || !idPattern.test(edge.id) || seenEdges.has(edge.id)) {
      throw new Error("Invalid or duplicate board arrow.")
    }
    seenEdges.add(edge.id)
    const sourceKind = typeof edge.source === "string" ? kinds.get(edge.source) : undefined
    const targetKind = typeof edge.target === "string" ? kinds.get(edge.target) : undefined
    if (!sourceKind || !targetKind || !graphKinds.has(sourceKind) || !graphKinds.has(targetKind)) {
      throw new Error("Arrows connect shapes, notes, stickies and images.")
    }
    if (edge.label !== undefined && (typeof edge.label !== "string" || edge.label.length > 200)) {
      throw new Error("Invalid arrow label.")
    }
    for (const side of [edge.sourceHandle, edge.targetHandle]) {
      if (side !== undefined && !scratchpadHandleSides.includes(side as ScratchpadHandleSide)) throw new Error("Invalid arrow handle.")
    }
    return {
      id: edge.id,
      source: edge.source as string,
      target: edge.target as string,
      ...(edge.sourceHandle ? { sourceHandle: edge.sourceHandle as ScratchpadHandleSide } : {}),
      ...(edge.targetHandle ? { targetHandle: edge.targetHandle as ScratchpadHandleSide } : {}),
      ...(edge.label ? { label: edge.label as string } : {}),
      ...(edge.dashed === true ? { dashed: true as const } : {}),
    }
  })

  let viewport: ScratchpadBoard["viewport"]
  if (raw.viewport !== undefined) {
    const view = asObject(raw.viewport, "Invalid board viewport.")
    if (!finite(view.x) || !finite(view.y) || !finite(view.zoom) || Number(view.zoom) <= 0) throw new Error("Invalid board viewport.")
    viewport = { x: round(Number(view.x)), y: round(Number(view.y)), zoom: round(Number(view.zoom)) }
  }

  return { version: 1, nodes, edges, ...(viewport ? { viewport } : {}) }
}

function validateSnapshots(value: unknown, board: ScratchpadBoard): SaveScratchpadInput["snapshots"] {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length > scratchpadSnapshotLimit) {
    throw new Error(`A scratchpad can have up to ${scratchpadSnapshotLimit} snapshots.`)
  }
  const frames = new Set(board.nodes.filter(node => node.kind === "frame").map(node => node.id))
  const seen = new Set<string>()
  let total = 0
  return value.map(entry => {
    const item = asObject(entry, "Invalid scratchpad snapshot.")
    const frameId = item.frameId === null ? null : typeof item.frameId === "string" && frames.has(item.frameId) ? item.frameId : undefined
    if (frameId === undefined) throw new Error("A snapshot must belong to the board or one of its frames.")
    const key = frameId ?? ""
    if (seen.has(key)) throw new Error("Duplicate scratchpad snapshot.")
    seen.add(key)
    if (typeof item.hash !== "string" || !hashPattern.test(item.hash) || !Number.isSafeInteger(item.size) || Number(item.size) < 1) {
      throw new Error("Invalid scratchpad snapshot.")
    }
    total += Number(item.size)
    if (total > scratchpadSnapshotBytesLimit) throw new Error("Scratchpad snapshots can total up to 16 MiB.")
    return { frameId, hash: item.hash, size: Number(item.size) }
  })
}

export function validateSaveScratchpadInput(value: unknown): SaveScratchpadInput {
  const input = asObject(value, "Invalid scratchpad request.")
  if (input.id !== undefined && (typeof input.id !== "string" || !idPattern.test(input.id))) {
    throw new Error("Invalid scratchpad identity.")
  }
  if (typeof input.projectId !== "string" || !idPattern.test(input.projectId)) {
    throw new Error("Choose a registered project for this scratchpad.")
  }
  if (typeof input.title !== "string" || input.title.length > scratchpadTitleLimit) {
    throw new Error("Scratchpad title must be 120 characters or fewer.")
  }
  if (typeof input.markdown !== "string" || input.markdown.length > scratchpadMarkdownLimit) {
    throw new Error("Scratchpad Markdown exceeds the 512 KiB limit.")
  }
  if (input.expectedRevision !== undefined && (!Number.isSafeInteger(input.expectedRevision) || Number(input.expectedRevision) < 1)) {
    throw new Error("Invalid scratchpad revision.")
  }
  const images = validateScratchpadImages(input.images ?? [], scratchpadBoardImageLimit, scratchpadBoardImageBytesLimit)
  const board = validateScratchpadBoard(input.board, images)
  const snapshots = validateSnapshots(input.snapshots, board)
  return {
    id: input.id,
    projectId: input.projectId,
    title: deriveScratchpadTitle(input.title, input.markdown),
    markdown: input.markdown,
    board,
    images,
    ...(snapshots ? { snapshots } : {}),
    expectedRevision: input.expectedRevision as number | undefined,
  }
}
