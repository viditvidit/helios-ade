export type DiffLineKind = "context" | "add" | "remove" | "meta"

export type DiffLine = {
  kind: DiffLineKind
  text: string
  oldLine?: number
  newLine?: number
}

export type DiffHunk = {
  header?: string
  lines: DiffLine[]
}

export type ParsedDiff = {
  hunks: DiffHunk[]
  additions: number
  deletions: number
}

const hunkHeader = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/
const skippedHeader = /^(?:diff --git |index |--- |\+\+\+ )/

export function parseUnifiedDiff(patch?: string): ParsedDiff {
  if (!patch || !patch.trim()) return { hunks: [], additions: 0, deletions: 0 }

  const rawLines = patch.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n")
  const hunks: DiffHunk[] = []
  let current: DiffHunk | undefined
  let inHunk = false
  let oldLine = 0
  let newLine = 0
  let additions = 0
  let deletions = 0

  const ensureHunk = () => {
    if (!current) {
      current = { lines: [] }
      hunks.push(current)
    }
    return current
  }

  for (const raw of rawLines) {
    const match = hunkHeader.exec(raw)
    if (match) {
      inHunk = true
      oldLine = Number(match[1])
      newLine = Number(match[2])
      current = { header: raw, lines: [] }
      hunks.push(current)
      continue
    }

    if (raw.startsWith("diff --git ")) {
      inHunk = false
      current = undefined
      continue
    }

    if (!inHunk) {
      if (skippedHeader.test(raw) || raw === "") continue
      ensureHunk().lines.push({ kind: "meta", text: raw })
      continue
    }

    if (raw.startsWith("+")) {
      additions++
      ensureHunk().lines.push({ kind: "add", text: raw.slice(1), newLine: newLine++ })
    } else if (raw.startsWith("-")) {
      deletions++
      ensureHunk().lines.push({ kind: "remove", text: raw.slice(1), oldLine: oldLine++ })
    } else if (raw.startsWith(" ")) {
      ensureHunk().lines.push({ kind: "context", text: raw.slice(1), oldLine: oldLine++, newLine: newLine++ })
    } else if (raw === "") {
      ensureHunk().lines.push({ kind: "context", text: "", oldLine: oldLine++, newLine: newLine++ })
    } else {
      ensureHunk().lines.push({ kind: "meta", text: raw })
    }
  }

  return { hunks, additions, deletions }
}
