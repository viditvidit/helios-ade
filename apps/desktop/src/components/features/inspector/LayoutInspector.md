# LayoutInspector UI Plan

## Purpose
Display common layout measurements and controls for the selected element. In the static UI these controls should look editable while remaining inert.

## Phase 1: Static UI
- Render controls for width, height, margin, padding, display, flex direction, alignment, and gap.
- Use compact numeric inputs, segmented controls, or select-like controls as appropriate.
- Group spacing values visually so users can compare sides quickly.

## Phase 2: State-Ready UI
- Accept props for layout values, disabled/read-only state, and mixed-value state.
- Show unavailable values cleanly when the selected element lacks a measurement.
- Keep controls stable when values change between short and long strings.

## Phase 3: Functional Integration Later
- Convert user changes into patchable style intents.
- Distinguish temporary preview edits from durable source patch proposals.
- Map Tailwind-friendly values where source classes are detected.

## Acceptance Criteria
- Layout controls look precise and tool-like.
- Read-only and disabled states are visually clear.
- Spacing controls are easy to scan.
- No mutation or preview editing occurs in the static phase.
