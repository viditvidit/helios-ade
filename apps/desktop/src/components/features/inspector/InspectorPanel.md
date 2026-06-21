# InspectorPanel UI Plan

## Purpose
Own the right-side properties panel for the currently selected element. It should feel useful with mock data while making room for future DOM, style, and source metadata.

## Phase 1: Static UI
- Render a panel header and stacked sections for selection summary, layout, typography, and visual style.
- Use mock selected-element data so the inspector appears populated.
- Keep the section rhythm compact and scannable.

## Phase 2: State-Ready UI
- Accept props for selected element data and inspector state.
- Show a clear empty state when no element is selected.
- Support read-only, loading, and unavailable states for individual sections.

## Phase 3: Functional Integration Later
- Populate from CDP selection payloads and source mapping metadata.
- Emit patchable edit intents from control changes.
- Subscribe to selection changes from the preview/layers panel.

## Acceptance Criteria
- The right panel feels like an editor inspector with useful grouped controls.
- No-selection state is helpful but compact.
- Sections remain readable without nested cards.
- No source or CDP integration is required in the static phase.
