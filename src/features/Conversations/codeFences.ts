type Fence = { start: number; bodyStart: number; bodyEnd: number; end: number; marker: string; language?: string; closed: boolean }

export function codeFences(text: string, lineStart = true): Fence[] {
  const fences: Fence[] = []
  let opening: { start: number; bodyStart: number; marker: string; language?: string } | undefined
  for (const line of text.matchAll(/^ {0,3}(`{3,}|~{3,})([^\n]*)/gm)) {
    const start = line.index!
    if (start === 0 && !lineStart) continue
    const [, marker, info] = line
    const end = start + line[0].length
    if (opening) {
      if (marker[0] !== opening.marker[0] || marker.length < opening.marker.length || info.trim()) continue
      fences.push({ ...opening, bodyEnd: start, end, closed: true })
      opening = undefined
    } else if (marker[0] === "~" || !info.includes("`")) {
      opening = { start, bodyStart: Math.min(end + 1, text.length), marker, language: info.trim().split(/\s+/, 1)[0] }
    }
  }
  if (opening) fences.push({ ...opening, bodyEnd: text.length, end: text.length, closed: false })
  return fences
}

export function inCodeFence(text: string, offset: number) {
  return codeFences(text).some(fence => offset >= fence.start && (offset < fence.end || (!fence.closed && offset === fence.end)))
}

export function codeBodyEnd(text: string, fence: Fence) {
  return fence.closed && fence.bodyEnd > fence.bodyStart && text[fence.bodyEnd - 1] === "\n" ? fence.bodyEnd - 1 : fence.bodyEnd
}
