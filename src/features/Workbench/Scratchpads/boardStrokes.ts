import { getStroke } from "perfect-freehand"
import type { ScratchpadStickyColor } from "@/shared/scratchpads"

export const strokeSize = 4
export const strokePadding = strokeSize * 2

export function round(value: number) {
  return Math.round(value * 100) / 100
}

/** Outline polygon from perfect-freehand as a closed quadratic SVG path. */
export function strokePath(points: number[][]) {
  const outline = getStroke(points, { size: strokeSize, thinning: 0.5, smoothing: 0.5, streamline: 0.5, simulatePressure: !points.some(point => point.length === 3) })
  if (!outline.length) return ""
  const path: (string | number)[] = ["M", round(outline[0][0]), round(outline[0][1]), "Q"]
  outline.forEach(([x0, y0], index) => {
    const [x1, y1] = outline[(index + 1) % outline.length]
    path.push(round(x0), round(y0), round((x0 + x1) / 2), round((y0 + y1) / 2))
  })
  path.push("Z")
  return path.join(" ")
}

/** The drawn size of a stroke's points, which its SVG viewBox keeps when the node is resized. */
export function strokeExtent(points: number[][]) {
  return {
    width: Math.max(...points.map(point => point[0])) + strokePadding,
    height: Math.max(...points.map(point => point[1])) + strokePadding,
  }
}

export const stickyTokens: Record<ScratchpadStickyColor, string> = {
  1: "--chart-indigo", 2: "--chart-pink", 3: "--chart-cyan", 4: "--chart-violet", 5: "--chart-teal",
}
