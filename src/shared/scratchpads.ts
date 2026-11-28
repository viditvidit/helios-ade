import { attachmentMimeTypes, type ChatAttachment } from "./chatAttachments.ts"

export const scratchpadNodeShapes = ["rect", "rounded", "diamond", "stadium", "cylinder", "circle"] as const
export type ScratchpadNodeShape = typeof scratchpadNodeShapes[number]

export const scratchpadDirections = ["TD", "LR"] as const
export type ScratchpadDirection = typeof scratchpadDirections[number]

export type ScratchpadDiagramNode = {
  id: string
  label: string
  shape: ScratchpadNodeShape
  x: number
  y: number
}

export type ScratchpadDiagramEdge = {
  id: string
  source: string
  target: string
  label?: string
}

export type ScratchpadDiagram = {
  id: string
  title: string
  direction: ScratchpadDirection
  nodes: ScratchpadDiagramNode[]
  edges: ScratchpadDiagramEdge[]
  mermaid: string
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
  diagrams: ScratchpadDiagram[]
  images: ScratchpadImage[]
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
  diagrams: ScratchpadDiagram[]
  images: ScratchpadImage[]
  expectedRevision?: number
}

export const scratchpadTitleLimit = 120
export const scratchpadMarkdownLimit = 512 * 1024
export const scratchpadDiagramLimit = 20
export const scratchpadNodeLimit = 120
export const scratchpadEdgeLimit = 240
export const scratchpadImageLimit = 4
export const scratchpadImageBytesLimit = 8 * 1024 * 1024
export const scratchpadInlineContextBudget = 16_000
export const scratchpadInlinePerPadBudget = 8_000

const idPattern = /^[a-zA-Z0-9_-]{1,120}$/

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

/** Deterministically compiles a React Flow flowchart into plain Mermaid flowchart syntax for agents and preview. */
export function compileFlowToMermaid(diagram: Pick<ScratchpadDiagram, "direction" | "nodes" | "edges">): string {
  const direction: ScratchpadDirection = diagram.direction === "LR" ? "LR" : "TD"
  const lines = [`flowchart ${direction}`]
  if (!diagram.nodes.length) return lines[0]

  const idMap = new Map<string, string>()
  diagram.nodes.forEach((node, index) => {
    idMap.set(node.id, `n${index}`)
  })

  for (const node of diagram.nodes) {
    const mermaidId = idMap.get(node.id)!
    lines.push(`  ${nodeDeclaration(mermaidId, node.label, node.shape)}`)
  }

  for (const edge of diagram.edges) {
    const source = idMap.get(edge.source)
    const target = idMap.get(edge.target)
    if (!source || !target) continue
    const label = edge.label ? escapeMermaidEdgeLabel(edge.label) : ""
    lines.push(label ? `  ${source} -->|"${label}"| ${target}` : `  ${source} --> ${target}`)
  }

  return lines.join("\n")
}

export function deriveScratchpadTitle(title: string, markdown: string) {
  const trimmed = title.trim()
  if (trimmed) return trimmed.slice(0, scratchpadTitleLimit)
  const heading = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim()
  if (heading) return heading.slice(0, scratchpadTitleLimit)
  const firstLine = markdown.split(/\r?\n/).map(line => line.trim()).find(Boolean)
  if (firstLine) return firstLine.slice(0, scratchpadTitleLimit)
  return "Untitled scratchpad"
}

export function scratchpadAgentDocument(
  pad: Pick<Scratchpad, "title" | "markdown" | "diagrams" | "images" | "revision" | "updatedAt">,
) {
  const sections: string[] = []
  const body = pad.markdown.trim()
  if (body) sections.push(body)

  for (const diagram of pad.diagrams) {
    const compiled = (diagram.mermaid || compileFlowToMermaid(diagram)).trim()
    if (!compiled || body.includes(compiled)) continue
    const heading = diagram.title.trim() ? `### Diagram: ${diagram.title.trim()}` : "### Diagram"
    sections.push(`${heading}\n\`\`\`mermaid\n${compiled}\n\`\`\``)
  }

  if (pad.images.length) {
    sections.push(`Attached images (${pad.images.length}): ${pad.images.map(image => image.name).join(", ")}`)
  }

  return sections.join("\n\n") || "(Empty scratchpad)"
}

function asObject(value: unknown, message: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(message)
  return value as Record<string, unknown>
}

export function validateScratchpadImages(value: unknown): ScratchpadImage[] {
  if (!Array.isArray(value) || value.length > scratchpadImageLimit) {
    throw new Error(`Scratchpads can have up to ${scratchpadImageLimit} images.`)
  }
  let total = 0
  const images: ScratchpadImage[] = []
  for (const entry of value) {
    const item = asObject(entry, "Invalid scratchpad image.")
    if (typeof item.hash !== "string" || !/^[a-f0-9]{64}$/.test(item.hash) ||
        typeof item.name !== "string" || !item.name.trim() || item.name.length > 255 || /[\x00-\x1f\x7f/\\]/.test(item.name) ||
        !scratchpadImageMimeTypes.includes(item.mimeType as ScratchpadImage["mimeType"]) ||
        !Number.isSafeInteger(item.size) || Number(item.size) < 0) {
      throw new Error("Invalid scratchpad image.")
    }
    total += Number(item.size)
    images.push({
      hash: item.hash,
      name: item.name,
      mimeType: item.mimeType as ScratchpadImage["mimeType"],
      size: Number(item.size),
    })
  }
  if (total > scratchpadImageBytesLimit) {
    throw new Error("Scratchpad images can total up to 8 MiB.")
  }
  return images
}

export function validateScratchpadDiagrams(value: unknown): ScratchpadDiagram[] {
  if (!Array.isArray(value) || value.length > scratchpadDiagramLimit) {
    throw new Error(`Scratchpads can have up to ${scratchpadDiagramLimit} diagrams.`)
  }
  return value.map(entry => {
    const item = asObject(entry, "Invalid scratchpad diagram.")
    if (typeof item.id !== "string" || !idPattern.test(item.id)) throw new Error("Invalid diagram identity.")
    if (typeof item.title !== "string" || item.title.length > scratchpadTitleLimit) throw new Error("Invalid diagram title.")
    const direction: ScratchpadDirection = item.direction === "LR" ? "LR" : item.direction === "TD" ? "TD" : (() => {
      throw new Error("Invalid diagram direction.")
    })()
    if (!Array.isArray(item.nodes) || item.nodes.length > scratchpadNodeLimit) {
      throw new Error(`A diagram can have up to ${scratchpadNodeLimit} nodes.`)
    }
    if (!Array.isArray(item.edges) || item.edges.length > scratchpadEdgeLimit) {
      throw new Error(`A diagram can have up to ${scratchpadEdgeLimit} edges.`)
    }
    const seenNodes = new Set<string>()
    const nodes: ScratchpadDiagramNode[] = item.nodes.map(rawNode => {
      const node = asObject(rawNode, "Invalid diagram node.")
      if (typeof node.id !== "string" || !idPattern.test(node.id) || seenNodes.has(node.id)) {
        throw new Error("Invalid or duplicate diagram node.")
      }
      seenNodes.add(node.id)
      if (typeof node.label !== "string" || node.label.length > 500) throw new Error("Invalid diagram node label.")
      if (!scratchpadNodeShapes.includes(node.shape as ScratchpadNodeShape)) throw new Error("Invalid diagram node shape.")
      if (typeof node.x !== "number" || !Number.isFinite(node.x) || typeof node.y !== "number" || !Number.isFinite(node.y)) {
        throw new Error("Invalid diagram node position.")
      }
      return {
        id: node.id,
        label: node.label,
        shape: node.shape as ScratchpadNodeShape,
        x: Math.round(node.x * 100) / 100,
        y: Math.round(node.y * 100) / 100,
      }
    })
    const seenEdges = new Set<string>()
    const edges: ScratchpadDiagramEdge[] = item.edges.map(rawEdge => {
      const edge = asObject(rawEdge, "Invalid diagram edge.")
      if (typeof edge.id !== "string" || !idPattern.test(edge.id) || seenEdges.has(edge.id)) {
        throw new Error("Invalid or duplicate diagram edge.")
      }
      seenEdges.add(edge.id)
      if (typeof edge.source !== "string" || !seenNodes.has(edge.source) ||
          typeof edge.target !== "string" || !seenNodes.has(edge.target)) {
        throw new Error("Invalid diagram edge endpoints.")
      }
      if (edge.label !== undefined && (typeof edge.label !== "string" || edge.label.length > 200)) {
        throw new Error("Invalid diagram edge label.")
      }
      return {
        id: edge.id,
        source: edge.source,
        target: edge.target,
        ...(edge.label ? { label: edge.label } : {}),
      }
    })
    const compiled = compileFlowToMermaid({ direction, nodes, edges })
    return {
      id: item.id,
      title: item.title.trim() || "Flow diagram",
      direction,
      nodes,
      edges,
      mermaid: compiled,
    }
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
  const diagrams = validateScratchpadDiagrams(input.diagrams ?? [])
  const images = validateScratchpadImages(input.images ?? [])
  return {
    id: input.id,
    projectId: input.projectId,
    title: deriveScratchpadTitle(input.title, input.markdown),
    markdown: input.markdown,
    diagrams,
    images,
    expectedRevision: input.expectedRevision as number | undefined,
  }
}
