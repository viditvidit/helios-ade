# TypographyInspector UI Plan

## Purpose
Display typography values and text styling controls for the selected element. It should help users understand text appearance before source editing exists.

## Phase 1: Static UI
- Render controls for font family, size, weight, line height, letter spacing, text color, and alignment.
- Include a compact text preview using mock selected copy.
- Use readable labels and stable numeric/value fields.

## Phase 2: State-Ready UI
- Accept props for typography values, text sample, disabled state, and mixed-value state.
- Show non-text selection state when typography controls are less relevant.
- Add swatches for color values without requiring interaction.

## Phase 3: Functional Integration Later
- Map typography changes to source patch proposals.
- Detect Tailwind typography classes and show class-aware edits.
- Support runtime preview-only typography experiments separately from source patches.

## Acceptance Criteria
- Text styling is visually inspectable from the panel.
- The preview sample does not dominate the inspector.
- Mixed and unavailable values are represented clearly.
- No source changes are produced in the static phase.
