# BrowserCanvas UI Plan

## Purpose
Own the central preview area that will eventually reserve space for Electron `WebContentsView`. For now it should convincingly communicate where the live browser surface will appear.

## Phase 1: Static UI
- Render a static viewport frame with browser-like top metadata and a neutral preview surface.
- Include a mock selected-element overlay with handles, dimensions, or a tag badge.
- Show subtle canvas background treatment around the viewport to separate it from panels.

## Phase 2: State-Ready UI
- Accept props for `url`, `previewState`, `selectedElement`, `viewportPreset`, and `zoom`.
- Support no-project, loading, error, ready, and selected states.
- Keep the component dimensionally stable when state labels or overlays change.

## Phase 3: Functional Integration Later
- Use `useBrowserBounds` to report the measured preview region to Electron.
- Reserve only the true preview area for `WebContentsView`, keeping toolbar and canvas UI in React.
- Sync selection overlays with CDP metadata when available.

## Acceptance Criteria
- The center workspace looks ready for a real browser surface.
- Empty, loading, error, and selected states have clear visual treatment.
- Placeholder content never suggests iframe-based implementation.
- The static canvas remains stable across desktop window sizes.
