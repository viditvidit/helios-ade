# StyleInspector UI Plan

## Purpose
Display visual styling controls for the selected element: color, border, radius, shadow, and opacity. It should give the inspector a complete design-tool feel.

## Phase 1: Static UI
- Render controls for background, foreground, border color, border width, radius, shadow, and opacity.
- Include color swatches with readable value labels.
- Keep controls compact and aligned with the rest of the inspector.

## Phase 2: State-Ready UI
- Accept props for style values, disabled state, default/unset state, and mixed values.
- Show unset/default values differently from explicitly set values.
- Add visual warning treatment for unsupported or inherited values.

## Phase 3: Functional Integration Later
- Wire values to source-aware style edit intents.
- Prefer class-aware edits for Tailwind when detected.
- Support preview-only style experiments before patch proposal.

## Acceptance Criteria
- Style controls have clear visual affordances.
- Swatches and numeric values remain aligned and readable.
- Inherited, unset, and explicit states are distinguishable.
- No functional editing is implemented in the static phase.
