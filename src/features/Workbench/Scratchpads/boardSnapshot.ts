import { downsampleImage } from "@/features/Conversations"
import type { ScratchpadBoard, ScratchpadBoardEdge, ScratchpadBoardNode, ScratchpadHandleSide } from "@/shared/scratchpads"
import { round, stickyTokens, strokeExtent, strokePath } from "./boardStrokes"

/** Inline raster images so an SVG loaded in an image element can display them, downscaled to snapshot bounds. */
export async function boardImageDataUrl(blob: Blob, mimeType = blob.type, maxSide = 1200): Promise<string> {
  const typed = new Blob([blob], { type: mimeType })
  const resized = await downsampleImage(typed, maxSide)
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(resized)
  })
}

/**
 * Draws a board snapshot straight from board data as SVG, then rasterizes it.
 * Cloning the live React Flow DOM (as html-to-image does) reads computed styles for every element and blocked
 * the main thread for over half a second per capture, which froze any pan in progress.
 */

type Rect = { x: number; y: number; width: number; height: number }
type Placed = { node: ScratchpadBoardNode; rect: Rect }

export type SnapshotTheme = Record<"background" | "foreground" | "muted" | "border" | "card" | "ring", string> & {
  sticky: (color: number) => { fill: string; stroke: string }
}

const maxSide = 1200
const padding = 32
const fallbackSize = { width: 140, height: 56 }

/** Resolves theme colors once per capture with a single probe element. */
export function readSnapshotTheme(): SnapshotTheme {
  const probe = document.createElement("span")
  probe.style.display = "none"
  document.body.append(probe)
  const resolve = (value: string) => {
    probe.style.color = ""
    probe.style.color = value
    return getComputedStyle(probe).color
  }
  const theme = {
    background: resolve("var(--background)"),
    foreground: resolve("var(--foreground)"),
    muted: resolve("var(--muted-foreground)"),
    border: resolve("var(--border)"),
    card: resolve("var(--card)"),
    ring: resolve("var(--ring)"),
  }
  const stickies = new Map(Object.entries(stickyTokens).map(([color, token]) => [Number(color), {
    fill: resolve(`color-mix(in srgb, var(${token}) 18%, var(--card))`),
    stroke: resolve(`color-mix(in srgb, var(${token}) 45%, var(--card))`),
  }]))
  probe.remove()
  return { ...theme, sticky: color => stickies.get(color) ?? { fill: theme.card, stroke: theme.border } }
}

function place(board: ScratchpadBoard) {
  const placed = new Map<string, Placed>()
  for (const node of board.nodes) {
    const parent = node.parentId ? placed.get(node.parentId) : undefined
    placed.set(node.id, {
      node,
      rect: {
        x: node.x + (parent?.rect.x ?? 0),
        y: node.y + (parent?.rect.y ?? 0),
        width: node.width ?? fallbackSize.width,
        // Notes size to their text; estimate from line count if a height was never measured.
        height: node.height ?? (node.kind === "note" ? Math.max(48, node.markdown.split(/\r?\n/).length * 19 + 16) : fallbackSize.height),
      },
    })
  }
  return placed
}

export function boardBounds(board: ScratchpadBoard, frameId: string | null): Rect | undefined {
  const placed = place(board)
  if (frameId) return placed.get(frameId)?.rect
  const rects = [...placed.values()].map(entry => entry.rect)
  if (!rects.length) return undefined
  const x = Math.min(...rects.map(rect => rect.x))
  const y = Math.min(...rects.map(rect => rect.y))
  return {
    x, y,
    width: Math.max(...rects.map(rect => rect.x + rect.width)) - x,
    height: Math.max(...rects.map(rect => rect.y + rect.height)) - y,
  }
}

function escape(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")
}

/** Enough Markdown for a snapshot: headings, bullets, bold, italics and code. */
function markdownHtml(markdown: string) {
  return markdown.split(/\r?\n/).map(line => {
    let html = escape(line)
      .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
      .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1<i>$2</i>")
      .replace(/`([^`]+)`/g, "<code>$1</code>")
    const heading = /^(#{1,6})\s+/.exec(line)
    if (heading) return `<div style="font-weight:600;font-size:${heading[1].length === 1 ? 16 : 14}px;margin:2px 0">${html.replace(/^#{1,6}\s+/, "")}</div>`
    if (/^\s*[-*+]\s+/.test(line)) html = `&#8226; ${html.replace(/^\s*[-*+]\s+/, "")}`
    return `<div style="padding-left:${/^\s*[-*+]\s+/.test(line) ? 8 : 0}px">${html || "&#8203;"}</div>`
  }).join("")
}

function textBox(rect: Rect, html: string, style: string) {
  return `<foreignObject x="${round(rect.x)}" y="${round(rect.y)}" width="${round(rect.width)}" height="${round(rect.height)}">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" style="box-sizing:border-box;width:100%;height:100%;overflow:hidden;overflow-wrap:anywhere;font:13px/1.45 -apple-system,system-ui,sans-serif;${style}">${html}</div></foreignObject>`
}

function anchor(rect: Rect, side: ScratchpadHandleSide) {
  if (side === "top") return { x: rect.x + rect.width / 2, y: rect.y }
  if (side === "bottom") return { x: rect.x + rect.width / 2, y: rect.y + rect.height }
  if (side === "left") return { x: rect.x, y: rect.y + rect.height / 2 }
  return { x: rect.x + rect.width, y: rect.y + rect.height / 2 }
}

/** Picks the facing sides when an arrow has no recorded handles. */
function sides(from: Rect, to: Rect): [ScratchpadHandleSide, ScratchpadHandleSide] {
  const dx = to.x + to.width / 2 - (from.x + from.width / 2)
  const dy = to.y + to.height / 2 - (from.y + from.height / 2)
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? ["right", "left"] : ["left", "right"]
  return dy > 0 ? ["bottom", "top"] : ["top", "bottom"]
}

function edgeSvg(edge: ScratchpadBoardEdge, placed: Map<string, Placed>, theme: SnapshotTheme) {
  const source = placed.get(edge.source)?.rect
  const target = placed.get(edge.target)?.rect
  if (!source || !target) return ""
  const [fallbackFrom, fallbackTo] = sides(source, target)
  const a = anchor(source, edge.sourceHandle ?? fallbackFrom)
  const b = anchor(target, edge.targetHandle ?? fallbackTo)
  const line = `<line x1="${round(a.x)}" y1="${round(a.y)}" x2="${round(b.x)}" y2="${round(b.y)}" stroke="${theme.muted}" stroke-width="1.5"${edge.dashed ? ' stroke-dasharray="6 4"' : ""} marker-end="url(#arrow)"/>`
  if (!edge.label) return line
  const width = Math.min(220, edge.label.length * 7 + 12)
  const mid = { x: (a.x + b.x) / 2 - width / 2, y: (a.y + b.y) / 2 - 10 }
  return line + `<rect x="${round(mid.x)}" y="${round(mid.y)}" width="${width}" height="20" rx="4" fill="${theme.card}"/>` +
    textBox({ ...mid, width, height: 20 }, escape(edge.label), `color:${theme.foreground};font-size:11px;text-align:center;line-height:20px;white-space:nowrap;text-overflow:ellipsis`)
}

function nodeSvg({ node, rect }: Placed, theme: SnapshotTheme, images: Map<string, string>) {
  const box = `x="${round(rect.x)}" y="${round(rect.y)}" width="${round(rect.width)}" height="${round(rect.height)}"`
  switch (node.kind) {
    case "frame":
      return `<rect ${box} rx="12" fill="none" stroke="${theme.border}" stroke-dasharray="6 4"/>` +
        textBox({ x: rect.x, y: rect.y - 22, width: rect.width, height: 20 }, escape(node.title || "Untitled frame"), `color:${theme.muted};font-size:12px;font-weight:500;white-space:nowrap`)
    case "shape": {
      const radius = node.shape === "stadium" || node.shape === "circle" ? rect.height / 2 : node.shape === "rounded" ? 16 : 6
      const outline = node.shape === "circle"
        ? `<ellipse cx="${round(rect.x + rect.width / 2)}" cy="${round(rect.y + rect.height / 2)}" rx="${round(rect.width / 2)}" ry="${round(rect.height / 2)}"`
        : node.shape === "diamond"
          ? `<polygon points="${[[rect.x + rect.width / 2, rect.y], [rect.x + rect.width, rect.y + rect.height / 2], [rect.x + rect.width / 2, rect.y + rect.height], [rect.x, rect.y + rect.height / 2]].map(point => point.map(round).join(",")).join(" ")}"`
          : `<rect ${box} rx="${round(radius)}"`
      const top = node.shape === "cylinder" ? `<line x1="${round(rect.x)}" y1="${round(rect.y + 2)}" x2="${round(rect.x + rect.width)}" y2="${round(rect.y + 2)}" stroke="${theme.ring}" stroke-width="4"/>` : ""
      return `${outline} fill="${theme.card}" stroke="${theme.border}"/>${top}` +
        textBox(rect, escape(node.label), `display:flex;align-items:center;justify-content:center;text-align:center;padding:6px 10px;color:${theme.foreground};font-size:12px`)
    }
    case "note":
      return textBox(rect, markdownHtml(node.markdown), `padding:8px 12px;color:${theme.foreground}`)
    case "sticky": {
      const colors = theme.sticky(node.color)
      return `<rect ${box} rx="3" fill="${colors.fill}" stroke="${colors.stroke}"/>` +
        textBox(rect, escape(node.text).replaceAll("\n", "<br/>"), `padding:10px;color:${theme.foreground}`)
    }
    case "image": {
      const source = images.get(node.hash)
      return source
        ? `<image href="${source}" ${box} preserveAspectRatio="xMidYMid meet"/>`
        : `<rect ${box} rx="6" fill="${theme.card}" stroke="${theme.border}"/>`
    }
    case "stroke": {
      const extent = strokeExtent(node.points)
      return `<path transform="translate(${round(rect.x)} ${round(rect.y)}) scale(${round(rect.width / extent.width)} ${round(rect.height / extent.height)})" d="${strokePath(node.points)}" fill="${theme.foreground}"/>`
    }
  }
}

/** The board (or one frame) as SVG markup, cropped to its bounds with a margin. */
export function boardSvg(board: ScratchpadBoard, frameId: string | null, theme: SnapshotTheme, images: Map<string, string>) {
  const bounds = boardBounds(board, frameId)
  if (!bounds) return undefined
  const view = { x: bounds.x - padding, y: bounds.y - padding - (frameId ? 0 : 24), width: bounds.width + padding * 2, height: bounds.height + padding * 2 + (frameId ? 0 : 24) }
  const scale = Math.min(1, maxSide / Math.max(view.width, view.height))
  const width = Math.max(1, Math.round(view.width * scale))
  const height = Math.max(1, Math.round(view.height * scale))
  const placed = place(board)
  // Frames first so everything else draws on top of them, then arrows, then the rest in board order.
  const frames = [...placed.values()].filter(entry => entry.node.kind === "frame")
  const others = [...placed.values()].filter(entry => entry.node.kind !== "frame")
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${round(view.x)} ${round(view.y)} ${round(view.width)} ${round(view.height)}">` +
    `<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${theme.muted}"/></marker></defs>` +
    `<rect x="${round(view.x)}" y="${round(view.y)}" width="${round(view.width)}" height="${round(view.height)}" fill="${theme.background}"/>` +
    frames.map(entry => nodeSvg(entry, theme, images)).join("") +
    board.edges.map(edge => edgeSvg(edge, placed, theme)).join("") +
    others.map(entry => nodeSvg(entry, theme, images)).join("") +
    "</svg>"
  return { svg, width, height }
}

/** Rasterizes the board (or one frame) to PNG. Images must be data URLs so the canvas stays readable. */
export async function renderBoardPng(board: ScratchpadBoard, frameId: string | null, theme: SnapshotTheme, images: Map<string, string>) {
  const drawn = boardSvg(board, frameId, theme, images)
  if (!drawn) return null
  const image = new Image()
  image.decoding = "async"
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(drawn.svg)}`
  await image.decode()
  const canvas = document.createElement("canvas")
  canvas.width = drawn.width
  canvas.height = drawn.height
  canvas.getContext("2d")!.drawImage(image, 0, 0, drawn.width, drawn.height)
  return new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"))
}
