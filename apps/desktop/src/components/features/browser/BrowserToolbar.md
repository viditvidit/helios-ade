# BrowserToolbar UI Plan

## Purpose
Frame the browser canvas with navigation, URL, viewport, zoom, and selection controls. It should make the preview feel like a controlled browser embedded in a design tool.

## Phase 1: Static UI
- Render back, forward, reload, address bar, viewport preset, zoom indicator, and select mode controls.
- Use compact icon buttons with tooltips where available.
- Keep all controls inert, using mock enabled/disabled states.

## Phase 2: State-Ready UI
- Accept props for navigation availability, current URL, loading state, zoom, viewport preset, and select-mode state.
- Show disabled states when no preview or no project is loaded.
- Keep layout stable when status labels change.

## Phase 3: Functional Integration Later
- Wire navigation and reload to Electron preview commands.
- Wire viewport and zoom to preview sizing logic.
- Wire selection mode to CDP click capture.

## Acceptance Criteria
- The toolbar visually frames the preview as embedded Chromium.
- Disabled and active states are legible at a glance.
- Controls are dense but not cramped.
- No functional Electron commands are called in the static phase.
