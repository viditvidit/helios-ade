// Generative UI replies: agents write openui-lang fences that the renderer draws with Helios components.
// The guide is generated from the renderer's schemas, so the hub and device packages need no OpenUI runtime.
import { generativeUiGuide } from "../src/shared/generativeUiGuide.ts"
import type { VisualReplies } from "../src/shared/runtime.ts"

export const uiGuideTool = {
  name: "helios_ui_guide",
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  description: "Return the component language for rich Helios replies: tables, stats, charts, checklists, and clickable choices rendered natively in the chat.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
}

export const uiGuideResult = generativeUiGuide

const preferNote = "The user prefers visual replies without having to ask. When a reply explains how something works, an architecture or flow, compares options, reports status or metrics, or ends with next steps, lead with an openui-lang fence (or a mermaid fence for a branching diagram) and keep the surrounding prose to a few sentences. Use plain Markdown for code, short answers, and anything that is not structured."

/**
 * Turn context for the user's Visual replies setting. A new native session gets the full guide once;
 * later turns carry a short reminder, because the guide stays in the native history.
 */
export function uiContext(mode: VisualReplies | undefined, freshSession: boolean) {
  if (mode === "off") return ""
  if (mode === "prefer") return freshSession ? `${preferNote}\n\n${generativeUiGuide}` : `${preferNote} Call helios_ui_guide if you need the syntax again.`
  return "Helios can render structured parts of a reply as native components from an openui-lang fence. If the user asks for a visual or structured answer, call helios_ui_guide for the syntax first."
}
