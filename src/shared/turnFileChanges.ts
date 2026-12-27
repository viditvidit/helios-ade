import { formatPatch, OMIT_HEADERS, structuredPatch } from "diff"
import type { SavedTurn } from "./hub.ts"
import { isAcpKind } from "./runtime.ts"
import type { TranscriptPart, TurnFileChange } from "./runner.ts"

type Edit = { path: string; before?: string; after?: string; patch?: string }
export type FileChanges = TurnFileChange & { patches?: string[] }
export type FileChangeTurn = Pick<SavedTurn, "id" | "providerKind" | "fileChanges" | "parts">

function list(output: string): unknown[] {
  if (!output.startsWith("[")) return []
  try {
    const value: unknown = JSON.parse(output)
    return Array.isArray(value) ? value : []
  } catch { return [] } // Older ACP transcripts can contain a truncated preview.
}

function editFrom(value: unknown, codex: boolean): Edit | undefined {
  if (!value || typeof value !== "object" || !("path" in value) || typeof value.path !== "string" || !value.path) return
  const path = value.path
  if (!codex) {
    if (!("type" in value) || value.type !== "diff") return
    // Oversized edits are stored as a patch instead of both file texts.
    if ("patch" in value && typeof value.patch === "string" && !("newText" in value)) return { path, patch: value.patch }
    if (!("newText" in value) || typeof value.newText !== "string") return
    const before = "oldText" in value ? value.oldText : undefined
    return { path, before: typeof before === "string" ? before : "", after: value.newText }
  }
  if (!("kind" in value) || !value.kind || typeof value.kind !== "object" || !("type" in value.kind)) return
  const kind = value.kind
  const destination = "move_path" in kind ? kind.move_path : "movePath" in kind ? kind.movePath : undefined
  const file = typeof destination === "string" && destination ? destination : path
  if (!("diff" in value) || typeof value.diff !== "string") return { path: file }
  if (kind.type === "add") return { path: file, before: "", after: value.diff }
  if (kind.type === "delete") return { path: file, before: value.diff, after: "" }
  return { path: file, patch: kind.type === "update" && value.diff.startsWith("@@") ? value.diff : undefined }
}

export function createTextPatch(path: string, before: string, after: string) {
  const diff = structuredPatch(path, path, before, after, undefined, undefined, { maxEditLength: 16_384, timeout: 40 })
  if (!diff) return
  let additions = 0, deletions = 0
  for (const hunk of diff.hunks) for (const line of hunk.lines) {
    if (line.startsWith("+")) additions++
    else if (line.startsWith("-")) deletions++
  }
  return { patch: formatPatch(diff, OMIT_HEADERS), additions, deletions }
}

function patchFor({ path, before, after, patch }: Edit) {
  if (before === undefined || after === undefined) return patch
  return createTextPatch(path, before, after)?.patch
}

function lineCounts(patch: string) {
  let additions = 0, deletions = 0
  for (const line of patch.split("\n")) {
    if (line.startsWith("+")) additions++
    else if (line.startsWith("-")) deletions++
  }
  return { additions, deletions }
}

/** Parts that can change the provider-reported file list or line totals. */
export function editReceipt(turn: FileChangeTurn, part: TranscriptPart) {
  return part.type === "tool" && part.status === "completed" &&
    (part.name === "fileChange" || (turn.id.startsWith("import-") && part.name === "Edited files") ||
      (isAcpKind(turn.providerKind) && (Boolean(part.editedPaths?.length) || part.output.startsWith("["))))
}

function historicalChanges(turn: FileChangeTurn) {
  const files = new Map<string, Edit[]>()
  function record(edit: Edit) {
    const edits = files.get(edit.path) ?? []
    const last = edits.at(-1)
    if (last?.after !== undefined && last.after === edit.before) edits[edits.length - 1] = { ...edit, before: last.before }
    else edits.push(edit)
    files.set(edit.path, edits)
  }
  for (const part of turn.parts) {
    if (part.type !== "tool" || !editReceipt(turn, part)) continue
    if (turn.id.startsWith("import-") && part.name === "Edited files") {
      for (const path of part.output.split("\n").filter(Boolean)) record({ path })
      continue
    }
    const codex = part.name === "fileChange"
    const edits = list(part.output).map(value => editFrom(value, codex)).filter(edit => edit !== undefined)
    for (const edit of edits) record(edit)
    for (const path of part.editedPaths ?? []) if (!edits.some(edit => edit.path === path)) record({ path })
  }
  return files
}

// Only the saved turn and its successful edit receipts describe what this reply changed.
export function turnFileChanges(turn: FileChangeTurn, checkout?: string): FileChanges[] {
  if (turn.fileChanges?.every(file => file.patch)) return turn.fileChanges
  const edits = historicalChanges(turn)
  if (turn.fileChanges) return turn.fileChanges.map(file => {
    if (file.patch) return file
    const history = edits.get(file.path) ?? (checkout && !file.path.startsWith("/") ? edits.get(checkout + "/" + file.path) : undefined)
    const patches = history?.map(patchFor).filter((p): p is string => !!p)
    const counts = history?.length === 1 && patches?.length ? lineCounts(patches[0]) : undefined
    return { ...file, patches, additions: file.additions ?? counts?.additions, deletions: file.deletions ?? counts?.deletions }
  })
  return Array.from(edits).flatMap<FileChanges>(([path, history]) => {
    const only = history.length === 1 ? history[0] : undefined
    // Edits that restore the original text leave nothing to review.
    const first = history[0], last = history[history.length - 1]
    if (first.before !== undefined && first.before !== "" && first.before === last.after && history.every(edit => edit.before !== undefined && edit.after !== undefined)) return []
    const patches = history.map(patchFor).filter((p): p is string => !!p)
    return [{ path, patches, ...(only && patches.length ? lineCounts(patches[0]) : undefined) }]
  })
}
