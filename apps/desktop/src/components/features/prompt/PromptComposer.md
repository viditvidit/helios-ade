# PromptComposer UI Plan

## Purpose
Provide the natural-language input for future element-specific edits. It should make the selected target and next action clear.

## Phase 1: Static UI
- Render a textarea, selected element chip, submit button, and quick suggestion chips.
- Use placeholder text focused on design/source edits, such as changing spacing, copy, or visual style.
- Keep submit controls disabled or inert in the static phase.

## Phase 2: State-Ready UI
- Accept props for selected element, draft value, disabled state, isSubmitting, and suggestion list.
- Show disabled state when no element is selected.
- Support character count or concise helper text if useful.

## Phase 3: Functional Integration Later
- Submit prompt with selected element and source context.
- Stream proposal generation state back into `PromptPanel`.
- Persist prompt history per session.

## Acceptance Criteria
- Users understand what they would ask the agent to change.
- Selected element context is visible near the input.
- Suggestions are useful and compact.
- No prompt submission occurs in the static phase.
