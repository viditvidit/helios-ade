import { ArrowExpand01Icon, Cancel01Icon, CodeIcon } from "@hugeicons/core-free-icons"
import { Fragment, memo, type ReactNode, useMemo, useState } from "react"
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import Svg, { Circle, Defs, G, Line, Marker, Path, Polygon, Rect, Text as SvgText } from "react-native-svg"
import { Icon } from "@/ui/icon"
import { useTheme, type Theme } from "@/ui/theme"

type NodeShape = "rect" | "round" | "stadium" | "diamond" | "circle" | "database" | "start" | "end" | "card"
type EdgeStyle = "solid" | "dashed" | "thick"

type GraphNode = {
  id: string
  label: string
  lines: string[]
  shape: NodeShape
  subgraph?: string
  detailLines?: string[]
}

type GraphEdge = {
  from: string
  to: string
  label?: string
  style: EdgeStyle
  arrowStart?: boolean
  arrowEnd: boolean
}

type Subgraph = {
  id: string
  label: string
  nodeIds: string[]
}

type GraphDiagram = {
  kind: "graph"
  title: string
  direction: "TD" | "LR" | "BT" | "RL"
  nodes: GraphNode[]
  edges: GraphEdge[]
  subgraphs: Subgraph[]
}

type SequenceParticipant = { id: string; label: string }
type SequenceEvent =
  | { kind: "message"; from: string; to: string; label: string; dashed: boolean; arrow: boolean }
  | { kind: "note"; targets: string[]; side: "left" | "right" | "over"; text: string }
  | { kind: "frameStart"; label: string; detail: string }
  | { kind: "frameDivider"; label: string }
  | { kind: "frameEnd" }

type SequenceDiagram = {
  kind: "sequence"
  title: string
  participants: SequenceParticipant[]
  events: SequenceEvent[]
}

type ParsedDiagram = GraphDiagram | SequenceDiagram

function unquote(value: string): string {
  const trimmed = value.trim()
  if ((trimmed.startsWith("\"") && trimmed.endsWith("\"")) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

function splitLines(label: string, maxChars = 22): string[] {
  const raw = unquote(label).replace(/<br\s*\/?>/gi, "\n").replace(/\\n/g, "\n")
  const out: string[] = []
  for (const part of raw.split("\n")) {
    const words = part.trim().split(/\s+/).filter(Boolean)
    if (!words.length) continue
    let line = ""
    for (const word of words) {
      if (!line) line = word
      else if (line.length + 1 + word.length <= maxChars) line += ` ${word}`
      else { out.push(line); line = word }
    }
    if (line) out.push(line)
  }
  return out.length ? out.slice(0, 4) : [""]
}

function parseNodeToken(raw: string): { id: string; label?: string; shape: NodeShape } | null {
  const token = raw.trim().replace(/:::[\w-]+$/, "")
  if (!token) return null
  const patterns: [RegExp, NodeShape][] = [
    [/^([\w.-]+)\(\[([\s\S]+)\]\)$/, "stadium"],
    [/^([\w.-]+)\[\(([\s\S]+)\)\]$/, "database"],
    [/^([\w.-]+)\(\(([\s\S]+)\)\)$/, "circle"],
    [/^([\w.-]+)\[\[([\s\S]+)\]\]$/, "rect"],
    [/^([\w.-]+)\{\{([\s\S]+)\}\}$/, "diamond"],
    [/^([\w.-]+)\{([\s\S]+)\}$/, "diamond"],
    [/^([\w.-]+)\[\/([\s\S]+)\/\]$/, "rect"],
    [/^([\w.-]+)\[([\s\S]+)\]$/, "rect"],
    [/^([\w.-]+)\(([\s\S]+)\)$/, "round"],
  ]
  for (const [regex, shape] of patterns) {
    const match = regex.exec(token)
    if (match) return { id: match[1], label: unquote(match[2]), shape }
  }
  if (/^[\w.-]+$/.test(token)) return { id: token, shape: "rect" }
  return null
}

const arrowRegex = /(<-->|<-\.->|<==>|-->|---|-\.->|-\.-|==>|===|--o|--x|o--o|x--x|->)|(--\s+([^-\n]+?)\s+-->)|(-\.\s+([^.\n]+?)\s+\.->)|(==\s+([^=\n]+?)\s+==>)|(--\s+([^-\n]+?)\s+---)/g

function parseFlowchart(lines: string[], header: string): GraphDiagram | null {
  const dirMatch = /^(?:flowchart|graph)\s+(TD|TB|BT|LR|RL)\b/i.exec(header)
  const rawDir = (dirMatch?.[1] ?? "TD").toUpperCase()
  const direction: GraphDiagram["direction"] = rawDir === "TB" ? "TD" : (rawDir as GraphDiagram["direction"])
  const nodeMap = new Map<string, GraphNode>()
  const edges: GraphEdge[] = []
  const subgraphs: Subgraph[] = []
  const stack: Subgraph[] = []

  const ensureNode = (raw: string): string | null => {
    const parsed = parseNodeToken(raw)
    if (!parsed) return null
    const existing = nodeMap.get(parsed.id)
    const activeGroup = stack.at(-1)
    if (existing) {
      if (parsed.label && existing.label === existing.id) {
        existing.label = parsed.label
        existing.lines = splitLines(parsed.label)
        existing.shape = parsed.shape
      }
      if (!existing.subgraph && activeGroup) {
        existing.subgraph = activeGroup.id
        if (!activeGroup.nodeIds.includes(existing.id)) activeGroup.nodeIds.push(existing.id)
      }
      return existing.id
    }
    const label = parsed.label ?? parsed.id
    const node: GraphNode = {
      id: parsed.id,
      label,
      lines: splitLines(label),
      shape: parsed.shape,
      subgraph: activeGroup?.id,
    }
    nodeMap.set(node.id, node)
    if (activeGroup && !activeGroup.nodeIds.includes(node.id)) activeGroup.nodeIds.push(node.id)
    return node.id
  }

  for (const rawLine of lines) {
    const line = rawLine.trim().replace(/;$/, "")
    if (!line || line.startsWith("%%")) continue
    if (/^(?:classDef|class|style|linkStyle|click|direction|accTitle|accDescr)\b/i.test(line)) continue
    const sg = /^subgraph\s+(?:([\w.-]+)\s*\[([^\]]+)\]|([\w.-]+)\s+(.+)|(.+))$/i.exec(line)
    if (sg) {
      const id = sg[1] ?? sg[3] ?? `sg_${subgraphs.length}`
      const label = unquote(sg[2] ?? sg[4] ?? sg[5] ?? id)
      const group: Subgraph = { id, label, nodeIds: [] }
      subgraphs.push(group)
      stack.push(group)
      continue
    }
    if (line === "end") {
      stack.pop()
      continue
    }

    // Split chained edges: A -->|yes| B --> C
    const matches = [...line.matchAll(arrowRegex)]
    if (!matches.length) {
      ensureNode(line)
      continue
    }

    let cursor = 0
    const segments: { text: string; arrow?: { style: EdgeStyle; arrowStart: boolean; arrowEnd: boolean; label?: string } }[] = []
    for (const match of matches) {
      const index = match.index ?? 0
      const token = match[0]
      let nextPos = index + token.length
      let edgeLabel = match[3] ?? match[5] ?? match[7] ?? match[9]
      const rest = line.slice(nextPos)
      if (!edgeLabel) {
        const pipe = /^\s*\|([^|]+)\|/.exec(rest)
        if (pipe) {
          edgeLabel = pipe[1].trim()
          nextPos += pipe[0].length
        }
      }
      segments.push({
        text: line.slice(cursor, index).trim(),
        arrow: {
          style: token.includes(".") ? "dashed" : token.includes("=") ? "thick" : "solid",
          arrowStart: token.startsWith("<"),
          arrowEnd: token.endsWith(">") || token.endsWith("o") || token.endsWith("x"),
          label: edgeLabel ? unquote(edgeLabel) : undefined,
        },
      })
      cursor = nextPos
    }
    segments.push({ text: line.slice(cursor).trim() })

    for (let i = 0; i < segments.length - 1; i++) {
      const leftList = segments[i].text.split("&").map(ensureNode).filter((id): id is string => Boolean(id))
      const rightList = segments[i + 1].text.split("&").map(ensureNode).filter((id): id is string => Boolean(id))
      const arrow = segments[i].arrow!
      for (const from of leftList) {
        for (const to of rightList) {
          edges.push({ from, to, label: arrow.label, style: arrow.style, arrowStart: arrow.arrowStart, arrowEnd: arrow.arrowEnd })
        }
      }
    }
  }

  if (!nodeMap.size) return null
  return { kind: "graph", title: "Flowchart", direction, nodes: [...nodeMap.values()], edges, subgraphs }
}

function parseStateDiagram(lines: string[]): GraphDiagram | null {
  const nodeMap = new Map<string, GraphNode>()
  const edges: GraphEdge[] = []
  let direction: GraphDiagram["direction"] = "TD"
  let startCount = 0
  let endCount = 0

  const ensure = (id: string, isStart = false): string => {
    if (id === "[*]") {
      const key = isStart ? `__start_${startCount++}` : `__end_${endCount++}`
      nodeMap.set(key, { id: key, label: "", lines: [], shape: isStart ? "start" : "end" })
      return key
    }
    if (!nodeMap.has(id)) {
      nodeMap.set(id, { id, label: id, lines: splitLines(id), shape: "round" })
    }
    return id
  }

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line || line.startsWith("%%")) continue
    const dir = /^direction\s+(LR|RL|TB|TD|BT)\b/i.exec(line)
    if (dir) {
      direction = dir[1].toUpperCase() === "TB" ? "TD" : (dir[1].toUpperCase() as GraphDiagram["direction"])
      continue
    }
    const alias = /^state\s+"([^"]+)"\s+as\s+([\w.-]+)$/i.exec(line)
    if (alias) {
      nodeMap.set(alias[2], { id: alias[2], label: alias[1], lines: splitLines(alias[1]), shape: "round" })
      continue
    }
    const trans = /^(\[\*\]|[\w.-]+)\s*-->\s*(\[\*\]|[\w.-]+)(?:\s*:\s*(.+))?$/.exec(line)
    if (trans) {
      const from = ensure(trans[1], true)
      const to = ensure(trans[2], false)
      edges.push({ from, to, label: trans[3]?.trim(), style: "solid", arrowEnd: true })
      continue
    }
    const desc = /^([\w.-]+)\s*:\s*(.+)$/.exec(line)
    if (desc) {
      const existing = nodeMap.get(desc[1]) ?? { id: desc[1], label: desc[1], lines: splitLines(desc[1]), shape: "round" as const }
      existing.detailLines = [...(existing.detailLines ?? []), desc[2].trim()].slice(0, 3)
      existing.shape = "card"
      nodeMap.set(desc[1], existing)
    }
  }

  if (!nodeMap.size) return null
  return { kind: "graph", title: "State diagram", direction, nodes: [...nodeMap.values()], edges, subgraphs: [] }
}

function parseClassOrEr(lines: string[], isEr: boolean): GraphDiagram | null {
  const nodeMap = new Map<string, GraphNode>()
  const edges: GraphEdge[] = []
  let activeBlock: GraphNode | null = null

  const ensure = (id: string) => {
    const clean = unquote(id)
    let node = nodeMap.get(clean)
    if (!node) {
      node = { id: clean, label: clean, lines: splitLines(clean, 20), shape: "card", detailLines: [] }
      nodeMap.set(clean, node)
    }
    return node
  }

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line || line.startsWith("%%")) continue
    if (activeBlock) {
      if (line === "}") { activeBlock = null; continue }
      if ((activeBlock.detailLines?.length ?? 0) < 5) {
        activeBlock.detailLines = [...(activeBlock.detailLines ?? []), line.slice(0, 28)]
      }
      continue
    }
    const blockStart = isEr
      ? /^([\w"-]+)\s*\{$/.exec(line)
      : /^class\s+([\w.-]+)(?:\s*\{)?$/.exec(line)
    if (blockStart) {
      const node = ensure(blockStart[1])
      if (line.endsWith("{")) activeBlock = node
      continue
    }
    if (isEr) {
      const rel = /^([\w"-]+)\s+([|}o]{2}--[|{o]{2}|[|}o]{2}\.\.[|{o]{2})\s+([\w"-]+)(?:\s*:\s*(.+))?$/.exec(line)
      if (rel) {
        const from = ensure(rel[1]).id
        const to = ensure(rel[3]).id
        edges.push({ from, to, label: rel[4] ? unquote(rel[4]) : undefined, style: rel[2].includes(".") ? "dashed" : "solid", arrowEnd: true })
      }
    } else {
      const rel = /^([\w.-]+)\s*(?:<\|--|--\|>|\*--|--\*|o--|--o|<--|-->|\.\.>|\.\.\|>|<\|\.\.|--|\.\.)\s*([\w.-]+)(?:\s*:\s*(.+))?$/.exec(line)
      if (rel) {
        const from = ensure(rel[1]).id
        const to = ensure(rel[2]).id
        edges.push({ from, to, label: rel[3]?.trim(), style: line.includes("..") ? "dashed" : "solid", arrowEnd: true })
      }
    }
  }

  if (!nodeMap.size) return null
  return { kind: "graph", title: isEr ? "ER diagram" : "Class diagram", direction: "TD", nodes: [...nodeMap.values()], edges, subgraphs: [] }
}

function parseSequenceDiagram(lines: string[]): SequenceDiagram | null {
  const participants: SequenceParticipant[] = []
  const byId = new Map<string, SequenceParticipant>()
  const events: SequenceEvent[] = []

  const ensureParticipant = (id: string, label?: string) => {
    const clean = id.trim()
    const existing = byId.get(clean)
    if (existing) {
      if (label) existing.label = label
      return existing
    }
    const created = { id: clean, label: label ?? clean }
    byId.set(clean, created)
    participants.push(created)
    return created
  }

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line || line.startsWith("%%") || /^(?:autonumber|activate|deactivate|create|destroy)\b/i.test(line)) continue
    const decl = /^(?:participant|actor)\s+([\w.-]+)(?:\s+as\s+(.+))?$/i.exec(line)
    if (decl) {
      ensureParticipant(decl[1], decl[2] ? unquote(decl[2]) : undefined)
      continue
    }
    const frameStart = /^(alt|opt|loop|par|critical|break|rect)\s*(.*)$/i.exec(line)
    if (frameStart) {
      events.push({ kind: "frameStart", label: frameStart[1].toUpperCase(), detail: frameStart[2].trim() })
      continue
    }
    const frameDiv = /^(else|and)\s*(.*)$/i.exec(line)
    if (frameDiv) {
      events.push({ kind: "frameDivider", label: [frameDiv[1], frameDiv[2]].filter(Boolean).join(" ") })
      continue
    }
    if (line === "end") {
      events.push({ kind: "frameEnd" })
      continue
    }
    const note = /^Note\s+(left of|right of|over)\s+([^:]+):\s*(.+)$/i.exec(line)
    if (note) {
      const targets = note[2].split(",").map(item => ensureParticipant(item).id)
      const side = note[1].toLowerCase().startsWith("left") ? "left" : note[1].toLowerCase().startsWith("right") ? "right" : "over"
      events.push({ kind: "note", targets, side, text: note[3].trim() })
      continue
    }
    const msg = /^([\w.-]+)\s*(-->>|->>|-->|->|--x|-x|--\)|-\))\s*[+-]?([\w.-]+)\s*:\s*(.*)$/.exec(line)
    if (msg) {
      const from = ensureParticipant(msg[1]).id
      const to = ensureParticipant(msg[3]).id
      events.push({
        kind: "message",
        from,
        to,
        label: msg[4].trim(),
        dashed: msg[2].startsWith("--"),
        arrow: msg[2].includes(">") || msg[2].includes(")"),
      })
    }
  }

  if (!participants.length || !events.length) return null
  return { kind: "sequence", title: "Sequence diagram", participants, events }
}

function parseMermaid(source: string): ParsedDiagram | null {
  const lines = source.replace(/\r\n?/g, "\n").split("\n").map(line => line.trimEnd())
  let start = 0
  while (start < lines.length && (!lines[start].trim() || lines[start].trim().startsWith("%%"))) start++
  if (start >= lines.length) return null
  const header = lines[start].trim()
  const rest = lines.slice(start + 1)

  if (/^(?:flowchart|graph)\b/i.test(header)) return parseFlowchart(rest, header)
  if (/^sequenceDiagram\b/i.test(header)) return parseSequenceDiagram(rest)
  if (/^stateDiagram(?:-v2)?\b/i.test(header)) return parseStateDiagram(rest)
  if (/^classDiagram\b/i.test(header)) return parseClassOrEr(rest, false)
  if (/^erDiagram\b/i.test(header)) return parseClassOrEr(rest, true)
  return null
}

type PositionedNode = GraphNode & { x: number; y: number; w: number; h: number; rank: number }

function layoutGraph(diagram: GraphDiagram) {
  const horizontal = diagram.direction === "LR" || diagram.direction === "RL"
  const reversed = diagram.direction === "BT" || diagram.direction === "RL"
  const outgoing = new Map<string, string[]>()
  const incoming = new Map<string, string[]>()
  for (const node of diagram.nodes) {
    outgoing.set(node.id, [])
    incoming.set(node.id, [])
  }
  for (const edge of diagram.edges) {
    if (edge.from === edge.to) continue
    outgoing.get(edge.from)?.push(edge.to)
    incoming.get(edge.to)?.push(edge.from)
  }

  // Cycle-safe longest-path rank assignment.
  const rank = new Map<string, number>()
  const visiting = new Set<string>()
  const visit = (id: string, depth = 0): number => {
    if (rank.has(id)) return rank.get(id)!
    if (visiting.has(id) || depth > 40) return 0
    visiting.add(id)
    let best = 0
    for (const parent of incoming.get(id) ?? []) {
      if (!visiting.has(parent)) best = Math.max(best, visit(parent, depth + 1) + 1)
    }
    visiting.delete(id)
    rank.set(id, best)
    return best
  }
  for (const node of diagram.nodes) visit(node.id)

  const maxRank = Math.max(0, ...rank.values())
  const layers = new Map<number, GraphNode[]>()
  for (const node of diagram.nodes) {
    const r = reversed ? maxRank - (rank.get(node.id) ?? 0) : (rank.get(node.id) ?? 0)
    const list = layers.get(r)
    if (list) list.push(node)
    else layers.set(r, [node])
  }

  // Measure each node cleanly.
  const sizes = new Map<string, { w: number; h: number }>()
  for (const node of diagram.nodes) {
    if (node.shape === "start" || node.shape === "end") {
      sizes.set(node.id, { w: 22, h: 22 })
      continue
    }
    const detail = node.detailLines ?? []
    const longest = Math.max(4, ...node.lines.map(l => l.length), ...detail.map(l => l.length * 0.85))
    const w = Math.min(200, Math.max(node.shape === "circle" ? 56 : 92, Math.round(longest * 7.6 + 28)))
    const textH = node.lines.length * 16
    const detailH = detail.length ? detail.length * 14 + 14 : 0
    const baseH = Math.max(38, textH + detailH + 18)
    const h = node.shape === "diamond" ? Math.max(54, baseH + 12) : node.shape === "circle" ? Math.max(w, baseH) : baseH
    sizes.set(node.id, { w: node.shape === "circle" ? h : w, h })
  }

  const pad = 22
  const layerGap = horizontal ? 56 : 48
  const siblingGap = 20
  const positioned = new Map<string, PositionedNode>()

  const layerKeys = [...layers.keys()].sort((a, b) => a - b)
  const layerExtents = layerKeys.map(k => {
    const group = layers.get(k)!
    const primary = Math.max(...group.map(n => horizontal ? sizes.get(n.id)!.w : sizes.get(n.id)!.h))
    const cross = group.reduce((sum, n) => sum + (horizontal ? sizes.get(n.id)!.h : sizes.get(n.id)!.w), 0) + Math.max(0, group.length - 1) * siblingGap
    return { key: k, primary, cross }
  })
  const maxCross = Math.max(120, ...layerExtents.map(e => e.cross))

  let primaryCursor = pad
  for (const { key, primary, cross } of layerExtents) {
    const group = layers.get(key)!
    let crossCursor = pad + (maxCross - cross) / 2
    for (const node of group) {
      const { w, h } = sizes.get(node.id)!
      const x = horizontal ? primaryCursor + (primary - w) / 2 : crossCursor
      const y = horizontal ? crossCursor : primaryCursor + (primary - h) / 2
      positioned.set(node.id, { ...node, x, y, w, h, rank: key })
      crossCursor += (horizontal ? h : w) + siblingGap
    }
    primaryCursor += primary + layerGap
  }

  const width = Math.ceil((horizontal ? primaryCursor - layerGap : maxCross + pad) + pad)
  const height = Math.ceil((horizontal ? maxCross + pad : primaryCursor - layerGap) + pad)
  return { positioned, width, height, horizontal }
}

function GraphSvg({ diagram, theme }: { diagram: GraphDiagram; theme: Theme }) {
  const { positioned, width, height, horizontal } = useMemo(() => layoutGraph(diagram), [diagram])
  const nodes = [...positioned.values()]

  const subgraphBoxes = diagram.subgraphs.flatMap(group => {
    const members = group.nodeIds.map(id => positioned.get(id)).filter((n): n is PositionedNode => Boolean(n))
    if (!members.length) return []
    const minX = Math.min(...members.map(m => m.x)) - 12
    const minY = Math.min(...members.map(m => m.y)) - 26
    const maxX = Math.max(...members.map(m => m.x + m.w)) + 12
    const maxY = Math.max(...members.map(m => m.y + m.h)) + 12
    return [{ id: group.id, label: group.label, x: minX, y: minY, w: maxX - minX, h: maxY - minY }]
  })

  return (
    <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <Defs>
        <Marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
          <Path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill={theme.muted} />
        </Marker>
      </Defs>

      {subgraphBoxes.map(box => (
        <G key={box.id}>
          <Rect x={box.x} y={box.y} width={box.w} height={box.h} rx={10} fill={theme.secondary} fillOpacity={0.45} stroke={theme.border} strokeWidth={1} strokeDasharray="4,3" />
          <SvgText x={box.x + 10} y={box.y + 15} fill={theme.muted} fontSize={11} fontWeight="600">
            {box.label}
          </SvgText>
        </G>
      ))}

      {diagram.edges.map((edge, idx) => {
        const a = positioned.get(edge.from)
        const b = positioned.get(edge.to)
        if (!a || !b) return null
        const backward = b.rank <= a.rank
        let d: string
        let lx: number
        let ly: number
        if (edge.from === edge.to) {
          const sx = a.x + a.w
          const sy = a.y + a.h * 0.35
          const ex = a.x + a.w
          const ey = a.y + a.h * 0.65
          d = `M ${sx} ${sy} C ${sx + 34} ${sy - 12}, ${ex + 34} ${ey + 12}, ${ex} ${ey}`
          lx = sx + 28
          ly = (sy + ey) / 2
        } else if (horizontal) {
          const sx = backward ? a.x : a.x + a.w
          const sy = a.y + a.h / 2
          const ex = backward ? b.x + b.w : b.x
          const ey = b.y + b.h / 2
          const dx = Math.max(24, Math.abs(ex - sx) * 0.45)
          const curve = backward ? -28 : 0
          d = `M ${sx} ${sy} C ${sx + (backward ? -dx : dx)} ${sy + curve}, ${ex + (backward ? dx : -dx)} ${ey + curve}, ${ex} ${ey}`
          lx = (sx + ex) / 2
          ly = (sy + ey) / 2 + curve * 0.5
        } else {
          const sx = a.x + a.w / 2
          const sy = backward ? a.y : a.y + a.h
          const ex = b.x + b.w / 2
          const ey = backward ? b.y + b.h : b.y
          const dy = Math.max(22, Math.abs(ey - sy) * 0.45)
          const curve = backward ? 30 : 0
          d = `M ${sx} ${sy} C ${sx + curve} ${sy + (backward ? -dy : dy)}, ${ex + curve} ${ey + (backward ? dy : -dy)}, ${ex} ${ey}`
          lx = (sx + ex) / 2 + curve * 0.5
          ly = (sy + ey) / 2
        }

        const dash = edge.style === "dashed" ? "5,4" : undefined
        const strokeWidth = edge.style === "thick" ? 2.2 : 1.35
        const pillW = edge.label ? Math.min(140, edge.label.length * 6.5 + 14) : 0
        return (
          <G key={`${edge.from}-${edge.to}-${idx}`}>
            <Path
              d={d}
              fill="none"
              stroke={theme.muted}
              strokeWidth={strokeWidth}
              strokeDasharray={dash}
              markerEnd={edge.arrowEnd ? "url(#arrow)" : undefined}
              markerStart={edge.arrowStart ? "url(#arrow)" : undefined}
            />
            {Boolean(edge.label) && (
              <G>
                <Rect x={lx - pillW / 2} y={ly - 9} width={pillW} height={18} rx={9} fill={theme.card} stroke={theme.border} strokeWidth={0.8} />
                <SvgText x={lx} y={ly + 4} fill={theme.muted} fontSize={10.5} textAnchor="middle">
                  {edge.label!.length > 20 ? `${edge.label!.slice(0, 19)}…` : edge.label}
                </SvgText>
              </G>
            )}
          </G>
        )
      })}

      {nodes.map(node => {
        const cx = node.x + node.w / 2
        const cy = node.y + node.h / 2
        if (node.shape === "start") {
          return <Circle key={node.id} cx={cx} cy={cy} r={8} fill={theme.foreground} />
        }
        if (node.shape === "end") {
          return (
            <G key={node.id}>
              <Circle cx={cx} cy={cy} r={10} fill="none" stroke={theme.foreground} strokeWidth={1.6} />
              <Circle cx={cx} cy={cy} r={6} fill={theme.foreground} />
            </G>
          )
        }
        const shapeEl = (() => {
          switch (node.shape) {
            case "diamond": {
              const pts = `${cx},${node.y} ${node.x + node.w},${cy} ${cx},${node.y + node.h} ${node.x},${cy}`
              return <Polygon points={pts} fill={theme.secondary} stroke={theme.border} strokeWidth={1.2} />
            }
            case "circle":
              return <Circle cx={cx} cy={cy} r={node.w / 2} fill={theme.secondary} stroke={theme.border} strokeWidth={1.2} />
            case "stadium":
              return <Rect x={node.x} y={node.y} width={node.w} height={node.h} rx={node.h / 2} fill={theme.secondary} stroke={theme.border} strokeWidth={1.2} />
            case "round":
              return <Rect x={node.x} y={node.y} width={node.w} height={node.h} rx={12} fill={theme.secondary} stroke={theme.border} strokeWidth={1.2} />
            case "database":
              return (
                <G>
                  <Rect x={node.x} y={node.y + 4} width={node.w} height={node.h - 8} rx={8} fill={theme.secondary} stroke={theme.border} strokeWidth={1.2} />
                  <Path d={`M ${node.x} ${node.y + 10} Q ${cx} ${node.y + 16} ${node.x + node.w} ${node.y + 10}`} fill="none" stroke={theme.border} strokeWidth={1} />
                </G>
              )
            default:
              return <Rect x={node.x} y={node.y} width={node.w} height={node.h} rx={8} fill={theme.secondary} stroke={theme.border} strokeWidth={1.2} />
          }
        })()

        const detail = node.detailLines ?? []
        const titleTop = detail.length ? node.y + 18 : cy - ((node.lines.length - 1) * 16) / 2 + 4

        return (
          <G key={node.id}>
            {shapeEl}
            {node.lines.map((line, i) => (
              <SvgText
                key={i}
                x={cx}
                y={titleTop + i * 16}
                fill={theme.foreground}
                fontSize={12.5}
                fontWeight="500"
                textAnchor="middle"
              >
                {line}
              </SvgText>
            ))}
            {detail.length > 0 && (
              <>
                <Line
                  x1={node.x + 8}
                  y1={titleTop + node.lines.length * 16 - 8}
                  x2={node.x + node.w - 8}
                  y2={titleTop + node.lines.length * 16 - 8}
                  stroke={theme.border}
                  strokeWidth={0.8}
                />
                {detail.map((line, i) => (
                  <SvgText
                    key={`d${i}`}
                    x={node.x + 10}
                    y={titleTop + node.lines.length * 16 + 7 + i * 14}
                    fill={theme.muted}
                    fontSize={10.5}
                  >
                    {line}
                  </SvgText>
                ))}
              </>
            )}
          </G>
        )
      })}
    </Svg>
  )
}

function SequenceSvg({ diagram, theme }: { diagram: SequenceDiagram; theme: Theme }) {
  const colW = 136
  const padX = 20
  const headerH = 36
  const topY = 16
  const stepH = 42
  const width = Math.max(260, padX * 2 + diagram.participants.length * colW)
  const centerOf = new Map(diagram.participants.map((p, i) => [p.id, padX + i * colW + colW / 2]))

  const rows: { y: number; event: SequenceEvent }[] = []
  let y = topY + headerH + 22
  for (const event of diagram.events) {
    if (event.kind === "frameStart") {
      rows.push({ y, event })
      y += 24
    } else if (event.kind === "frameDivider") {
      rows.push({ y, event })
      y += 22
    } else if (event.kind === "frameEnd") {
      rows.push({ y, event })
      y += 14
    } else if (event.kind === "note") {
      rows.push({ y, event })
      y += 38
    } else {
      rows.push({ y, event })
      y += event.from === event.to ? 48 : stepH
    }
  }
  const bottomY = y + 10
  const height = bottomY + headerH + 16

  return (
    <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <Defs>
        <Marker id="seq-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
          <Path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill={theme.foreground} />
        </Marker>
      </Defs>

      {diagram.participants.map(p => {
        const cx = centerOf.get(p.id)!
        const boxW = Math.min(colW - 14, Math.max(76, p.label.length * 7.5 + 22))
        return (
          <Fragment key={p.id}>
            <Line x1={cx} y1={topY + headerH} x2={cx} y2={bottomY} stroke={theme.border} strokeWidth={1.2} strokeDasharray="4,4" />
            <Rect x={cx - boxW / 2} y={topY} width={boxW} height={headerH} rx={8} fill={theme.secondary} stroke={theme.border} strokeWidth={1.2} />
            <SvgText x={cx} y={topY + 22} fill={theme.foreground} fontSize={12} fontWeight="600" textAnchor="middle">
              {p.label.length > 16 ? `${p.label.slice(0, 15)}…` : p.label}
            </SvgText>
            <Rect x={cx - boxW / 2} y={bottomY} width={boxW} height={headerH} rx={8} fill={theme.secondary} stroke={theme.border} strokeWidth={1.2} />
            <SvgText x={cx} y={bottomY + 22} fill={theme.foreground} fontSize={12} fontWeight="600" textAnchor="middle">
              {p.label.length > 16 ? `${p.label.slice(0, 15)}…` : p.label}
            </SvgText>
          </Fragment>
        )
      })}

      {rows.map(({ y: rowY, event }, idx) => {
        if (event.kind === "frameStart") {
          return (
            <G key={idx}>
              <Line x1={padX} y1={rowY} x2={width - padX} y2={rowY} stroke={theme.border} strokeWidth={1} />
              <Rect x={padX} y={rowY} width={54} height={18} rx={4} fill={theme.secondary} stroke={theme.border} strokeWidth={0.8} />
              <SvgText x={padX + 27} y={rowY + 13} fill={theme.foreground} fontSize={10} fontWeight="600" textAnchor="middle">
                {event.label}
              </SvgText>
              {Boolean(event.detail) && (
                <SvgText x={padX + 62} y={rowY + 13} fill={theme.muted} fontSize={11}>
                  {event.detail}
                </SvgText>
              )}
            </G>
          )
        }
        if (event.kind === "frameDivider") {
          return (
            <G key={idx}>
              <Line x1={padX} y1={rowY} x2={width - padX} y2={rowY} stroke={theme.border} strokeWidth={1} strokeDasharray="4,3" />
              <SvgText x={padX + 8} y={rowY + 14} fill={theme.muted} fontSize={10.5}>
                {event.label}
              </SvgText>
            </G>
          )
        }
        if (event.kind === "frameEnd") {
          return <Line key={idx} x1={padX} y1={rowY} x2={width - padX} y2={rowY} stroke={theme.border} strokeWidth={1} />
        }
        if (event.kind === "note") {
          const xs = event.targets.map(id => centerOf.get(id) ?? padX)
          const cx = (Math.min(...xs) + Math.max(...xs)) / 2
          const w = Math.min(width - padX * 2, Math.max(110, event.text.length * 6.8 + 20))
          return (
            <G key={idx}>
              <Rect x={cx - w / 2} y={rowY} width={w} height={26} rx={6} fill={theme.card} stroke={theme.border} strokeWidth={1} />
              <SvgText x={cx} y={rowY + 17} fill={theme.muted} fontSize={11} textAnchor="middle">
                {event.text.length > 34 ? `${event.text.slice(0, 33)}…` : event.text}
              </SvgText>
            </G>
          )
        }
        const x1 = centerOf.get(event.from) ?? padX
        const x2 = centerOf.get(event.to) ?? padX
        const dash = event.dashed ? "5,4" : undefined
        if (event.from === event.to) {
          const d = `M ${x1} ${rowY + 8} L ${x1 + 36} ${rowY + 8} L ${x1 + 36} ${rowY + 28} L ${x1 + 4} ${rowY + 28}`
          return (
            <G key={idx}>
              <Path d={d} fill="none" stroke={theme.foreground} strokeWidth={1.3} strokeDasharray={dash} markerEnd={event.arrow ? "url(#seq-arrow)" : undefined} />
              <SvgText x={x1 + 8} y={rowY + 2} fill={theme.foreground} fontSize={11}>
                {event.label}
              </SvgText>
            </G>
          )
        }
        const leftToRight = x2 > x1
        const endX = leftToRight ? x2 - 4 : x2 + 4
        const midX = (x1 + x2) / 2
        return (
          <G key={idx}>
            <Line
              x1={x1}
              y1={rowY + 16}
              x2={endX}
              y2={rowY + 16}
              stroke={theme.foreground}
              strokeWidth={1.35}
              strokeDasharray={dash}
              markerEnd={event.arrow ? "url(#seq-arrow)" : undefined}
            />
            {Boolean(event.label) && (
              <SvgText x={midX} y={rowY + 10} fill={theme.foreground} fontSize={11.5} textAnchor="middle">
                {event.label.length > 32 ? `${event.label.slice(0, 31)}…` : event.label}
              </SvgText>
            )}
          </G>
        )
      })}
    </Svg>
  )
}

export const MermaidDiagram = memo(function MermaidDiagram({
  source,
  streaming = false,
  fallback,
}: {
  source: string
  streaming?: boolean
  fallback: ReactNode
}) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const [showSource, setShowSource] = useState(false)
  const [expanded, setExpanded] = useState(false)

  const parsed = useMemo(() => parseMermaid(source), [source])
  if (!parsed) return <>{fallback}</>

  const renderSvg = () => parsed.kind === "sequence"
    ? <SequenceSvg diagram={parsed} theme={theme} />
    : <GraphSvg diagram={parsed} theme={theme} />

  return (
    <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <Text style={[styles.title, { color: theme.muted }]}>
          {parsed.title}{streaming ? " · rendering…" : ""}
        </Text>
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={showSource ? "Show diagram" : "Show Mermaid source"}
            hitSlop={8}
            onPress={() => setShowSource(value => !value)}
            style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}
          >
            <Icon icon={CodeIcon} size={15} color={showSource ? "foreground" : "muted"} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Expand diagram"
            hitSlop={8}
            onPress={() => setExpanded(true)}
            style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}
          >
            <Icon icon={ArrowExpand01Icon} size={15} color="muted" />
          </Pressable>
        </View>
      </View>

      {showSource ? (
        <View style={styles.sourceWrap}>{fallback}</View>
      ) : (
        <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false} contentContainerStyle={styles.canvas}>
          {renderSvg()}
        </ScrollView>
      )}

      <Modal visible={expanded} transparent animationType="fade" onRequestClose={() => setExpanded(false)}>
        <View style={[styles.modalRoot, { backgroundColor: theme.background, paddingTop: Math.max(insets.top, 16) }]}>
          <View style={[styles.modalHeader, { borderBottomColor: theme.border }]}>
            <Text style={[styles.modalTitle, { color: theme.foreground }]}>{parsed.title}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close diagram"
              hitSlop={10}
              onPress={() => setExpanded(false)}
              style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}
            >
              <Icon icon={Cancel01Icon} size={20} color="muted" />
            </Pressable>
          </View>
          <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalScrollContent}>
            <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.modalCanvas}>
              {renderSvg()}
            </ScrollView>
          </ScrollView>
        </View>
      </Modal>
    </View>
  )
})

const styles = StyleSheet.create({
  card: {
    borderRadius: 12,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { fontSize: 12.5, lineHeight: 16, fontWeight: "500" },
  actions: { flexDirection: "row", alignItems: "center", gap: 6 },
  actionBtn: { width: 28, height: 28, alignItems: "center", justifyContent: "center", borderRadius: 6 },
  canvas: { padding: 8, minWidth: "100%", justifyContent: "center" },
  sourceWrap: { padding: 8 },
  modalRoot: { flex: 1 },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modalTitle: { fontSize: 16, lineHeight: 21, fontWeight: "600" },
  modalScroll: { flex: 1 },
  modalScrollContent: { flexGrow: 1, justifyContent: "center" },
  modalCanvas: { padding: 20, minWidth: "100%", justifyContent: "center" },
  pressed: { opacity: 0.65 },
})
