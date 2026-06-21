# LayerTree UI Plan

## Purpose
Render the nested hierarchy used by `LayersPanel`. It should communicate parent/child structure clearly and support future expansion, collapse, and selection behavior.

## Phase 1: Static UI
- Render mock nested layer rows with indentation and hierarchy guides.
- Include expanded and collapsed examples.
- Highlight one selected row to coordinate visually with the inspector and canvas overlay.

## Phase 2: State-Ready UI
- Accept props for tree nodes, selected node ID, expanded IDs, and optional filter state.
- Support empty, collapsed, selected, hidden, and warning row states.
- Keep indentation and row heights stable across nesting levels.

## Phase 3: Functional Integration Later
- Drive expanded/collapsed state from user interactions.
- Sync selection with browser canvas and inspector.
- Re-render from actual DOM/component tree snapshots.

## Acceptance Criteria
- Hierarchy is readable at desktop tool density.
- Selected state is obvious but not visually loud.
- Deeply nested rows do not break layout.
- No click behavior is required in the static phase.
