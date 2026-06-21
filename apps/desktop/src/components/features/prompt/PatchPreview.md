# PatchPreview UI Plan

## Purpose
Show the proposed source-code change before it is applied. In the static UI, it should establish the review surface without real diffs or patch execution.

## Phase 1: Static UI
- Render a mock patch card with summary, confidence, changed files, validation command, and diff placeholder.
- Include disabled apply and undo buttons.
- Use source-code styling for diff-like content.

## Phase 2: State-Ready UI
- Accept props for proposal state, summary, confidence, files, diff lines, validation command, and action availability.
- Support empty, loading, error, ready, applied, and undone states.
- Keep long diffs scrollable inside the preview area.

## Phase 3: Functional Integration Later
- Populate from backend patch proposal responses.
- Wire apply and undo actions to backend patch endpoints.
- Show dirty-file warnings and validation results.

## Acceptance Criteria
- Patch review looks intentional and safe.
- Changed files and summary are easy to scan.
- Empty/loading/error states do not collapse the panel unexpectedly.
- No patch application or undo behavior is implemented in the static phase.
