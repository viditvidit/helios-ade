import type { TranscriptPart } from "@/shared/runner"
import { codeFences } from "../../../shared/codeFences.ts"
import { proposedPlanTag, type RunSteer } from "../../../shared/runtime.ts"

export type ResponsePart = TranscriptPart | { type: "steer"; steer: RunSteer }

function splitOffset(text: string, offset: number) {
  if (offset <= 0 || offset >= text.length) return Math.min(Math.max(0, offset), text.length)
  // A plan card or fenced code block that was streaming stays in one piece.
  for (const plan of text.matchAll(proposedPlanTag)) {
    const end = plan.index + plan[0].length
    if (plan.index < offset && offset < end) return end
  }
  return codeFences(text).find(fence => fence.start < offset && offset < fence.end)?.end ?? offset
}

export function orderedResponseParts(parts: TranscriptPart[], steers?: RunSteer[]): ResponsePart[] {
  if (!steers?.length) return parts
  const atPart = new Map<number, RunSteer[]>()
  for (const steer of steers) {
    const index = Math.min(steer.position?.part ?? parts.length, parts.length)
    const group = atPart.get(index)
    if (group) group.push(steer)
    else atPart.set(index, [steer])
  }
  const ordered: ResponsePart[] = []
  for (let index = 0; index <= parts.length; index++) {
    const part = parts[index]
    let offset = 0
    for (const steer of atPart.get(index) ?? []) {
      if (part?.type === "text") {
        const end = splitOffset(part.text, steer.position?.offset ?? 0)
        if (end > offset) {
          ordered.push({ ...part, text: part.text.slice(offset, end) })
          offset = end
        }
      }
      ordered.push({ type: "steer", steer })
    }
    if (part?.type === "text" && offset) {
      if (offset < part.text.length) ordered.push({ ...part, text: part.text.slice(offset) })
    } else if (part) ordered.push(part)
  }
  return ordered
}
