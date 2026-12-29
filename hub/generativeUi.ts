// Generative UI replies: agents write openui-lang fences that the renderer draws with Helios components.
// The guide is generated from the renderer's schemas, so the hub and device packages need no OpenUI runtime.
import { generativeUiGuide, generativeUiSections } from "../src/shared/generativeUiGuide.ts"
import type { VisualReplies } from "../src/shared/runtime.ts"

export const uiGuideTool = {
  name: "helios_ui_guide",
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  description: "Return the component language for rich Helios replies: review findings, check results, before and after, tables, stats, charts, checklists, clickable choices, and GitHub and file links rendered natively in the chat. Pass section \"interactive\" for filters and switches, \"mockups\" for static html-preview and svg-preview fences, or \"more\" for forms, tags, and pull request files.",
  inputSchema: { type: "object", properties: { section: { type: "string", enum: Object.keys(generativeUiSections) } }, additionalProperties: false },
}

/** The core guide, or one on-demand section. An unknown section is an error so the agent does not read the wrong text. */
export function uiGuideResult(args: unknown) {
  const section = args && typeof args === "object" ? (args as { section?: unknown }).section : undefined
  if (section === undefined) return generativeUiGuide
  if (typeof section === "string" && Object.hasOwn(generativeUiSections, section)) return generativeUiSections[section]
  throw new Error(`Unknown guide section. Choose one of: ${Object.keys(generativeUiSections).join(", ")}`)
}

const preferNote = "The user prefers visual replies without having to ask. When a reply explains how something works, an architecture or flow, compares options, reports review findings (Findings), test and build results (Checks), a before and after (Compare), status or metrics, or ends with next steps, lead with an openui-lang fence (or a mermaid fence for a branching diagram) and keep the surrounding prose to a few sentences. Pick the component that fits the content, and leave out a visual that only repeats the prose. When the user is still settling a design, show an html-preview mockup (helios_ui_guide section \"mockups\"), update it for each change, and build only when they say so. Use plain Markdown for code, short answers, and anything that is not structured."

/**
 * Turn context for the user's Visual replies setting. A new native session gets the full guide once;
 * later turns carry a short reminder, because the guide stays in the native history.
 */
export function uiContext(mode: VisualReplies | undefined, freshSession: boolean) {
  if (mode === "off") return ""
  if (mode === "prefer") return freshSession ? `${preferNote}\n\n${generativeUiGuide}` : `${preferNote} Call helios_ui_guide if you need the syntax again.`
  return "Helios can render structured parts of a reply as native components from an openui-lang fence. If the user asks for a visual or structured answer, call helios_ui_guide for the syntax first."
}
