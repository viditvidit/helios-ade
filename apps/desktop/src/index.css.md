# index.css UI Plan

## Purpose
Define the global visual system for the renderer: dark editor surface, panel density, typography, borders, focus states, and shared CSS variables used by the static UI.

## Phase 1: Static UI
- Remove Vite starter page styles and image/demo-specific selectors.
- Establish a dark, compact editor theme with neutral panels, crisp borders, and restrained accent colors.
- Set global sizing so `#root`, `body`, and the app shell fill the Electron window.
- Keep typography readable at tool density, using the existing JetBrains Mono dependency where useful for source-like metadata.

## Phase 2: State-Ready UI
- Add reusable variables for panel backgrounds, panel borders, browser chrome, selection overlays, status colors, and muted text.
- Define consistent focus-visible, disabled, hover, active, selected, and warning states.
- Add utility classes only when Tailwind classes would become repetitive across many components.

## Phase 3: Functional Integration Later
- Add responsive handling for narrow windows and constrained desktop sizes.
- Add optional data attributes for runtime states like `data-preview-state`, `data-selection-mode`, and `data-provider-state`.
- Tune layout variables after the real `WebContentsView` canvas behavior is implemented.

## Acceptance Criteria
- No Vite starter styling remains.
- The app can fill the full Electron window without page-level scrolling unless a panel intentionally scrolls.
- Shared visual states are consistent across panels, controls, and status surfaces.
- The visual system supports a dense desktop editor rather than a marketing page.
