# SelectModeButton UI Plan

## Purpose
Provide the primary control for toggling element selection in the preview. The user should immediately understand whether clicks target the page normally or inspect elements.

## Phase 1: Static UI
- Render a compact icon button with clear inactive and active states.
- Include a label or tooltip text such as "Select element" where the surrounding UI needs clarity.
- Use an accent outline/fill only when active.

## Phase 2: State-Ready UI
- Accept props for `isActive`, `isDisabled`, `hasPreview`, and `label`.
- Show disabled state when no preview is loaded.
- Support keyboard focus and pressed-state styling.

## Phase 3: Functional Integration Later
- Toggle CDP select mode through preload IPC.
- Reflect mode changes from Electron events.
- Disable temporarily while preview or debugger setup is unavailable.

## Acceptance Criteria
- Active and inactive modes are visually distinct.
- Disabled state explains that selection requires a loaded preview.
- The button fits cleanly inside the browser toolbar.
- No CDP behavior is implemented in the static phase.
