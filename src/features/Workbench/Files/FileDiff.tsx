import { lazy, Suspense, useMemo } from "react"
import { CodeLines } from "./CodeLines"
import type { CodeLine, SourceMatch } from "./CodeLines"
import { useProjectRead } from "../useProjectRead"
import type { TextPreview } from "../useProjectRead"
import { fileType } from "./FileTypeIcon"

const HighlightedCodeLines = lazy(() => import("./FileSource").then(module => ({ default: module.HighlightedCodeLines })))

export type ChangeStage = "staged" | "unstaged"
export type FileRevision = { commit?: string; stage: ChangeStage; previousPath?: string; untracked?: boolean; reportedPatch?: string }
type GitDiff = { patch: string; preview: TextPreview | null; truncated: boolean }
type DiffView = { lines: CodeLine[]; text: string; label: string; notice?: string; empty?: string }

export function useFileDiff(directory: string, path: string, revision?: FileRevision, fullContext = false, source?: TextPreview, refreshKey?: number, excerpt = false) {
  const reported = revision?.reportedPatch
  const { data, error, refresh } = useProjectRead<GitDiff>("project_diff", revision && reported === undefined ? directory : undefined, path, {
    commit: revision?.commit, staged: revision?.stage === "staged", untracked: revision?.untracked ?? false, previousPath: revision?.previousPath, fullContext,
  }, refreshKey)
  const view = useMemo<DiffView | undefined>(() => {
    if (!data && reported === undefined) return undefined
    const patch = data?.patch ?? reported ?? ""
    const preview = data?.preview
    const untracked = preview?.text != null
    const plain = fullContext && source?.text != null && !/^@@/m.test(patch)
    const content = untracked ? preview.text : plain ? source.text : patch
    const raw = content ? content.replace(/\n$/, "").split("\n") : []
    const rendered = fullContext ? raw : raw.slice(0, 800)
    const lines: CodeLine[] = untracked || plain
      ? rendered.map((text, index) => ({ text: untracked ? "+" + text : text, number: index + 1, kind: untracked ? "insert" : undefined }))
      : parsePatch(rendered, fullContext, !excerpt && (reported !== undefined || Boolean(revision?.commit)))
    return {
      lines,
      text: lines.map((line) => line.text).join("\n"),
      label: untracked ? "Added lines" : plain ? "File contents" : "File diff",
      notice: data?.truncated || preview?.truncated || (fullContext && source?.truncated) ? "Showing the first 128 KB."
        : raw.length > rendered.length ? "Showing the first 800 lines." : undefined,
      empty: untracked || plain ? "Empty file." : "No text diff available.",
    }
  }, [data, reported, source, fullContext, revision?.commit, excerpt])
  return { view, error, refresh }
}

export function FileDiff({ directory, path, revision, wrap = false }: { directory: string; path: string; revision: FileRevision; wrap?: boolean }) {
  return <DiffSource {...useFileDiff(directory, path, revision)} grammar={fileType(path).grammar} wrap={wrap} />
}

export function DiffSource({ view, error, wrap = false, match, grammar, viewer }: {
  viewer?: boolean; view?: DiffView; error?: string; wrap?: boolean; match?: SourceMatch; grammar?: string
}) {
  if (error) return <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive" role="alert">{error}</p>
  if (!view) return <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive" role="status">Loading diff…</p>
  const code = { lines: view.lines, view: "diff" as const, viewer, label: view.label, wrap, match }
  return <>
    {view.lines.length
      ? grammar
        ? <Suspense fallback={<CodeLines {...code} />}><HighlightedCodeLines {...code} grammar={grammar} diff /></Suspense>
        : <CodeLines {...code} />
      : <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive">{view.empty}</p>}
    {view.notice && <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive">{view.notice}</p>}
  </>
}

function parsePatch(lines: string[], fullContext: boolean, recorded: boolean): CodeLine[] {
  let before = 1
  let after = 0
  let inHunk = false

  return lines.flatMap((text): CodeLine[] => {
    const range = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,\d+)? @@/.exec(text)
    if (range) {
      inHunk = true
      const previousEnd = before
      // A zero-length old range starts just after the line named in the header.
      before = Number(range[1]) + (range[2] === "0" ? 1 : 0)
      after = Number(range[3])
      if (recorded && !fullContext) {
        const skipped = before - previousEnd
        return skipped > 0 ? [{ text: `${skipped} unmodified ${skipped === 1 ? "line" : "lines"}`, kind: "gap" }] : []
      }
      return fullContext ? [] : [{ text, kind: "hunk" }]
    }
    if (text.startsWith("diff --git ")) {
      inHunk = false
      before = 1
      return []
    }
    if (!inHunk) return /^(index |--- |\+\+\+ )/.test(text) ? [] : [{ text, kind: "meta" }]
    if (text.startsWith("-")) return [{ text, number: before++, kind: "delete" }]
    if (text.startsWith("+")) return [{ text, number: after++, kind: "insert" }]
    if (text.startsWith(" ")) {
      before++
      return [{ text, number: after++ }]
    }
    return [{ text }]
  })
}
