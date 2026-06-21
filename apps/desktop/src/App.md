# App UI Plan

## Purpose
Own the renderer-level composition for the desktop visual browser editor. This file should replace the Vite starter screen with a dense, desktop-grade editor frame that makes the application direction obvious on launch.

## Phase 1: Static UI
- Build a static application shell with an activity rail, left sidebar, center browser workspace, right inspector, bottom prompt/patch panel, and status bar.
- Use mock project, selection, model, layer, and patch data directly in `App.tsx`.
- Compose feature components instead of building the full interface inline.
- Keep the visual tone quiet, utilitarian, and focused on repeated editing work.

## Phase 2: State-Ready UI
- Move mock data into local state objects that resemble future protocol shapes.
- Pass selection, project, model, preview, and patch state down through explicit props.
- Add empty states for no project, no preview, no selected element, and no patch proposal.
- Keep state transitions local and non-persistent.

## Phase 3: Functional Integration Later
- Replace local mock state with preload IPC events, backend API responses, and WebSocket updates.
- Route preview commands to Electron and project/model/patch commands to the backend.
- Add durable layout persistence once the shell is stable.

## Acceptance Criteria
- The first screen reads as a visual browser editor, not a starter app or landing page.
- All major panels are visible and proportioned like a desktop tool.
- No real Electron preview, backend, CDP, source mapping, or model functionality is required.
- Feature components receive clear mock props and can be implemented independently.
