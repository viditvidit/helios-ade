# Scratchpads

Per-project scratchpads in the right-hand workbench: a Markdown Notes panel plus one React Flow board of shapes, notes, stickies, images, frames, freehand strokes, and arrows. The board model, limits, and agent document live in [`shared/scratchpads.ts`](../../../shared/scratchpads.ts): `compileBoardToMermaid` turns shapes and connected elements into a flowchart with frames as subgraphs, and `scratchpadAgentDocument` adds each frame's loose content in reading order.

## Architecture and main flow

- [`useProjectScratchpads.ts`](useProjectScratchpads.ts): Loads saved project scratchpads from the hub, manages unsaved per-project drafts locally until explicitly saved (`Save`) or discarded (`Discard`), debounces saves on saved pads, resolves optimistic-locking conflicts, and exposes `flushForPrompt` so prompt, steer, and queue actions flush pending edits before dispatch.
- [`ScratchpadsSection.tsx`](ScratchpadsSection.tsx): Renders the **Scratchpads** section on the Workbench New tab alongside **Side chats**, showing project drafts and saved scratchpads with delete confirmation.
- [`ScratchpadPane.tsx`](ScratchpadPane.tsx): The scratchpad tab. The header holds the title, Save / Discard for drafts or Saved / Retry, **Mention**, and Delete. **Board** (the default) opens the canvas, **Notes** is the full-height [`MarkdownEditor`](../../../components/MarkdownEditor.tsx) with images attached by paste, drop or picker, and **Preview** renders the notes with the board's Mermaid. It uploads images through `/artifacts` (up to 20 images, 32 MiB) and drops an image from the pad when it is deleted from the board.
- [`ScratchpadBoardCanvas.tsx`](ScratchpadBoardCanvas.tsx): Lazy-loaded `@xyflow/react` board. Tools: Select (V), Pan (H), Shape (R), Note (N), Sticky (S), Frame (F), Image (I), Draw (P) and Eraser (E); pick one and click to place. Draw records [`perfect-freehand`](https://github.com/steveruizok/perfect-freehand) strokes (pen pressure when available) as resizable stroke elements, and the eraser removes the strokes it passes over in one undo step. Double-click or Enter edits an element in place: shape labels, Markdown notes, sticky text and frame titles. Arrows connect any side of shapes, notes, stickies and images and can be labeled or dashed. Elements dropped on a frame become its children and move with it; frames pass clicks through so selection boxes work inside them. Pasting or dropping images places them on the board, pasted text becomes a note, and copied elements paste as `helios-board:` JSON, including into another scratchpad. Undo and redo (⌘Z, ⇧⌘Z) cover moves, resizes, edits and deletions. The viewport is saved locally per scratchpad, and the code button shows the Mermaid agents read.

## Related owners

- [Hub scratchpads store](../../../../hub/scratchpads.ts) & [`helios_context_read`](../../../../hub/context.ts)
- [Composer mentions](../../Conversations/README.md) & [Shared contracts](../../../shared/scratchpads.ts)
