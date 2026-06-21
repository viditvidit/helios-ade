# DevServerStatus UI Plan

## Purpose
Render a concise status surface for the target app dev server. It should be usable in panels and status bars.

## Phase 1: Static UI
- Show a status pill for mock offline, checking, or running state.
- Include port, URL, and last-checked text in expanded contexts.
- Use color carefully so status is obvious without dominating the editor.

## Phase 2: State-Ready UI
- Accept props for `state`, `port`, `url`, `lastCheckedAt`, and `message`.
- Support offline, checking, running, warning, and error states.
- Provide compact and expanded display variants if needed.

## Phase 3: Functional Integration Later
- Subscribe to backend project-runner events.
- Reflect process start/stop/failure states.
- Trigger preview reload when the dev server becomes available.

## Acceptance Criteria
- Status is obvious in both panel and status bar contexts.
- The component remains legible at compact sizes.
- Error/warning states are distinct from normal offline state.
- No backend event subscription is implemented in the static phase.
