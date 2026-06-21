# LayersPanel UI Plan

## Purpose
Own the left-side navigation surface for project context and the layer/component hierarchy. It should make the app feel Figma-like without needing real DOM data yet.

## Phase 1: Static UI
- Render project heading, search/filter input, and a mock layer tree.
- Include compact panel controls for refresh, collapse all, or filter even if disabled.
- Use selected and hover styling to preview future interactions.

## Phase 2: State-Ready UI
- Accept props for project summary, layer tree data, selected layer ID, filter text, and empty state.
- Support no-project, empty tree, filtered-empty, selected, hover, and collapsed states.
- Keep panel scrolling independent from the rest of the app shell.

## Phase 3: Functional Integration Later
- Populate from DOM snapshots, React component hierarchy, or source mapping data.
- Sync selected layer with browser selection and inspector state.
- Add filtering by element tag, component name, class, and source file.

## Acceptance Criteria
- The left panel reads as layer navigation, not a file explorer.
- Mock hierarchy is dense but readable.
- Empty and no-project states fit inside the same panel.
- No DOM tree integration is required in the static phase.
