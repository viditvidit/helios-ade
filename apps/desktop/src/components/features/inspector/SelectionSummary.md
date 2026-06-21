# SelectionSummary UI Plan

## Purpose
Summarize the selected DOM/component target at the top of the inspector. It should provide immediate context before the user edits layout or styles.

## Phase 1: Static UI
- Show mock tag name, component name, source file, dimensions, and class list.
- Include a small element badge and source-location row.
- Use monospace treatment for tag names, classes, and file references.

## Phase 2: State-Ready UI
- Accept props for tag, component, dimensions, attributes, classes, source location, and mapping status.
- Add states for copied source path, missing source mapping, unknown component, and no dimensions.
- Truncate long class lists with a controlled overflow pattern.

## Phase 3: Functional Integration Later
- Link source metadata to the mapped file and line.
- Update dimensions from CDP box model data.
- Add actions for copy selector, copy source path, and reveal in editor.

## Acceptance Criteria
- Selection context is scannable in less than a second.
- Long classes and file paths do not break the panel.
- Source-missing and unknown states are clear without looking like errors.
- No source navigation is implemented in the static phase.
