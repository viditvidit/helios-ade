import { record, records, string } from "./acp.ts"
import { toolActionKinds, type ToolAction } from "../src/shared/runner.ts"
import type { NativeItem } from "../src/shared/runtime.ts"

function strings(values: unknown[]) {
  return [...new Set(values.filter((value): value is string => typeof value === "string" && !!value.trim()))]
}

// ACP can send the kind, locations, input and final status in separate updates.
export function acpToolFields(update: Record<string, unknown>, previous?: NativeItem) {
  const input = record(update.rawInput)
  const diffs = strings(records(update.content).filter(part => part.type === "diff").map(part => part.path))
  const locations = strings([...records(update.locations).map(location => location.path), ...diffs,
    input.path, input.filePath, input.file_path, input.AbsolutePath, input.TargetFile, input.SearchDirectory])
  const paths = locations.length ? locations : previous?.locations ?? []
  const url = string(input.url ?? input.Url ?? input.URL)
  const command = string(input.command ?? input.CommandLine)
  const declared = toolActionKinds.find(kind => kind === update.kind)
  let kind = declared ?? previous?.toolAction?.kind
  if ((url || previous?.toolAction?.kind === "fetch") && (!kind || kind === "read")) kind = "fetch"
  kind ??= diffs.length ? "edit" : command ? "execute" : undefined

  let toolAction: ToolAction | undefined
  if (kind) {
    let targets: string[]
    if (kind === "execute") targets = strings([command ?? string(update.title)?.match(/^`([\s\S]+)`$/)?.[1]])
    else if (kind === "fetch") targets = strings([url])
    else if (kind === "search") targets = strings([input.query ?? input.Query ?? input.pattern])
    else targets = paths
    if (!targets.length && previous?.toolAction?.kind === kind) targets = previous.toolAction.targets
    toolAction = { kind, targets }
  }
  const editedPaths = diffs.length ? diffs : kind === "edit" ? paths : []
  return { toolAction, ...(paths.length ? { locations: paths } : {}), ...(editedPaths.length ? { editedPaths } : {}) }
}
