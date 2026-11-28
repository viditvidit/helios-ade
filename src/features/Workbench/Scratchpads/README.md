# Scratchpads

Per-project Markdown notes, React Flow flowchart diagrams compiled to Mermaid for agents, and image attachments rendered inside the right-hand workbench.

## Architecture and main flow

- [`useProjectScratchpads.ts`](useProjectScratchpads.ts): Loads saved project scratchpads from the hub, manages unsaved per-project drafts locally until explicitly saved (`Save`) or discarded (`Discard`), debounces saves on saved pads, resolves optimistic-locking conflicts, and exposes `flushForPrompt` so prompt, steer, and queue actions flush pending edits before dispatch.
- [`ScratchpadsSection.tsx`](ScratchpadsSection.tsx): Renders the **Scratchpads** section on the Workbench New tab alongside **Side chats**, showing project drafts and saved scratchpads with delete confirmation.
- [`ScratchpadPane.tsx`](ScratchpadPane.tsx): Renders the active scratchpad tab with title editing, Save / Discard or Saved / Retry status, `@scratchpad:` mention insertion, live in-place Markdown formatting via [`MarkdownEditor`](../../../components/MarkdownEditor.tsx), image paste/drop/pick up to 4 images (8 MiB total) via `/artifacts`, compiled diagram previews via [`MermaidDiagram`](../../../components/MermaidDiagram.tsx), and a full Markdown + diagram Preview toggle.
- [`ScratchpadFlowCanvas.tsx`](ScratchpadFlowCanvas.tsx): Lazy-loaded `@xyflow/react` canvas supporting 6 node shapes (`rect`, `rounded`, `diamond`, `stadium`, `cylinder`, `circle`), `TD` / `LR` direction toggle, node/edge labeling, edge connections, and deterministic one-way compilation to Mermaid via [`compileFlowToMermaid`](../../../shared/scratchpads.ts).

## Related owners

- [Hub scratchpads store](../../../../hub/scratchpads.ts) & [`helios_context_read`](../../../../hub/context.ts)
- [Composer mentions](../../Conversations/README.md) & [Shared contracts](../../../shared/scratchpads.ts)
