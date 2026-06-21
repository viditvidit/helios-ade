# ProjectPicker UI Plan

## Purpose
Show the current target project and preview URL context. It should clarify what app will eventually be opened, run, and loaded into the preview.

## Phase 1: Static UI
- Render a compact project card or selector with mock project name, root path, package manager, and target URL.
- Include disabled actions for opening a project and starting a dev server.
- Keep project context visible without taking over the left panel.

## Phase 2: State-Ready UI
- Accept props for project path, package manager, dev script, target URL, and project state.
- Support no-project, stopped, checking, running, and error states.
- Truncate long filesystem paths safely.

## Phase 3: Functional Integration Later
- Wire open-project action to backend project selection.
- Wire run-dev-server action to backend process management.
- Update target URL based on detected dev server state.

## Acceptance Criteria
- The target project context is visible at a glance.
- Long paths and URLs do not break the panel.
- Running/stopped/error states are visually distinct.
- No filesystem or dev-server behavior is implemented in the static phase.
