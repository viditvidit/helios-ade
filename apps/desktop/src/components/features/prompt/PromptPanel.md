# PromptPanel UI Plan

## Purpose
Own the prompt and patch review area where users will eventually ask for edits and approve generated patches. For now it should show the intended workflow with mock data.

## Phase 1: Static UI
- Render a panel containing `PromptComposer` and `PatchPreview`.
- Show the selected element context near the composer.
- Use a layout that works as a bottom panel or right-side panel if the shell changes.

## Phase 2: State-Ready UI
- Accept props for selected element, draft prompt, proposal state, patch proposal, and disabled state.
- Support no-selection, drafting, proposing, proposal-ready, and error states.
- Keep controls stable as proposal content appears or disappears.

## Phase 3: Functional Integration Later
- Submit prompt plus selection context to the backend agent endpoint.
- Stream proposal progress and patch results into the preview.
- Wire apply and undo actions to backend patch endpoints.

## Acceptance Criteria
- The prompt workflow is clear before functionality exists.
- No-selection and proposal-ready states are visually distinct.
- The panel does not crowd the browser canvas.
- No model or patch API calls are implemented in the static phase.
