import type { TranscriptPart } from "@/shared/runner"
import type { DelegationView } from "@/shared/delegation"
import { codeFences } from "../../../shared/codeFences.ts"
import { proposedPlanTag, type RunSteer } from "../../../shared/runtime.ts"

type Marker = { type: "steer"; steer: RunSteer } | { type: "delegation"; task: DelegationView }
export type ResponsePart = TranscriptPart | Marker

function splitOffset(text: string, offset: number) {
  if (offset <= 0 || offset >= text.length) return Math.min(Math.max(0, offset), text.length)
  // A plan card or fenced code block that was streaming stays in one piece.
  for (const plan of text.matchAll(proposedPlanTag)) {
    const end = plan.index + plan[0].length
    if (plan.index < offset && offset < end) return end
  }
  return codeFences(text).find(fence => fence.start < offset && offset < fence.end)?.end ?? offset
}

export function orderedResponseParts(parts: TranscriptPart[], steers: RunSteer[] = [], tasks: DelegationView[] = []): ResponsePart[] {
  if (!steers.length && !tasks.length) return parts
  const atPart = new Map<number, { offset: number; order: number; marker: Marker }[]>()
  function add(index: number, offset: number, order: number, marker: Marker) {
    index = Math.min(index, parts.length)
    const group = atPart.get(index) ?? []
    group.push({ offset, order, marker })
    atPart.set(index, group)
  }
  steers.forEach((steer, index) => add(steer.position?.part ?? parts.length, steer.position?.offset ?? 0, index + 1, { type: "steer", steer }))
  for (const task of tasks) {
    const position = task.parentPosition
    // Older receipts can be located by the delegate tool call that returned their ID.
    const index = position?.part ?? Math.max(0, parts.findIndex(part => part.type === "tool" &&
      part.name.endsWith("helios_delegate_task") && part.output.includes(task.id)))
    add(index, position?.offset ?? 0, (position?.steerCount ?? steers.length) + 0.5, { type: "delegation", task })
  }
  const ordered: ResponsePart[] = []
  for (let index = 0; index <= parts.length; index++) {
    const part = parts[index]
    let offset = 0
    const markers = atPart.get(index)?.sort((a, b) => a.offset - b.offset || a.order - b.order) ?? []
    for (const entry of markers) {
      if (part?.type === "text") {
        const end = splitOffset(part.text, entry.offset)
        if (end > offset) {
          ordered.push({ ...part, text: part.text.slice(offset, end) })
          offset = end
        }
      }
      ordered.push(entry.marker)
    }
    if (part?.type === "text" && offset) {
      if (offset < part.text.length) ordered.push({ ...part, text: part.text.slice(offset) })
    } else if (part) ordered.push(part)
  }
  return ordered
}
