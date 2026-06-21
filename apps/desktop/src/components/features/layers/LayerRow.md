# LayerRow UI Plan

## Purpose
Render one compact layer item inside the hierarchy. It should identify the element/component while leaving room for status and source hints.

## Phase 1: Static UI
- Show an icon, element/component label, tag badge, and optional source hint.
- Include visual examples for selected, normal, and muted rows through mock data.
- Keep row height compact and stable.

## Phase 2: State-Ready UI
- Accept props for node label, tag, component name, source hint, depth, selected, expanded, hidden, and warning states.
- Support disclosure affordance when a row has children.
- Truncate long labels and source hints safely.

## Phase 3: Functional Integration Later
- Emit row selection events to sync browser and inspector selection.
- Toggle expanded/collapsed state for parent nodes.
- Reflect hidden/unavailable states from DOM snapshots or source mapping.

## Acceptance Criteria
- Rows are compact, stable, and easy to scan.
- Selection, warning, hidden, and collapsed indicators are distinct.
- Long component or file names do not overflow.
- No actual selection logic is implemented in the static phase.
