# BrowserAddressBar UI Plan

## Purpose
Render the URL control inside the embedded browser toolbar. It should look like browser chrome while staying clearly part of the editor, not a generic form input.

## Phase 1: Static UI
- Show a compact URL field with a lock or connection-status icon, static target URL, and subtle page-state indicator.
- Include a non-functional affordance for editing the URL.
- Style the field as browser chrome with tight height, rounded corners, and muted text.

## Phase 2: State-Ready UI
- Accept props for `url`, `isLoading`, `isInvalid`, `isEditable`, and `connectionState`.
- Show valid, invalid, loading, offline, and disabled visual states.
- Preserve text truncation for long local URLs.

## Phase 3: Functional Integration Later
- Wire submit/edit behavior to `preview:loadUrl`.
- Reflect navigation state from the Electron preview.
- Validate user-entered URLs before sending commands to main.

## Acceptance Criteria
- The address bar is recognizable as browser chrome.
- Long URLs do not overflow the toolbar.
- Loading, invalid, and disabled states are visually distinct.
- No preview loading behavior is implemented in the static phase.
