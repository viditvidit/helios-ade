export type DiffLine = {
  /** A gap stands for unchanged lines the patch leaves out. */
  kind: "context" | "add" | "remove" | "meta" | "gap"
  text: string
  /** The line in the new file, or in the old one for a removed line. */
  number?: number
}

const hunkHeader = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,\d+)? @@/
const skippedHeader = /^(?:index |--- |\+\+\+ )/

/** The rows of one file's patch, as the desktop's review shows them. */
export function parseUnifiedDiff(patch: string): DiffLine[] {
  let before = 1
  let after = 1
  let inHunk = false
  return patch.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n").flatMap((raw): DiffLine[] => {
    const hunk = hunkHeader.exec(raw)
    if (hunk) {
      inHunk = true
      const previousEnd = before
      // A zero-length old range starts just after the line named in the header.
      before = Number(hunk[1]) + (hunk[2] === "0" ? 1 : 0)
      after = Number(hunk[3])
      const skipped = before - previousEnd
      return skipped > 0 ? [{ kind: "gap", text: `${skipped} unmodified ${skipped === 1 ? "line" : "lines"}` }] : []
    }
    if (raw.startsWith("diff --git ")) {
      inHunk = false
      before = 1
      return []
    }
    if (!inHunk) return !raw || skippedHeader.test(raw) ? [] : [{ kind: "meta", text: raw }]
    const text = raw.slice(1)
    if (raw.startsWith("+")) return [{ kind: "add", text, number: after++ }]
    if (raw.startsWith("-")) return [{ kind: "remove", text, number: before++ }]
    if (raw.startsWith("\\")) return [{ kind: "meta", text: raw }]
    before++
    return [{ kind: "context", text, number: after++ }]
  })
}
