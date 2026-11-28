# Scratchpads

Per-project scratchpads in the right-hand workbench: a Markdown Notes panel plus one React Flow board of shapes, notes, stickies, images, frames, freehand strokes, and arrows. The board model, limits, and agent document live in [`shared/scratchpads.ts`](../../../shared/scratchpads.ts): `compileBoardToMermaid` turns shapes and connected elements into a flowchart with frames as subgraphs, and `scratchpadAgentDocument` adds each frame's loose content in reading order.

## Architecture and main flow

- [`useProjectScratchpads.ts`](useProjectScratchpads.ts): Loads saved project scratchpads from the hub, manages unsaved per-project drafts locally until explicitly saved (`Save`) or discarded (`Discard`), debounces saves on saved pads, resolves optimistic-locking conflicts, and exposes `flushForPrompt` so prompt, steer, and queue actions flush pending edits before dispatch.
- [`ScratchpadsSection.tsx`](ScratchpadsSection.tsx): Renders the **Scratchpads** section on the Workbench New tab alongside **Side chats**, showing project drafts and saved scratchpads with delete confirmation.
- [`ScratchpadPane.tsx`](ScratchpadPane.tsx): Renders the active scratchpad tab with title editing, Save / Discard or Saved / Retry status, `@scratchpad:` mention insertion, live in-place Markdown formatting via [`MarkdownEditor`](../../../components/MarkdownEditor.tsx), image paste/drop/pick up to 20 images (32 MiB total) via `/artifacts`, board Mermaid previews via [`MermaidDiagram`](../../../components/MermaidDiagram.tsx), and a full Markdown + diagram Preview toggle.
- [`ScratchpadFlowCanvas.tsx`](ScratchpadFlowCanvas.tsx): Lazy-loaded `@xyflow/react` editor for the board's shapes (`rect`, `rounded`, `diamond`, `stadium`, `cylinder`, `circle`) and the arrows between them, leaving other board elements untouched. It is an interim editor until the full board canvas replaces it.

## Related owners

- [Hub scratchpads store](../../../../hub/scratchpads.ts) & [`helios_context_read`](../../../../hub/context.ts)
- [Composer mentions](../../Conversations/README.md) & [Shared contracts](../../../shared/scratchpads.ts)
